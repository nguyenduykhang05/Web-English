import mongoose from 'mongoose';
import type { GradePlacementSubmissionInput, GoalType, UserRole } from '@webenglish/shared';
import { withTransaction } from '../../../config/db.js';
import { AppError } from '../../../middleware/errorHandler.js';
import { emitToUser } from '../../../realtime/bus.js';
import { notifyUser } from '../../notifications/services/notification.service.js';
import { applyStudentSkillUpdate } from '../../reports/services/skillMastery.helper.js';
import { Session } from '../../sessions/models/session.model.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { getLearningPolicies } from '../../settings/services/policy.service.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { User } from '../../users/models/user.model.js';
import { LearningPath } from '../models/learningPath.model.js';
import { PlacementSubmission } from '../models/placementSubmission.model.js';
import { buildPersonalizedMilestones, nextCefr, resolveGoalTarget, GOAL_SKILLS, hasExplicitGoalTarget } from './personalization.helper.js';
import { estimateRemaining, loadLearningContext, measuredSkills } from './learningEvidence.service.js';

export async function gradePlacementSubmission(
  id: string, input: GradePlacementSubmissionInput,
  teacher: { id: string; fullName: string; role: UserRole },
) {
  const policies = await getLearningPolicies();
  const result = await withTransaction(async (session) => {
    const submission = await PlacementSubmission.findById(id).session(session);
    if (!submission) throw new AppError(404, 'NOT_FOUND', 'Placement submission not found');
    const isBookedTeacher = teacher.role === 'teacher' && (await Session.exists({ teacherId: teacher.id, studentId: submission.studentId }));
    if (teacher.role !== 'admin' && (String(submission.assignedTeacherId) !== teacher.id && !isBookedTeacher)) {
      throw new AppError(403, 'FORBIDDEN', 'Chỉ giảng viên được phân công, giảng viên được đặt lịch hoặc admin mới có quyền nhận xét và duyệt lộ trình');
    }
    if (submission.status === 'graded') throw new AppError(409, 'ALREADY_GRADED', 'Placement has already been graded');
    const profile = await StudentProfile.findOne({ userId: submission.studentId }).session(session);
    await applyStudentSkillUpdate({ studentId: String(submission.studentId), ratings: input.skillScores,
      alpha: 1, source: 'assessment', mode: 'replace', session, cefrOverride: input.cefrLevel,
      observedAt: submission.submittedAt,
      evidenceKey: `placement:${id}`, evidenceType: 'placement', cefrAuthority: 'teacher' });
    const goal: GoalType = profile?.goal?.goalType ?? (['ielts', 'toeic', 'communication', 'business', 'kids', 'interview', 'other']
      .includes(submission.targetGoal) ? submission.targetGoal : profile?.goal?.goalType ?? 'other') as GoalType;
    const existingPath = await LearningPath.findOne({ studentId: submission.studentId }).sort({ createdAt: -1 }).session(session);
    const targetCefr = input.targetCefr ?? (existingPath?.goalType === goal ? existingPath.targetCefr
      : resolveGoalTarget(goal, profile?.goal?.targetScore, nextCefr(input.cefrLevel)));
    const context = await loadLearningContext(String(submission.studentId), session);
    const estimate = estimateRemaining(context, targetCefr, GOAL_SKILLS[goal]);
    const totalSessions = input.recommendedSessionsCount ?? estimate.sessions;
    const sessionsPerWeek = input.sessionsPerWeek ?? policies.sessionsPerWeek;
    const targetDeadline = input.targetDeadline ? new Date(input.targetDeadline) : profile?.goal?.deadline;
    const mergedScores = context.profile!.skillScores;
    const milestones = buildPersonalizedMilestones({ scores: mergedScores, goal,
      currentCefr: input.cefrLevel, targetCefr, totalSessions, measuredSkills: measuredSkills(context) });
    if (input.approveLearningPath) milestones.forEach((milestone, index) => {
      milestone.status = index === 0 ? 'in_progress' : 'pending';
      milestone.decidedBy = new mongoose.Types.ObjectId(teacher.id);
      milestone.decidedAt = new Date();
    });
    Object.assign(submission, { status: 'graded', gradedBy: new mongoose.Types.ObjectId(teacher.id),
      gradedTeacherName: teacher.fullName, gradedAt: new Date(), overallScore: input.overallScore,
      cefrLevel: input.cefrLevel, skillScores: mergedScores, assessedSkillScores: input.skillScores, teacherFeedback: input.teacherFeedback,
      strengths: input.strengths, weaknesses: input.weaknesses,
      recommendedCoursePackage: input.recommendedCoursePackage, recommendedSessionsCount: totalSessions });
    await submission.save({ session });
    await StudentProfile.updateOne({ userId: submission.studentId }, { $set: {
      currentCefr: input.cefrLevel, skillScores: mergedScores, weaknesses: input.weaknesses,
      placementStatus: 'graded', 'goal.goalType': goal,
      ...(targetDeadline ? { 'goal.deadline': targetDeadline } : {}),
    } }, { session: session ?? undefined, upsert: true });
    const preservePath = existingPath && existingPath.goalType === goal && existingPath.targetCefr === targetCefr;
    if (preservePath && input.approveLearningPath) {
      const hasProgress = existingPath.milestones.some((milestone) => milestone.completedSessions > 0);
      for (const [index, milestone] of existingPath.milestones.entries()) {
        if (milestone.status !== 'proposed') continue;
        // Refresh an untouched proposal from the reviewed assessment while
        // retaining its identity and every previously completed lesson.
        const reviewed = !hasProgress && milestones.find((item) => item.skillFocus === milestone.skillFocus);
        if (reviewed) {
          milestone.title = reviewed.title.replace(/^Chặng\s+\d+:/, `Chặng ${index + 1}:`);
          milestone.description = reviewed.description;
          milestone.plannedSessions = reviewed.plannedSessions;
        }
        milestone.status = 'pending';
        milestone.decidedBy = new mongoose.Types.ObjectId(teacher.id);
        milestone.decidedAt = new Date();
      }
      if (!existingPath.milestones.some((item) => item.status === 'in_progress')) {
        const next = existingPath.milestones.find((item) => item.status === 'pending');
        if (next) next.status = 'in_progress';
      }
      if (!hasProgress) existingPath.basis = { entryCefr: input.cefrLevel, measuredSkills: measuredSkills(context),
        evidenceIds: context.evidence.map((item) => item.id), estimatedSessions: totalSessions, capturedAt: new Date() };
      existingPath.assignedTeacherId = new mongoose.Types.ObjectId(teacher.id);
      existingPath.assignedTeacherName = teacher.fullName;
      existingPath.placementSubmissionId ??= submission._id as mongoose.Types.ObjectId;
      existingPath.sessionsPerWeek = sessionsPerWeek;
      existingPath.targetDeadline = targetDeadline;
      existingPath.evaluationNotes = input.teacherFeedback;
      existingPath.revision = (existingPath.revision ?? 0) + 1;
      await existingPath.save({ session });
    }
    const canCreatePath = Boolean(input.targetCefr || hasExplicitGoalTarget(goal, profile?.goal?.targetScore));
    const path = preservePath ? existingPath : canCreatePath ? await new LearningPath({ studentId: submission.studentId,
      placementSubmissionId: submission._id, title: `Lộ trình ${goal.toUpperCase()} · CEFR ${input.cefrLevel} → ${targetCefr}`,
      targetCefr, goalType: goal, sessionsPerWeek, targetDeadline,
      paceStatus: targetDeadline && totalSessions > Math.max(0,
        (targetDeadline.getTime() - Date.now()) / 86400000 / 7 * sessionsPerWeek) ? 'at_risk' : 'on_track',
      milestones, evaluationNotes: input.teacherFeedback,
      basis: { entryCefr: input.cefrLevel, measuredSkills: measuredSkills(context), evidenceIds: context.evidence.map((e) => e.id),
        estimatedSessions: totalSessions, capturedAt: new Date() },
      assignedTeacherId: teacher.id, assignedTeacherName: teacher.fullName }).save({ session }) : null;
    await new AuditLog({ actorId: teacher.id, action: 'placement.graded', entity: 'PlacementSubmission',
      entityId: id, after: { learningPathId: path ? String(path._id) : undefined, totalSessions, targetCefr,
        approved: input.approveLearningPath } }).save({ session });
    return submission;
  });
  const { proposePathRecalculation } = await import('./pathRevision.service.js');
  await proposePathRecalculation(String(result.studentId), `placement:${id}`, 'Giảng viên đánh giá đầu vào và rà soát phần lộ trình còn lại');

  const bandLabel = input.overallScore <= 9 ? `IELTS Band ${input.overallScore}` : `${input.overallScore}/100`;
  
  // 1. Notify Student
  await notifyUser({
    userId: String(result.studentId),
    type: 'system',
    title: `Kết quả đánh giá đầu vào: ${bandLabel} (CEFR ${input.cefrLevel}) & Lời khuyên 1-1`,
    body: `Giảng viên ${teacher.fullName} đã gửi nhận xét và tư vấn lộ trình 1-1 cho bạn: "${input.teacherFeedback}". Hãy vào mục Đầu vào & Lộ trình để xem chi tiết!`,
    dedupeKey: `placement_graded:${id}`,
    sendEmail: true,
  });
  emitToUser(String(result.studentId), 'placement:graded', {
    submissionId: id,
    cefrLevel: input.cefrLevel,
    overallScore: input.overallScore,
  });

  // 2. Notify all active Admins
  const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
  for (const admin of admins) {
    await notifyUser({
      userId: String(admin._id),
      type: 'system',
      title: `Giáo viên đã chấm bài: ${result.studentName} (${bandLabel} · CEFR ${input.cefrLevel})`,
      body: `Giảng viên ${teacher.fullName} đã hoàn tất chấm bài kiểm tra của học viên ${result.studentName} (${result.studentEmail}). Trình độ xác định: ${bandLabel} (CEFR ${input.cefrLevel}). Nhận xét: "${input.teacherFeedback}".`,
      dedupeKey: `admin_placement_graded:${id}`,
    });
    emitToUser(String(admin._id), 'placement:graded', {
      submissionId: id,
      studentName: result.studentName,
      cefrLevel: input.cefrLevel,
      overallScore: input.overallScore,
    });
  }

  return result;
}
