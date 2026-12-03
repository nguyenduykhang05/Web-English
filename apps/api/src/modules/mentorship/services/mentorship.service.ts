import mongoose from 'mongoose';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import type { LessonRequestInput, UserRole } from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { getEnrollmentBalance } from '../../ledger/services/ledger.service.js';
import { notifyUser } from '../../notifications/services/notification.service.js';
import { Session } from '../../sessions/models/session.model.js';
import { createBooking, rescheduleSession } from '../../sessions/services/session.service.js';
import { isIntervalWithinAvailability, validateBookingTiming } from '../../sessions/services/slot.service.js';
import { getBookingPolicies } from '../../settings/services/policy.service.js';
import { TeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { emitToUser } from '../../../realtime/bus.js';
import { LessonRequest } from '../models/lessonRequest.model.js';

dayjs.extend(utc); dayjs.extend(timezone);
type Actor = { id: string; role: UserRole };
export async function expireLessonRequests(now = new Date()) {
  const stale = await LessonRequest.find({ status: 'pending', startAt: { $lte: now } }).lean();
  for (const request of stale) {
    const changed = await LessonRequest.updateOne({ _id: request._id, status: 'pending' }, { $set: { status: 'expired' } });
    if (!changed.modifiedCount) continue;
    if (request.action === 'start') await Enrollment.updateOne({ _id: request.enrollmentId, mentorshipStatus: 'pending' }, { $unset: { mentorshipStatus: '' } });
    emitToUser(String(request.studentId), 'booking:availability-changed', {});
    emitToUser(String(request.teacherId), 'booking:availability-changed', {});
  }
}

export async function listLessonRequests(actor: Actor) {
  const filter = actor.role === 'admin' ? {} : actor.role === 'teacher' ? { teacherId: actor.id } : { studentId: actor.id };
  return LessonRequest.find(filter).sort({ createdAt: -1 }).limit(100)
    .populate('studentId', 'fullName').populate('teacherId', 'fullName').lean();
}

export async function requestLesson(input: LessonRequestInput, actor: Actor) {
  await expireLessonRequests();
  if (actor.role !== 'student') throw new AppError(403, 'FORBIDDEN', 'Chỉ học viên được gửi yêu cầu');
  const enrollment = await Enrollment.findOne({ _id: input.enrollmentId, studentId: actor.id, status: 'active' });
  if (!enrollment?.teacherId) throw new AppError(409, 'ENROLLMENT_REQUIRED', 'Cần gói đang hoạt động với giảng viên');
  const previous = await LessonRequest.find({ enrollmentId: enrollment._id, status: 'accepted', sessionId: { $exists: true } }).lean();
  for (const record of previous) {
    const cancelled = await Session.exists({ _id: record.sessionId, status: { $in: ['cancelled_by_student', 'cancelled_by_teacher', 'cancelled_by_admin', 'no_show_student', 'no_show_teacher'] } });
    if (cancelled) await LessonRequest.updateOne({ _id: record._id, status: 'accepted' }, { $set: { status: 'cancelled' } });
  }
  const teacherId = String(enrollment.teacherId);
  const profile = await TeacherProfile.findOne({ userId: teacherId }).lean();
  if (!profile) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy giảng viên');
  if (profile.reviewStatus && profile.reviewStatus !== 'approved') throw new AppError(409, 'TEACHER_NOT_APPROVED', 'Giảng viên chưa được duyệt hồ sơ chuyên môn');
  const policies = await getBookingPolicies();
  let startAt = input.startAt ? new Date(input.startAt) : undefined;
  let duration = input.durationMinutes ?? Math.max(60, enrollment.durationMinutes);
  if (input.action !== 'start') {
    const source = await Session.findOne({ _id: input.sourceSessionId, studentId: actor.id,
      teacherId, enrollmentId: enrollment._id }).lean();
    if (!source) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy buổi học nguồn');
    if (input.action === 'reschedule') {
      if (source.status !== 'scheduled' || source.startAt.getTime() - Date.now() < policies.rescheduleFreeHours * 3600000)
        throw new AppError(409, 'INVALID_STATE', 'Buổi học không còn đủ điều kiện đổi lịch');
      duration = source.durationMinutes;
    } else {
      if (source.status !== 'completed') throw new AppError(409, 'LESSON_NOT_ENDED', 'Buổi hiện tại chưa kết thúc');
      const future = await Session.exists({ enrollmentId: enrollment._id, isActive: true });
      if (future) throw new AppError(409, 'UPCOMING_LESSON_EXISTS', 'Đã có buổi tiếp theo; hãy đổi lịch buổi đã đặt');
      duration = input.durationMinutes ?? Math.max(60, source.durationMinutes);
      if (input.action === 'continue' || input.action === 'pause') {
        duration = Math.max(60, source.durationMinutes);
        const zone = profile.timezone;
        let next = dayjs(source.startAt).tz(zone).add(1, 'week');
        const earliest = Date.now() + policies.minBookingNoticeHours * 3600000;
        while (dayjs.tz(next.format('YYYY-MM-DD HH:mm'), zone).valueOf() < earliest) next = next.add(1, 'week');
        if (input.action === 'pause') next = next.add(1, 'week');
        startAt = dayjs.tz(next.format('YYYY-MM-DD HH:mm'), zone).toDate();
      }
    }
  } else if (await Session.exists({ enrollmentId: enrollment._id, isActive: true })) {
    throw new AppError(409, 'UPCOMING_LESSON_EXISTS', 'Gói đã có lịch học; hãy tiếp tục hoặc đổi lịch hiện tại');
  }
  if (!startAt) throw new AppError(400, 'VALIDATION_ERROR', 'Hãy chọn ngày giờ buổi học');
  if (input.action !== 'reschedule' && (duration < 60 || duration > 120))
    throw new AppError(400, 'INVALID_DURATION', 'Buổi đồng hành phải kéo dài 60–120 phút');
  validateBookingTiming(startAt, duration, policies);
  const endAt = new Date(startAt.getTime() + duration * 60000);
  if (enrollment.expiresAt && enrollment.expiresAt < endAt) throw new AppError(409, 'ENROLLMENT_EXPIRED', 'Gói hết hạn trước buổi đã chọn');
  if (!isIntervalWithinAvailability(profile, startAt, endAt)) throw new AppError(400, 'OUTSIDE_TEACHER_AVAILABILITY', 'Thời gian không nằm trong lịch rảnh');
  const conflicts = await Session.exists({ isActive: true,
    ...(input.sourceSessionId ? { _id: { $ne: input.sourceSessionId } } : {}),
    $or: [{ teacherId }, { studentId: actor.id }],
    startAt: { $lt: new Date(endAt.getTime() + policies.bufferMinutes * 60000) },
    endAt: { $gt: new Date(startAt.getTime() - policies.bufferMinutes * 60000) } });
  if (conflicts) throw new AppError(409, 'SLOT_CONFLICT', 'Khung giờ đã có lịch khác');
  if (input.action !== 'reschedule' && await getEnrollmentBalance(input.enrollmentId) < 1)
    throw new AppError(409, 'INSUFFICIENT_SESSIONS', 'Gói không còn buổi khả dụng');
  let request;
  try {
    request = await LessonRequest.create({ ...input, studentId: actor.id, teacherId,
      startAt, durationMinutes: duration });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw new AppError(409, 'REQUEST_EXISTS', 'Đã có yêu cầu hoặc lịch tiếp nối buổi này');
    throw error;
  }
  if (input.action === 'continue' || input.action === 'pause') {
    try { return await decideLessonRequest(String(request._id), true, 'Giữ khung giờ đã thống nhất', { id: teacherId, role: 'teacher' }); }
    catch (error) { await LessonRequest.updateOne({ _id: request._id, status: 'pending' }, { $set: { status: 'cancelled' } }); throw error; }
  }
  if (input.action === 'start') await Enrollment.updateOne({ _id: enrollment._id }, { $set: { mentorshipStatus: 'pending' } });
  await notifyUser({ userId: teacherId, type: 'system', title: 'Yêu cầu lịch học đồng hành',
    body: `Học viên đề xuất buổi học ${startAt.toISOString()}. Hãy xem mục Học viên để xác nhận.`,
    dedupeKey: `lesson-request:${request._id}` });
  emitToUser(teacherId, 'booking:availability-changed', {});
  emitToUser(actor.id, 'booking:availability-changed', {});
  return request;
}

export async function decideLessonRequest(id: string, accepted: boolean, note: string, actor: Actor) {
  const request = await LessonRequest.findById(id);
  if (!request) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu');
  if (actor.role !== 'admin' && !(actor.role === 'teacher' && String(request.teacherId) === actor.id))
    throw new AppError(403, 'FORBIDDEN', 'Chỉ giảng viên phụ trách được xử lý yêu cầu');
  if (request.status !== 'pending') throw new AppError(409, 'REQUEST_PROCESSED', 'Yêu cầu đã được xử lý');
  if (!accepted) {
    const changed = await LessonRequest.findOneAndUpdate({ _id: id, status: 'pending' }, { $set: {
      status: 'rejected', decisionNote: note, decidedAt: new Date(), decidedBy: actor.id } });
    if (!changed) throw new AppError(409, 'REQUEST_PROCESSED', 'Yêu cầu đã được xử lý');
    if (request.action === 'start') await Enrollment.updateOne({ _id: request.enrollmentId }, { $set: { mentorshipStatus: 'rejected' } });
  } else if (request.action === 'reschedule') {
    await rescheduleSession(String(request.sourceSessionId), { newStartAt: request.startAt.toISOString(), reason: note }, actor, { requestId: id });
    await LessonRequest.updateOne({ _id: id, status: 'accepted' }, { $set: { decisionNote: note } });
  } else {
    try {
      await createBooking({ teacherId: String(request.teacherId), enrollmentId: String(request.enrollmentId),
        startAt: request.startAt.toISOString(), durationMinutes: request.durationMinutes, isTrial: false,
        recurringCount: 1, meetingProvider: 'jitsi' }, { id: String(request.studentId), role: 'student' },
      { requestId: id, teacherId: String(request.teacherId) });
      await LessonRequest.updateOne({ _id: id }, { $set: { decisionNote: note } });
    } catch (error) {
      // Development standalone fallback must remain retryable if booking failed before insert.
      if (!await Session.exists({ requestId: new mongoose.Types.ObjectId(id) })) {
        await LessonRequest.updateOne({ _id: id, status: 'accepted', sessionId: { $exists: false } }, { $set: { status: 'pending' } });
      }
      throw error;
    }
  }
  await notifyUser({ userId: String(request.studentId), type: 'system',
    title: accepted ? 'Đã thiết lập lịch học đồng hành' : 'Giảng viên chưa chấp nhận lịch đề xuất',
    body: note || (accepted ? 'Lịch học đã được cập nhật cho cả hai bên.' : 'Bạn có thể chọn lịch khác và gửi lại.'),
    dedupeKey: `lesson-decision:${id}` });
  emitToUser(String(request.studentId), 'booking:availability-changed', {});
  return LessonRequest.findById(id).lean();
}

export async function cancelLessonRequest(id: string, actor: Actor) {
  const changed = await LessonRequest.findOneAndUpdate({ _id: id, studentId: actor.id, status: 'pending' },
    { $set: { status: 'cancelled' } }, { new: true });
  if (!changed) throw new AppError(409, 'INVALID_STATE', 'Không thể hủy yêu cầu này');
  if (changed.action === 'start') await Enrollment.updateOne({ _id: changed.enrollmentId, mentorshipStatus: 'pending' }, { $unset: { mentorshipStatus: '' } });
  emitToUser(String(changed.teacherId), 'booking:availability-changed', {});
  emitToUser(actor.id, 'booking:availability-changed', {});
  return changed;
}
