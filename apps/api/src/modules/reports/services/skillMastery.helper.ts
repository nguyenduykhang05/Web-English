import type { CefrLevel, SkillScores } from '@webenglish/shared';
import type { ClientSession } from 'mongoose';
import { withTransaction } from '../../../config/db.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { ProgressSnapshot, type IProgressSnapshot } from '../models/progressSnapshot.model.js';

export const ALL_SKILL_KEYS: (keyof SkillScores)[] = ['listening', 'speaking', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation'];
export function averageSkillScore(scores: SkillScores, measured: (keyof SkillScores)[] = ALL_SKILL_KEYS): number {
  return measured.length ? Number((measured.reduce((sum, key) => sum + (scores[key] ?? 0), 0) / measured.length).toFixed(1)) : 0;
}
interface SkillUpdate {
  studentId: string; sessionId?: string; ratings: Partial<SkillScores>; alpha: number;
  source: 'report' | 'assessment' | 'manual'; mode?: 'ema' | 'replace'; session?: ClientSession | null;
  cefrOverride?: CefrLevel; evidenceKey?: string; evidenceType?: IProgressSnapshot['evidenceType'];
  cefrAuthority?: 'teacher' | 'diagnostic'; masteryEligible?: boolean; questionCount?: number;
  observedAt?: Date;
  priorRatings?: Partial<SkillScores>;
}
interface SkillUpdateResult { cefrLevel: CefrLevel; overallScore: number; skillScores: SkillScores; snapshotId: string }

/** Replay source evidence so editing a report corrects it instead of counting it twice. */
export async function applyStudentSkillUpdate(params: SkillUpdate): Promise<SkillUpdateResult> {
  if (params.session === undefined) return withTransaction((session) => applyStudentSkillUpdate({ ...params, session }));
  const session = params.session;
  const profile = await StudentProfile.findOneAndUpdate({ userId: params.studentId },
    { $inc: { academicRevision: 1, learningLockSeq: 1 } }, { new: true, upsert: true, session: session ?? undefined });
  const evidenceKey = params.evidenceKey ?? (params.sessionId ? `report:${params.sessionId}` : undefined);
  let existing = evidenceKey ? await ProgressSnapshot.findOne({ studentId: params.studentId, evidenceKey }).session(session) : null;
  if (!existing && params.sessionId) existing = await ProgressSnapshot.findOne({ studentId: params.studentId, sessionId: params.sessionId, source: 'report' }).sort({ capturedAt: -1 }).session(session);
  if (existing && !existing.rawRatings && !existing.baselineScores) {
    const earlier = await ProgressSnapshot.findOne({ studentId: params.studentId, capturedAt: { $lt: existing.capturedAt } }).sort({ capturedAt: -1 }).session(session);
    const baseline: SkillScores = { ...(earlier?.skillScores ?? existing.skillScores) };
    if (!earlier && params.alpha < 1) for (const key of ALL_SKILL_KEYS) {
      const previous = params.priorRatings?.[key];
      if (typeof previous === 'number') baseline[key] = Math.max(0, Math.min(100, (existing.skillScores[key] - params.alpha * previous) / (1 - params.alpha)));
    }
    existing.baselineScores = baseline; existing.baselineCefr = earlier?.cefrLevel ?? profile.currentCefr;
    existing.baselineEstimated = true;
  }
  const snapshot = existing ?? new ProgressSnapshot({ studentId: params.studentId, sessionId: params.sessionId,
    capturedAt: new Date(), evidenceKey, baselineScores: { ...profile.skillScores }, baselineCefr: profile.currentCefr });
  Object.assign(snapshot, { source: params.source, evidenceType: params.evidenceType ?? (params.source === 'report' ? 'session_report' : 'manual'),
    evidenceKey,
    observedAt: params.observedAt ?? snapshot.observedAt ?? snapshot.capturedAt,
    rawRatings: params.ratings, assessedCefr: params.cefrOverride, cefrAuthority: params.cefrAuthority,
    masteryEligible: params.masteryEligible ?? true, alpha: params.alpha, updateMode: params.mode ?? 'ema', questionCount: params.questionCount,
    overallScore: averageSkillScore(profile.skillScores), skillScores: profile.skillScores,
    cefrLevel: profile.currentCefr ?? params.cefrOverride ?? 'A1' });
  await snapshot.save({ session });
  const history = await ProgressSnapshot.find({ studentId: params.studentId }).sort({ capturedAt: 1, _id: 1 }).session(session);
  let scores: SkillScores = { listening: 0, speaking: 0, reading: 0, writing: 0, vocabulary: 0, grammar: 0, pronunciation: 0 };
  let level: CefrLevel | undefined = history[0]?.baselineCefr;
  const observedSkills = new Set<keyof SkillScores>();
  for (const item of [...history].sort((a, b) => (a.observedAt ?? a.capturedAt).getTime() - (b.observedAt ?? b.capturedAt).getTime() || a.capturedAt.getTime() - b.capturedAt.getTime())) {
    if (!item.rawRatings) { scores = { ...item.skillScores }; level = item.cefrLevel; continue; }
    if (item.masteryEligible !== false) {
      for (const key of ALL_SKILL_KEYS) {
        const incoming = item.rawRatings[key];
        if (typeof incoming !== 'number' || !Number.isFinite(incoming)) continue;
        const alpha = item.alpha ?? 0.3;
        scores[key] = Math.max(0, Math.min(100, Math.round((item.updateMode === 'replace' || !observedSkills.has(key) ? incoming : alpha * incoming + (1 - alpha) * scores[key]) * 10) / 10));
        observedSkills.add(key);
      }
    }
    // Practice percentages do not certify or demote a learner's CEFR level.
    if (item.assessedCefr) level = item.assessedCefr;
    for (const key of ALL_SKILL_KEYS) if (!observedSkills.has(key)) scores[key] = 0;
    item.skillScores = { ...scores }; item.overallScore = averageSkillScore(scores, [...observedSkills]); item.cefrLevel = level ?? 'A1';
    await item.save({ session });
  }
  for (const key of ALL_SKILL_KEYS) if (!observedSkills.has(key)) scores[key] = 0;
  profile.skillScores = scores;
  profile.currentCefr = level;
  await profile.save({ session });
  return { cefrLevel: level ?? 'A1', overallScore: averageSkillScore(scores, [...observedSkills]), skillScores: scores, snapshotId: String(snapshot._id) };
}
