import type { TeacherApplicationInput, UserRole } from '@webenglish/shared';
import { withTransaction } from '../../../config/db.js';
import { AppError } from '../../../middleware/errorHandler.js';
import { User } from '../../users/models/user.model.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { notifyUser } from '../../notifications/services/notification.service.js';
import { TeacherProfile } from '../models/teacherProfile.model.js';
import { TeacherApplication } from '../models/teacherApplication.model.js';
type Actor = { id: string; role: UserRole };
export async function listTeacherApplications(actor: Actor) {
  const teachers = await User.find(actor.role === 'admin' ? { role: 'teacher' } : { _id: actor.id, role: 'teacher' }).select('_id').lean();
  return TeacherApplication.find({ teacherId: { $in: teachers.map((t) => t._id) } })
    .populate('teacherId', 'fullName email').sort({ createdAt: -1 }).limit(100).lean();
}
export async function submitTeacherApplication(input: TeacherApplicationInput, actor: Actor) {
  if (actor.role !== 'teacher' || !await User.exists({ _id: actor.id, role: 'teacher', status: 'active' }))
    throw new AppError(403, 'FORBIDDEN', 'Chỉ tài khoản giáo viên được nộp hồ sơ');
  try {
    const application = await TeacherApplication.create({ teacherId: actor.id, profile: input });
    await TeacherProfile.updateOne({ userId: actor.id }, { $set: { reviewRequired: true } }, { upsert: true });
    return application;
  }
  catch (error) { if ((error as { code?: number }).code === 11000) throw new AppError(409, 'APPLICATION_PENDING', 'Bạn đang có hồ sơ chờ duyệt'); throw error; }
}
export async function decideTeacherApplication(id: string, accepted: boolean, note: string, actor: Actor) {
  if (actor.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Chỉ quản trị viên được xét duyệt');
  const result = await withTransaction(async (session) => {
    const application = await TeacherApplication.findOne({ _id: id, status: 'pending' }).session(session);
    if (!application) throw new AppError(409, 'ALREADY_REVIEWED', 'Hồ sơ đã được xử lý');
    if (!await User.exists({ _id: application.teacherId, role: 'teacher' }).session(session))
      throw new AppError(409, 'INVALID_ROLE', 'Tài khoản không còn là giáo viên');
    if (accepted) await TeacherProfile.updateOne({ userId: application.teacherId }, { $set: { ...application.profile, reviewRequired: true, reviewStatus: 'approved' } }, { session: session ?? undefined, upsert: true });
    else await TeacherProfile.updateOne({ userId: application.teacherId, reviewStatus: 'pending' }, { $set: { reviewStatus: 'rejected' } }, { session: session ?? undefined });
    application.status = accepted ? 'approved' : 'rejected'; application.note = note;
    application.decidedAt = new Date(); application.decidedBy = actor.id as unknown as typeof application.decidedBy;
    await application.save({ session });
    await new AuditLog({ actorId: actor.id, action: 'teacher.application_reviewed', entity: 'TeacherApplication', entityId: id, after: { accepted, note } }).save({ session });
    return application;
  });
  await notifyUser({ userId: String(result.teacherId), type: 'system', title: accepted ? 'Hồ sơ chuyên môn đã được duyệt' : 'Hồ sơ cần điều chỉnh', body: note || 'Xem trạng thái trong Lịch rảnh và hồ sơ.', dedupeKey: `teacher-application:${id}` });
  return result;
}
