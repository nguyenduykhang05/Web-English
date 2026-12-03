import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import type { GradeCourseExamInput, RetakeCourseExamInput, UserRole } from '@webenglish/shared';
import { withTransaction } from '../../../config/db.js';
import { AppError } from '../../../middleware/errorHandler.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { getEnrollmentBalance } from '../../ledger/services/ledger.service.js';
import { notifyUser } from '../../notifications/services/notification.service.js';
import { applyStudentSkillUpdate } from '../../reports/services/skillMastery.helper.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { getBookingPolicies, getLearningPolicies } from '../../settings/services/policy.service.js';
import { Assessment } from '../models/assessment.model.js';
import { LearningPath } from '../models/learningPath.model.js';
import { sanitizeCourseExamForViewer } from './courseExam.service.js';
import { assertCourseExamAccess, dispatchCourseResult } from './courseResult.service.js';

export async function gradeCourseExam(examId: string, input: GradeCourseExamInput,
  actor: { id: string; role: UserRole; ip?: string }) {
  if (actor.role === 'student') throw new AppError(403, 'FORBIDDEN', 'Students cannot grade exams');
  const policies = await getBookingPolicies();
  const learningPolicies = await getLearningPolicies();
  await withTransaction(async (session) => {
    const exam = await Assessment.findOne({ _id: examId, type: 'final' }).session(session);
    if (!exam) throw new AppError(404, 'NOT_FOUND', 'Course final exam not found');
    if (actor.role === 'teacher' && String(exam.teacherId) !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Only the assigning teacher or admin can grade this exam');
    }
    if (exam.status === 'graded') throw new AppError(409, 'ALREADY_GRADED', 'This result has already been published');
    // Questionless exams support oral evaluations conducted by a teacher.
    if (exam.status !== 'submitted' && (exam.examQuestions?.length ?? 0) > 0) {
      throw new AppError(409, 'NOT_SUBMITTED', 'The student must submit the exam before grading');
    }
    const passingScore = input.passingScore ?? exam.passingScore ?? 70;
    const overallScore = Number(input.overallScore.toFixed(1));
    const passed = overallScore >= passingScore;
    if (input.passed !== undefined && input.passed !== passed) {
      throw new AppError(400, 'INVALID_OUTCOME', 'Pass/Fail must agree with the passing score');
    }
    const ratings = input.skillScores ?? {};
    if (Object.keys(ratings).length > 0) {
      const updated = await applyStudentSkillUpdate({ studentId: String(exam.studentId), ratings,
        alpha: policies.skillEmaAlpha, source: 'assessment', mode: 'ema', session,
        evidenceKey: `course-exam:${examId}`, evidenceType: 'course_exam',
        observedAt: exam.submittedAt,
        cefrOverride: ['listening', 'speaking', 'reading', 'writing'].every((skill) => typeof ratings[skill as keyof typeof ratings] === 'number') ? input.cefrResult : undefined,
        cefrAuthority: 'teacher' });
      exam.skillScores = updated.skillScores;
    }
    const nextSteps = input.nextSteps?.trim() || (passed
      ? 'Đã đạt yêu cầu khóa học. Trao đổi với giáo viên để xác định mục tiêu học tiếp theo.'
      : 'Ôn bổ sung các kỹ năng chưa đạt theo nhận xét của giáo viên, sau đó làm bài thi lại.');
    Object.assign(exam, { passingScore, overallScore, passed, cefrResult: input.cefrResult,
      assessedSkillScores: ratings, teacherEvaluation: input.teacherEvaluation, nextSteps,
      status: 'graded', gradedBy: new mongoose.Types.ObjectId(actor.id), gradedAt: new Date(),
      completedAt: new Date(), notifyEmail: input.notifyEmail, notifySms: input.notifySms });
    await exam.save({ session });
    if (passed && input.markEnrollmentCompleted && exam.enrollmentId) {
      const enrollment = await Enrollment.findById(exam.enrollmentId).session(session);
      if (enrollment && String(enrollment.studentId) === String(exam.studentId) &&
          enrollment.status === 'active' && await getEnrollmentBalance(String(enrollment._id), session) === 0) {
        enrollment.status = 'completed';
        enrollment.notes = `Final exam PASS (${overallScore}/100): ${input.teacherEvaluation}`;
        await enrollment.save({ session });
      }
    }
    if (!passed) {
      const path = await LearningPath.findOne({ studentId: exam.studentId }).sort({ createdAt: -1 }).session(session);
      if (path) {
        const weakest = Object.entries(ratings).sort((a, b) => a[1]! - b[1]!)[0]?.[0] ?? 'speaking';
        path.milestones.push({ id: `remedial-${String(exam._id)}`, title: `Ôn bổ sung sau bài thi: ${exam.title}`,
          description: nextSteps, cefrTarget: exam.targetCefr ?? path.targetCefr,
          skillFocus: weakest as keyof typeof ratings, plannedSessions: learningPolicies.remedialSessions,
          completedSessions: 0, status: 'proposed', source: 'rule_engine', adjustmentType: 'reinforce',
          aiReason: `Bài thi ${overallScore}/${passingScore}; giáo viên duyệt kế hoạch và xác nhận số buổi trước khi đặt lịch.` });
        await path.save({ session });
      }
    }
    await new AuditLog({ actorId: actor.id, action: 'assessment.final_graded', entity: 'Assessment',
      entityId: examId, after: { studentId: String(exam.studentId), overallScore, passed, nextSteps }, ip: actor.ip,
    }).save({ session });
  });
  const { proposePathRecalculation } = await import('./pathRevision.service.js');
  const reviewed = await Assessment.findById(examId).select('studentId');
  if (reviewed) await proposePathRecalculation(String(reviewed.studentId), `course-exam:${examId}`, 'Kết quả bài đánh giá cuối khóa và kế hoạch học tiếp theo');
  await dispatchCourseResult(examId);
  const exam = await Assessment.findById(examId);
  return sanitizeCourseExamForViewer(exam!, actor.role);
}

export async function retakeCourseExam(examId: string, input: RetakeCourseExamInput,
  actor: { id: string; role: UserRole; ip?: string }) {
  if (actor.role === 'student') throw new AppError(403, 'FORBIDDEN', 'Only a teacher or admin may assign a retake');
  const previous = await assertCourseExamAccess(examId, actor);
  if (previous.status !== 'graded' || previous.passed !== false) {
    throw new AppError(409, 'RETAKE_NOT_ALLOWED', 'Only a graded, failed exam can be retaken');
  }
  let exam = await Assessment.findOne({ previousExamId: previous._id });
  if (!exam) {
    try {
      exam = await Assessment.create({ studentId: previous.studentId, teacherId: previous.teacherId,
        enrollmentId: previous.enrollmentId, previousExamId: previous._id,
        learningPathId: previous.learningPathId, milestoneId: previous.milestoneId,
        attemptNumber: (previous.attemptNumber ?? 1) + 1, baselineSkillScores: previous.baselineSkillScores,
        type: 'final', status: 'assigned', currentLevel: previous.currentLevel,
        targetCefr: input.targetCefr, title: input.title, courseTitle: previous.courseTitle,
        instructions: input.instructions, passingScore: input.passingScore,
        dueAt: input.dueAt ? new Date(input.dueAt) : undefined,
        examQuestions: input.questions.map((q) => ({ ...q, id: `retake-${randomUUID()}` })),
      });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      exam = await Assessment.findOne({ previousExamId: previous._id });
    }
  }
  await notifyUser({ userId: String(previous.studentId), type: 'system', title: 'Giáo viên đã giao bài thi lại',
    body: `Bài thi ${previous.title}: lần ${(previous.attemptNumber ?? 1) + 1}. Vui lòng ôn tập theo nhận xét trước khi làm bài.`,
    dedupeKey: `final_retake:${String(exam!._id)}`, sendEmail: true });
  return sanitizeCourseExamForViewer(exam!, actor.role);
}
