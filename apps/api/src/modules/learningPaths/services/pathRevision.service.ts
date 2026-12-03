import type { UserRole } from '@webenglish/shared';
import { withTransaction } from '../../../config/db.js';
import { AppError } from '../../../middleware/errorHandler.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { LearningPath } from '../models/learningPath.model.js';
import { PathRevision } from '../models/pathRevision.model.js';
import { assertCanAccessStudentPath } from './learningPath.service.js';
import { evidenceFingerprint, estimateRemaining, loadLearningContext } from './learningEvidence.service.js';
import { GOAL_SKILLS } from './personalization.helper.js';
import { createHash } from 'node:crypto';

export async function proposePathRecalculation(studentId: string, sourceKey: string, reason: string, _goalProgress?: number) {
  return withTransaction(async (session) => {
    await StudentProfile.updateOne({ userId: studentId }, { $inc: { learningLockSeq: 1 } }, { session: session ?? undefined });
    let context = await loadLearningContext(studentId, session);
    let { path, profile } = context;
    if (!path || !profile) return null;
    let pending = path.milestones.filter((m) => m.status !== 'completed' && m.status !== 'rejected');
    if (!pending.length) {
      const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
      const belowGoal = profile.currentCefr && levels.indexOf(profile.currentCefr) < levels.indexOf(path.targetCefr);
      if (!belowGoal || !/^(level-test:|placement:|course-exam:)/.test(sourceKey) || !context.evidence.some((e) => e.eligible && e.level)) return null;
      const skills = GOAL_SKILLS[path.goalType];
      const measured = new Set(context.evidence.filter((e) => e.eligible).flatMap((e) => Object.keys(e.ratings)));
      const skill = [...skills].filter((key) => measured.has(key)).sort((a, b) => profile!.skillScores[a] - profile!.skillScores[b])[0] ?? skills[0];
      const estimate = estimateRemaining(context, path.targetCefr, skills);
      await LearningPath.updateOne({ _id: path._id }, { $push: { milestones: {
        id: `reassess-${createHash('sha256').update(sourceKey).digest('hex').slice(0, 16)}`,
        title: 'Củng cố theo kết quả đánh giá lại', description: reason, skillFocus: skill, cefrTarget: path.targetCefr,
        plannedSessions: estimate.sessions, completedSessions: 0, legacyCompletedSessions: 0,
        status: 'proposed', source: 'rule_engine', adjustmentType: 'reinforce', aiReason: 'Kết quả kiểm tra chưa đạt mục tiêu; giữ nguyên toàn bộ chặng đã học.' },
      }, $inc: { revision: 1 } }, { session: session ?? undefined });
      context = await loadLearningContext(studentId, session); path = context.path; profile = context.profile;
      if (!path || !profile) return null;
      pending = path.milestones.filter((m) => m.status !== 'completed' && m.status !== 'rejected');
    }
    const fingerprint = evidenceFingerprint(context);
    const key = `${sourceKey}:${fingerprint}`;
    const existing = await PathRevision.findOne({ sourceKey: key }).session(session);
    if (existing) return existing;
    const estimate = estimateRemaining(context, path.targetCefr, GOAL_SKILLS[path.goalType]);
    const remaining = Math.max(pending.length, estimate.sessions);
    const measured = new Set(estimate.measuredSkills);
    const weights = pending.map((m) => measured.has(m.skillFocus) ? Math.max(1, context.policy.masteryThreshold - profile.skillScores[m.skillFocus]) : context.policy.masteryThreshold);
    const sum = weights.reduce((a, b) => a + b, 0);
    const raw = weights.map((weight) => (remaining - pending.length) * weight / sum);
    const allocated = raw.map(Math.floor);
    let extra = remaining - pending.length - allocated.reduce((a, b) => a + b, 0);
    for (const { index } of raw.map((n, index) => ({ index, fraction: n % 1 })).sort((a, b) => b.fraction - a.fraction)) {
      if (extra-- <= 0) break;
      allocated[index]++;
    }
    await PathRevision.updateMany({ studentId, status: 'proposed' }, { $set: { status: 'superseded', note: 'Đã có căn cứ đánh giá mới hơn.' } }, { session: session ?? undefined });
    return new PathRevision({ studentId, pathId: path._id, sourceKey: key, reason,
      basisFingerprint: fingerprint, evidenceSummary: { ...estimate, evidenceIds: context.evidence.slice(0, 20).map((e) => e.id) },
      estimatedRemaining: remaining, status: 'proposed',
      milestones: pending.map((m, index) => ({ id: m.id, plannedSessions: m.completedSessions + 1 + allocated[index] })),
    }).save({ session });
  });
}
export async function listPathRevisions(studentId: string, actor: { id: string; role: UserRole }) {
  await assertCanAccessStudentPath(studentId, actor);
  return PathRevision.find({ studentId }).sort({ createdAt: -1, _id: -1 }).limit(30).lean();
}
export async function decidePathRevision(id: string, accepted: boolean, note: string, actor: { id: string; role: UserRole }) {
  if (actor.role === 'student') throw new AppError(403, 'FORBIDDEN', 'Giảng viên phải duyệt điều chỉnh');
  return withTransaction(async (session) => {
    const revision = await PathRevision.findOne({ _id: id, status: 'proposed' }).session(session);
    if (!revision) throw new AppError(409, 'INVALID_STATE', 'Đề xuất đã được xử lý hoặc có đánh giá mới hơn');
    await assertCanAccessStudentPath(String(revision.studentId), actor);
    await StudentProfile.updateOne({ userId: revision.studentId }, { $inc: { learningLockSeq: 1 } }, { session: session ?? undefined });
    const context = await loadLearningContext(String(revision.studentId), session);
    if (!context.path || String(context.path._id) !== String(revision.pathId)) throw new AppError(409, 'PATH_CHANGED', 'Mục tiêu đã đổi; hãy rà soát lộ trình mới');
    if (accepted && revision.basisFingerprint !== evidenceFingerprint(context))
      throw new AppError(409, 'EVIDENCE_CHANGED', 'Đã có tiến độ hoặc kết quả mới. Hãy bấm rà soát để lập đề xuất theo dữ liệu hiện tại.');
    const path = await LearningPath.findById(revision.pathId).session(session);
    if (accepted && path) {
      for (const allocation of revision.milestones) {
        const milestone = path.milestones.find((m) => m.id === allocation.id);
        if (!milestone || milestone.status === 'completed' || milestone.status === 'rejected') continue;
        milestone.plannedSessions = Math.max(milestone.completedSessions + 1, allocation.plannedSessions ?? 1);
      }
      path.revision = (path.revision ?? 0) + 1;
      await path.save({ session });
    }
    revision.status = accepted ? 'accepted' : 'rejected'; revision.note = note;
    revision.decidedBy = actor.id as unknown as typeof revision.decidedBy; revision.decidedAt = new Date();
    await revision.save({ session });
    await new AuditLog({ actorId: actor.id, action: 'learning_path.recalculated', entity: 'PathRevision', entityId: id,
      after: { accepted, estimatedRemaining: revision.estimatedRemaining, basis: revision.basisFingerprint } }).save({ session });
    return revision;
  });
}
