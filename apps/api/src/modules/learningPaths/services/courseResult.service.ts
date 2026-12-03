import type { UserRole } from '@webenglish/shared';
import { env } from '../../../config/env.js';
import { AppError } from '../../../middleware/errorHandler.js';
import { buildCsvDocument } from '../../../utils/csv.js';
import { getMailProvider } from '../../mail/mail.provider.js';
import { notifyUser } from '../../notifications/services/notification.service.js';
import { getSmsProvider } from '../../sms/sms.provider.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { User } from '../../users/models/user.model.js';
import { Assessment, type IAssessmentDeliveryReceipt } from '../models/assessment.model.js';
import { SKILL_NAMES } from './personalization.helper.js';

export async function assertCourseExamAccess(examId: string, actor: { id: string; role: UserRole }) {
  const exam = await Assessment.findOne({ _id: examId, type: 'final' });
  if (!exam) throw new AppError(404, 'NOT_FOUND', 'Course exam not found');
  if (actor.role !== 'admin' && !(actor.role === 'student' ? String(exam.studentId) === actor.id :
    String(exam.teacherId) === actor.id)) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied to this course exam');
  }
  return exam;
}

/** Persist grades before contacting external providers. A lease prevents concurrent retries. */
export async function dispatchCourseResult(examId: string): Promise<void> {
  const now = new Date();
  const exam = await Assessment.findOneAndUpdate({
    _id: examId, type: 'final', status: 'graded',
    $or: [{ deliveryLeaseUntil: { $exists: false } }, { deliveryLeaseUntil: { $lte: now } }],
  }, { $set: { deliveryLeaseUntil: new Date(now.getTime() + 120000) } }, { new: true });
  if (!exam) return;
  try {
    const student = await User.findById(exam.studentId).select('email phone fullName').lean();
    const profile = await StudentProfile.findOne({ userId: exam.studentId }).select('isMinor guardian').lean();
    const title = `Kết quả khóa học "${exam.courseTitle}": ${exam.passed ? 'ĐẠT KHÓA HỌC (PASS)' : 'CHƯA ĐẠT (FAIL)'}`;
    const level = exam.cefrResult ? `CEFR ${exam.cefrResult}` : 'Chưa đánh giá CEFR tổng thể';
    const body = `Học viên: ${student?.fullName ?? ''}\nĐiểm: ${exam.overallScore}/100 · ${level}\nĐánh giá tiếp thu & tiến bộ: ${exam.teacherEvaluation}\nBước tiếp theo: ${exam.nextSteps ?? ''}`;
    const receipts = [...(exam.deliveryReceipts ?? [])];
    const saveReceipt = async (receipt: IAssessmentDeliveryReceipt) => {
      const index = receipts.findIndex((r) => r.channel === receipt.channel && r.target === receipt.target);
      if (index < 0) receipts.push(receipt); else receipts[index] = receipt;
      await Assessment.updateOne({ _id: examId }, { $set: { deliveryReceipts: receipts } });
    };
    const alreadySent = (channel: string, target: string, provider: string) => receipts.some((r) =>
      r.channel === channel && r.target === target && r.delivered && r.provider === provider);
    const notified = await notifyUser({ userId: String(exam.studentId), type: 'system', title, body,
      dedupeKey: `final_graded:${examId}`, referenceType: 'Assessment', referenceId: examId });
    await saveReceipt({ channel: 'in_app', target: String(exam.studentId), delivered: true,
      provider: 'internal', status: 'accepted', sentAt: now, messageId: notified.notificationId });
    if (exam.notifyEmail) {
      const targets = [student?.email, profile?.isMinor ? profile.guardian?.email : undefined];
      for (const target of new Set(targets.filter((t): t is string => Boolean(t)))) {
        if (alreadySent('email', target, env.MAIL_PROVIDER)) continue;
        const sent = await getMailProvider().sendMail({ to: target, subject: title, text: `${title}\n\n${body}` });
        await saveReceipt({ channel: 'email', target, delivered: sent.delivered, sentAt: new Date(),
          provider: sent.provider, messageId: sent.messageId,
          status: !sent.delivered ? 'failed' : sent.provider === 'mock' ? 'simulated' : 'accepted' });
      }
    }
    if (exam.notifySms) {
      const provider = env.SMS_PROVIDER === 'webhook' && env.SMS_WEBHOOK_URL ? 'webhook' : 'mock';
      const targets = [student?.phone, profile?.isMinor ? profile.guardian?.phone : undefined];
      for (const target of new Set(targets.filter((t): t is string => Boolean(t)))) {
        if (alreadySent('sms', target, provider)) continue;
        const sent = await getSmsProvider().sendSms({ to: target, channel: 'sms',
          body: `[WebEnglish 1-1] ${exam.passed ? 'DAT (PASS)' : 'CHUA DAT (FAIL)'} ${exam.overallScore}/100. ${exam.teacherEvaluation?.slice(0, 120)}. Xem phieu ket qua trong tai khoan.` });
        await saveReceipt({ channel: 'sms', target, delivered: sent.delivered, sentAt: new Date(),
          provider: sent.provider, messageId: sent.messageId,
          status: !sent.delivered ? 'failed' : sent.provider === 'mock' ? 'simulated' : 'accepted' });
      }
    }
  } finally {
    await Assessment.updateOne({ _id: examId }, { $unset: { deliveryLeaseUntil: '' } });
  }
}

export async function exportCourseResult(examId: string, actor: { id: string; role: UserRole }) {
  const exam = await assertCourseExamAccess(examId, actor);
  if (exam.status !== 'graded') throw new AppError(409, 'NOT_GRADED', 'Result is not published yet');
  const student = await User.findById(exam.studentId).select('fullName').lean();
  const rows: unknown[][] = [
    ['Học viên', student?.fullName], ['Khóa học', exam.courseTitle], ['Bài thi', exam.title],
    ['Lần thi', exam.attemptNumber ?? 1], ['Điểm', exam.overallScore],
    ['Chuẩn đạt', exam.passingScore], ['Kết quả', exam.passed ? 'PASS' : 'FAIL'],
    ['CEFR do giáo viên đánh giá', exam.cefrResult], ['Nhận xét', exam.teacherEvaluation],
    ['Bước tiếp theo', exam.nextSteps], ['Ngày chấm (UTC)', exam.gradedAt?.toISOString()],
    ['', ''], ['Kỹ năng', 'Mốc trước bài thi', 'Điểm bài thi', 'Thay đổi'],
  ];
  for (const [skill, label] of Object.entries(SKILL_NAMES)) {
    const key = skill as keyof typeof SKILL_NAMES;
    const baseline = exam.baselineMeasuredSkills?.includes(key) ? exam.baselineSkillScores?.[key] : undefined;
    const score = exam.assessedSkillScores?.[key];
    rows.push([label, baseline ?? 'Chưa có', score ?? 'Chưa đánh giá',
      typeof baseline === 'number' && typeof score === 'number' ? Number((score - baseline).toFixed(1)) : '']);
  }
  return '\uFEFF' + buildCsvDocument(['Phiếu kết quả', 'Nội dung'], rows);
}
