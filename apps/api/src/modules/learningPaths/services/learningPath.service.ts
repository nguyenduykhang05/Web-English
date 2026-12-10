import { randomUUID } from 'node:crypto';
import type {
  CefrLevel,
  CreatePathTemplateInput,
  GenerateLearningPathInput,
  GoalType,
  MilestoneDecisionInput,
  SkillScores,
  UpdateLearningPathPlanInput,
  UpdateMilestoneProgressInput,
  UserRole,
} from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { getStudentBalance } from '../../ledger/services/ledger.service.js';
import { notifyUser } from '../../notifications/services/notification.service.js';
import { Session } from '../../sessions/models/session.model.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { buildPersonalizedMilestones, nextCefr, resolveGoalTarget, GOAL_SKILLS, hasExplicitGoalTarget } from './personalization.helper.js';
import { getLearningPolicies } from '../../settings/services/policy.service.js';
import {
  LearningPath,
  type ILearningMilestone,
  type ILearningPath,
  type MilestoneStatus,
} from '../models/learningPath.model.js';
import { PathTemplate } from '../models/pathTemplate.model.js';
import { PlacementSubmission } from '../models/placementSubmission.model.js';
import { buildMonitoring, estimateRemaining, loadLearningContext, measuredSkills, stageReadiness } from './learningEvidence.service.js';
import { withTransaction } from '../../../config/db.js';

export async function assertCanAccessStudentPath(
  studentId: string,
  actor: { id: string; role: UserRole },
): Promise<void> {
  if (actor.role === 'admin') return;
  if (actor.role === 'student' && actor.id === studentId) return;
  if (actor.role === 'teacher') {
    const [hasEnrollment, hasSession, hasPlacement] = await Promise.all([
      Enrollment.exists({ studentId, teacherId: actor.id }),
      Session.exists({ studentId, teacherId: actor.id }),
      PlacementSubmission.exists({ studentId, assignedTeacherId: actor.id, status: { $in: ['assigned', 'graded'] } }),
    ]);
    if (hasEnrollment || hasSession || hasPlacement) return;
  }
  throw new AppError(403, 'FORBIDDEN', 'Access denied to this student learning path');
}

export function computePaceStatus(
  path: Pick<ILearningPath, 'milestones'> & { sessionsPerWeek?: number; targetDeadline?: Date },
  deadline?: Date,
  remainingCredits = 0,
): 'on_track' | 'at_risk' | 'off_track' {
  const activeMilestones = path.milestones.filter((m) => m.status !== 'rejected');
  const totalPlanned = activeMilestones.reduce((sum, m) => sum + m.plannedSessions, 0);
  const totalDone = activeMilestones.reduce((sum, m) => sum + m.completedSessions, 0);
  const remainingNeeded = Math.max(0, totalPlanned - totalDone);

  if (remainingNeeded > 0 && remainingCredits === 0 && totalDone === 0) {
    return 'at_risk';
  }
  deadline = deadline ?? path.targetDeadline;
  if (!deadline) return remainingNeeded > remainingCredits ? 'at_risk' : 'on_track';

  const daysLeft = Math.max(0, (deadline.getTime() - Date.now()) / 86_400_000);
  const maxSessionsPossibleAt2PerWeek = (daysLeft / 7) * (path.sessionsPerWeek ?? 2);
  if (remainingNeeded > maxSessionsPossibleAt2PerWeek * 1.5) return 'off_track';
  if (remainingNeeded > maxSessionsPossibleAt2PerWeek) return 'at_risk';
  return 'on_track';
}

export async function createPathTemplate(
  input: CreatePathTemplateInput,
  actor: { id: string; ip?: string },
) {
  const doc = await PathTemplate.findOneAndUpdate(
    { code: input.code },
    input,
    { new: true, upsert: true },
  ).lean();

  await AuditLog.create({
    actorId: actor.id,
    action: 'path_template.upserted',
    entity: 'PathTemplate',
    entityId: String(doc._id),
    after: { code: doc.code, milestoneCount: doc.milestones.length },
    ip: actor.ip,
  });

  return doc;
}

export async function listPathTemplates() {
  return PathTemplate.find({ isActive: true }).sort({ createdAt: -1 }).lean();
}

export async function generatePersonalizedPath(
  input: GenerateLearningPathInput,
  actor: { id: string; role: UserRole; ip?: string },
  options?: { objectiveChanged: boolean },
) {
  const targetStudentId =
    actor.role !== 'student' && input.studentId ? input.studentId : actor.id;

  await assertCanAccessStudentPath(targetStudentId, actor);

  const profile = await StudentProfile.findOne({ userId: targetStudentId }).lean();
  const goalType: GoalType = input.goalType ?? profile?.goal?.goalType ?? 'ielts';
  const existing = await LearningPath.findOne({ studentId: targetStudentId }).sort({ createdAt: -1 });
  const targetCefr: CefrLevel = input.targetCefr ?? (!options?.objectiveChanged && existing?.goalType === goalType ? existing.targetCefr
    : resolveGoalTarget(goalType, profile?.goal?.targetScore, nextCefr(profile?.currentCefr ?? 'A1')));
  if (actor.role === 'student' && !options?.objectiveChanged && existing &&
      (input.targetCefr && input.targetCefr !== existing.targetCefr || input.goalType && input.goalType !== existing.goalType))
    throw new AppError(409, 'GOAL_UPDATE_REQUIRED', 'Hãy cập nhật mục tiêu trong hồ sơ trước khi lập lộ trình mới.');

  const template = input.templateCode
    ? await PathTemplate.findOne({ code: input.templateCode.toUpperCase(), isActive: true }).lean()
    : await PathTemplate.findOne({ goalType, isActive: true }).lean();

  const policies = await getLearningPolicies();
  // Re-generating the same objective never erases completed milestones.
  if (!options?.objectiveChanged && existing && existing.goalType === goalType && existing.targetCefr === targetCefr) return existing;
  if (!profile?.currentCefr) throw new AppError(409, 'ASSESSMENT_REQUIRED', 'Cần bài kiểm tra đầu vào hoặc đánh giá của giáo viên trước khi lập lộ trình.');
  if (!input.targetCefr && !hasExplicitGoalTarget(goalType, profile.goal?.targetScore) && !existing)
    throw new AppError(409, 'GOAL_REQUIRED', 'Hãy chọn mục đích học và mức mục tiêu trước khi lập lộ trình.');
  const context = await loadLearningContext(targetStudentId);
  if (!context.evidence.some((item) => item.eligible && item.level))
    throw new AppError(409, 'ASSESSMENT_REQUIRED', 'Chưa có kết quả đánh giá năng lực được lưu làm căn cứ. Hãy hoàn thành bài kiểm tra hoặc đánh giá của giáo viên.');
  const estimate = estimateRemaining(context, targetCefr, GOAL_SKILLS[goalType]);
  const totalSessions = estimate.sessions;
  const baseMilestones = buildPersonalizedMilestones({
    scores: profile.skillScores,
    goal: goalType, currentCefr: profile.currentCefr, targetCefr, totalSessions, measuredSkills: measuredSkills(context),
  });
  if (template && input.templateCode) {
    baseMilestones.forEach((milestone) => {
      const matching = template.milestones.find((m) => m.skillFocus === milestone.skillFocus);
      if (matching) { milestone.title = matching.title; milestone.description += ' ' + matching.description; }
    });
  }

  const remainingCredits = await getStudentBalance(targetStudentId);
  const paceStatus = computePaceStatus(
    { milestones: baseMilestones },
    profile?.goal?.deadline,
    remainingCredits,
  );

  const created = await LearningPath.create({
    studentId: targetStudentId,
    templateCode: template?.code,
    sessionsPerWeek: policies.sessionsPerWeek,
    targetDeadline: profile?.goal?.deadline,
    title: template?.title ?? `Lộ trình ${goalType.toUpperCase()} cá nhân hoá`,
    goalType,
    targetCefr,
    milestones: baseMilestones,
    basis: { entryCefr: profile.currentCefr, measuredSkills: measuredSkills(context), evidenceIds: context.evidence.map((e) => e.id),
      estimatedSessions: totalSessions, capturedAt: new Date() },
    paceStatus,
  });

  await AuditLog.create({
    actorId: actor.id,
    action: 'learning_path.generated',
    entity: 'LearningPath',
    entityId: String(created._id),
    after: {
      studentId: targetStudentId,
      goalType,
      milestoneCount: baseMilestones.length,
      proposedCount: baseMilestones.filter((m) => m.status === 'proposed').length,
    },
    ip: actor.ip,
  });

  return created;
}

export async function getActiveLearningPath(
  studentId: string,
  actor: { id: string; role: UserRole },
) {
  await assertCanAccessStudentPath(studentId, actor);

  const path = await LearningPath.findOne({ studentId }).sort({ createdAt: -1 });
  if (!path) return null;

  const [context, remainingCredits] = await Promise.all([loadLearningContext(studentId), getStudentBalance(studentId)]);

  const pace = computePaceStatus(path, context.profile?.goal?.deadline, remainingCredits);
  if (path.paceStatus !== pace) {
    path.paceStatus = pace;
    await LearningPath.updateOne({ _id: path._id }, { $set: { paceStatus: pace } });
  }
  return { ...path.toObject(), monitoring: buildMonitoring(context) };
}

/**
 * Human-in-the-loop gate (AGENTS.md #4):
 * Only assigned teacher or admin can accept/reject a 'proposed' milestone.
 */
export async function decideMilestoneProposal(
  pathId: string,
  milestoneId: string,
  input: MilestoneDecisionInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  if (actor.role === 'student') {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Students cannot approve adaptive learning path proposals; teacher or admin review is required',
    );
  }

  return withTransaction(async (session) => {
    const path = await LearningPath.findById(pathId).session(session);
    if (!path) {
      throw new AppError(404, 'NOT_FOUND', 'Learning path not found');
    }

    await assertCanAccessStudentPath(String(path.studentId), actor);
    await StudentProfile.updateOne({ userId: path.studentId }, { $inc: { learningLockSeq: 1 } }, { session: session ?? undefined });
    const latest = await LearningPath.findOne({ studentId: path.studentId }).sort({ createdAt: -1, _id: -1 }).select('_id').session(session);
    if (String(latest?._id) !== String(path._id)) throw new AppError(409, 'PATH_CHANGED', 'Chỉ duyệt các chặng của lộ trình hiện tại.');

    const milestone = path.milestones.find((m) => m.id === milestoneId);
    if (!milestone) {
      throw new AppError(404, 'NOT_FOUND', 'Milestone not found');
    }
    if (milestone.status !== 'proposed') {
      throw new AppError(409, 'INVALID_STATE', 'Only proposed milestones can be approved or rejected');
    }

    milestone.status = input.decision === 'accepted' ? 'pending' : 'rejected';
    if (input.editedTitle) milestone.title = input.editedTitle;
    if (input.editedPlannedSessions !== undefined) {
      milestone.plannedSessions = input.editedPlannedSessions;
    }
    milestone.decidedBy = actor.id as unknown as typeof milestone.decidedBy;
    milestone.decidedAt = new Date();
    path.revision = (path.revision ?? 0) + 1;
    await path.save({ session });

    await new AuditLog({
      actorId: actor.id,
      action: `learning_path.proposal_${input.decision}`,
      entity: 'LearningPath',
      entityId: String(path._id),
      after: {
        milestoneId,
        decision: input.decision,
        title: milestone.title,
        plannedSessions: milestone.plannedSessions,
      },
      ip: actor.ip,
    }).save({ session });

    return path;
  });
}

export async function updateMilestoneProgress(
  pathId: string,
  milestoneId: string,
  input: UpdateMilestoneProgressInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  if (actor.role === 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Only teachers or admins update milestone mastery status');
  }
  return withTransaction(async (session) => {
    const path = await LearningPath.findById(pathId).session(session);
    if (!path) throw new AppError(404, 'NOT_FOUND', 'Learning path not found');
    await assertCanAccessStudentPath(String(path.studentId), actor);

    const ms = path.milestones.find((m) => m.id === milestoneId);
    if (!ms) throw new AppError(404, 'NOT_FOUND', 'Milestone not found');
    if (ms.status === 'proposed' || ms.status === 'rejected') {
      throw new AppError(409, 'INVALID_STATE', 'Cannot track progress on unapproved milestone');
    }

    await StudentProfile.updateOne({ userId: path.studentId }, { $inc: { learningLockSeq: 1 } }, { session: session ?? undefined });
    const context = await loadLearningContext(String(path.studentId), session);
    if (String(context.path?._id) !== String(path._id)) throw new AppError(409, 'PATH_CHANGED', 'Đây là lộ trình cũ; hãy mở lộ trình theo mục tiêu hiện tại.');
    if (input.completedSessions !== ms.completedSessions) throw new AppError(400, 'OBSERVED_PROGRESS_REQUIRED', 'Số buổi đã học được tính từ báo cáo thực tế; không nhập tăng hoặc giảm bằng tay.');
    if (ms.status === 'completed' && input.status !== 'completed') throw new AppError(409, 'STAGE_COMPLETED', 'Không đặt lại chặng đã hoàn thành.');
    const readiness = stageReadiness(ms, context);
    if (ms.status === 'completed' && input.status === 'completed') return path;
    if (input.status === 'completed' && !readiness.ready) throw new AppError(409, 'MASTERY_NOT_VERIFIED', readiness.blockers.join(' '));
    if (input.status !== 'pending') {
      const index = path.milestones.findIndex((m) => m.id === milestoneId);
      if (path.milestones.slice(0, index).some((m) => m.status !== 'completed' && m.status !== 'rejected'))
        throw new AppError(409, 'PREREQUISITE_REQUIRED', 'Chặng trước chưa hoàn thành hoặc chưa được duyệt.');
    }

    ms.status = input.status;
    ms.completedSessions = input.completedSessions;
    path.revision = (path.revision ?? 0) + 1;
    await path.save({ session });
    await new AuditLog({ actorId: actor.id, action: 'learning_path.stage_progress', entity: 'LearningPath', entityId: pathId,
      after: { milestoneId, ...input, readiness } }).save({ session });
    return path;
  });
}

export async function updatePersonalizedPathPlan(
  pathId: string,
  input: UpdateLearningPathPlanInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  if (actor.role === 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Học viên không thể trực tiếp chỉnh sửa cấu trúc lộ trình');
  }

  const updatedPath = await withTransaction(async (session) => {
    const path = await LearningPath.findById(pathId).session(session);
    if (!path) throw new AppError(404, 'NOT_FOUND', 'Learning path not found');

    await assertCanAccessStudentPath(String(path.studentId), actor);
    await StudentProfile.updateOne(
      { userId: path.studentId },
      { $inc: { learningLockSeq: 1 } },
      { session: session ?? undefined },
    );

    const existingMap = new Map(path.milestones.map((m) => [m.id, m]));
    const retainedIds = new Set(input.milestones.map(item => item.id).filter(Boolean));
    if (retainedIds.size !== input.milestones.filter(item => item.id).length) {
      throw new AppError(400, 'DUPLICATE_MILESTONE', 'Mỗi chặng học phải có mã riêng.');
    }
    if (path.milestones.some(item => (item.completedSessions > 0 || item.status === 'completed') && !retainedIds.has(item.id))) {
      throw new AppError(409, 'LEARNING_HISTORY_REQUIRED', 'Không thể xóa chặng đã có kết quả học tập.');
    }
    const nextMilestones: ILearningMilestone[] = input.milestones.map((item) => {
      const existing = item.id ? existingMap.get(item.id) : undefined;
      const completed = existing?.completedSessions ?? 0;
      if (item.status === 'completed' && existing?.status !== 'completed') {
        throw new AppError(409, 'EVIDENCE_REQUIRED', 'Hoàn thành chặng qua phần đánh giá tiến độ để đối chiếu kết quả học tập.');
      }
      if (existing && (completed > 0 || existing.status === 'completed') &&
        (item.skillFocus !== existing.skillFocus || item.cefrTarget !== existing.cefrTarget || item.status === 'rejected')) {
        throw new AppError(409, 'LEARNING_HISTORY_REQUIRED', 'Giữ kỹ năng, đầu ra và kết quả của chặng đã học; hãy bổ sung chặng tiếp theo khi cần.');
      }
      if (item.plannedSessions < completed) {
        throw new AppError(
          400,
          'INVALID_PLANNED_SESSIONS',
          `Số buổi dự kiến của chặng "${item.title}" (${item.plannedSessions}) không thể nhỏ hơn số buổi đã học (${completed}).`,
        );
      }

      const resolvedStatus: MilestoneStatus =
        existing?.status === 'completed'
          ? 'completed'
          : item.status === 'rejected'
            ? 'rejected'
            : existing?.status === 'in_progress'
              ? 'in_progress'
              : item.status ?? 'pending';

      return {
        id: existing?.id ?? item.id ?? `ms-${randomUUID().slice(0, 8)}`,
        title: item.title,
        description: item.description,
        cefrTarget: item.cefrTarget,
        skillFocus: item.skillFocus,
        plannedSessions: item.plannedSessions,
        completedSessions: completed,
        legacyCompletedSessions: existing?.legacyCompletedSessions,
        status: resolvedStatus,
        source: existing?.source ?? item.source ?? 'teacher',
        adjustmentType: existing?.adjustmentType,
        aiReason: existing?.aiReason ?? item.aiReason,
        decidedBy: (existing?.decidedBy ?? actor.id) as unknown as typeof path.milestones[number]['decidedBy'],
        decidedAt: existing?.decidedAt ?? new Date(),
      };
    });

    if (input.goalType) path.goalType = input.goalType;
    if (input.targetCefr) path.targetCefr = input.targetCefr;
    if (input.sessionsPerWeek) path.sessionsPerWeek = input.sessionsPerWeek;
    if (input.evaluationNotes !== undefined) path.evaluationNotes = input.evaluationNotes;

    path.milestones = nextMilestones;
    const remainingCredits = await getStudentBalance(String(path.studentId));
    path.paceStatus = computePaceStatus(
      {
        milestones: nextMilestones,
        sessionsPerWeek: path.sessionsPerWeek,
        targetDeadline: path.targetDeadline,
      },
      path.targetDeadline,
      remainingCredits,
    );
    path.revision = (path.revision ?? 0) + 1;
    await path.save({ session });

    await new AuditLog({
      actorId: actor.id,
      action: 'learning_path.plan_updated',
      entity: 'LearningPath',
      entityId: String(path._id),
      after: {
        goalType: path.goalType,
        targetCefr: path.targetCefr,
        sessionsPerWeek: path.sessionsPerWeek,
        milestoneCount: nextMilestones.length,
        activeCount: nextMilestones.filter((m) => m.status !== 'rejected').length,
        suggestedSlotsCount: input.suggestedSlots?.length ?? 0,
      },
      ip: actor.ip,
    }).save({ session });

    return path;
  });

  if (input.notifyStudent) {
    const slotsLine =
      input.suggestedSlots && input.suggestedSlots.length > 0
        ? ` Gợi ý ${input.suggestedSlots.length} khung giờ cho buổi đầu tiên: ${input.suggestedSlots.map((s) => s.label).join(' · ')}.`
        : '';
    const profile = await StudentProfile.findOne({ userId: updatedPath.studentId })
      .select('guardian')
      .lean();
    await notifyUser({
      userId: String(updatedPath.studentId),
      type: 'system',
      title: 'Giáo viên đã cập nhật lộ trình học tập 1-1',
      body: `Lộ trình ${updatedPath.title} (mục tiêu CEFR ${updatedPath.targetCefr}) đã được giáo viên hoàn tất.${slotsLine}`,
      ccEmails: profile?.guardian?.email ? [profile.guardian.email] : undefined,
      referenceType: 'LearningPath',
      referenceId: String(updatedPath._id),
      sendEmail: true,
    }).catch(() => undefined);
  }

  return updatedPath;
}

export async function proposeAdaptiveMilestoneIfTriggered(
  studentId: string, trigger: { skillFocus: keyof SkillScores; score: number },
): Promise<boolean> {
  const path = await LearningPath.findOne({ studentId }).sort({ createdAt: -1 });
  if (!path) return false;
  const policy = await getLearningPolicies();
  const { Homework } = await import('../../curriculum/models/homework.model.js');
  const recent = await Homework.find({ studentId, skillFocus: trigger.skillFocus, status: 'graded',
    gradedAt: { $gte: path.createdAt } }).sort({ gradedAt: -1 }).limit(policy.minHomeworkForAdjustment).lean();
  if (recent.length < policy.minHomeworkForAdjustment) return false;
  const scores = recent.map((h) => (h.score ?? 0) * 100 / Math.max(1, h.maxScore));
  if (!scores.every((n) => n < 55) && !scores.every((n) => n >= 88)) return false;
  const { proposePathRecalculation } = await import('./pathRevision.service.js');
  const mean = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  return Boolean(await proposePathRecalculation(studentId, `homework-review:${recent.map((h) => h._id).join(',')}`,
    `${recent.length} bài ${trigger.skillFocus} liên tiếp, điểm trung bình ${mean}/100; giáo viên rà soát nhịp học và độ khó.`));
}
