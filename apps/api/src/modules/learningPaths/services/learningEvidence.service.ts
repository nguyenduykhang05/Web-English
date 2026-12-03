import { createHash } from 'node:crypto';
import type { CefrLevel, SkillKey, SkillScores } from '@webenglish/shared';
import type { ClientSession } from 'mongoose';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { ProgressSnapshot } from '../../reports/models/progressSnapshot.model.js';
import { SessionReport } from '../../reports/models/sessionReport.model.js';
import { Session } from '../../sessions/models/session.model.js';
import { getLearningPolicies, getBookingPolicies } from '../../settings/services/policy.service.js';
import { LearningPath, type ILearningMilestone } from '../models/learningPath.model.js';
import { PlacementSubmission } from '../models/placementSubmission.model.js';
import { Assessment } from '../models/assessment.model.js';
import { GOAL_SKILLS } from './personalization.helper.js';

const LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export interface LearningEvidence {
  id: string; type: string; date: Date; ratings: Partial<SkillScores>;
  level?: CefrLevel; authority?: string; eligible: boolean;
}
export async function loadLearningContext(studentId: string, session: ClientSession | null = null) {
  const [profile, path, snapshots, reports, lessons, placements, exams, policy, bookingPolicy] = await Promise.all([
    StudentProfile.findOne({ userId: studentId }).session(session).lean(),
    LearningPath.findOne({ studentId }).sort({ createdAt: -1, _id: -1 }).session(session).lean(),
    ProgressSnapshot.find({ studentId }).sort({ capturedAt: -1, _id: -1 }).limit(200).session(session).lean(),
    SessionReport.find({ studentId }).sort({ submittedAt: -1 }).session(session).lean(),
    Session.find({ studentId }).sort({ startAt: -1 }).session(session).lean(),
    PlacementSubmission.find({ studentId, status: 'graded' }).sort({ gradedAt: -1 }).limit(5).session(session).lean(),
    Assessment.find({ studentId, type: 'final', status: 'graded' }).sort({ gradedAt: -1 }).session(session).lean(),
    getLearningPolicies(),
    getBookingPolicies(),
  ]);
  const evidence: LearningEvidence[] = snapshots.filter((s) => s.rawRatings || s.assessedCefr).map((s) => ({ id: String(s._id),
    type: s.evidenceType ?? s.source, date: s.observedAt ?? s.capturedAt, ratings: s.rawRatings ?? {}, level: s.assessedCefr,
    authority: s.cefrAuthority, eligible: s.masteryEligible !== false }));
  const reportIds = new Set(snapshots.filter((s) => s.sessionId && s.rawRatings && s.masteryEligible !== false).map((s) => String(s.sessionId)));
  for (const report of reports) if (!reportIds.has(String(report.sessionId)) && Object.values(report.skillRatings ?? {}).some((v) => typeof v === 'number'))
    evidence.push({ id: String(report._id), type: 'session_report', date: lessons.find((s) => String(s._id) === String(report.sessionId))?.endAt ?? report.submittedAt, ratings: report.skillRatings ?? {}, eligible: true });
  if (!evidence.some((e) => e.type === 'placement')) for (const p of placements) evidence.push({ id: String(p._id), type: 'placement',
    date: p.gradedAt ?? p.submittedAt, ratings: p.skillScores ?? {}, level: p.cefrLevel, authority: 'teacher', eligible: true });
  evidence.sort((a, b) => b.date.getTime() - a.date.getTime());
  const legacyHistory = snapshots.some((s) => (!s.rawRatings && !s.assessedCefr) || s.baselineEstimated);
  return { profile, path, evidence, reports, lessons, exams, policy, bookingPolicy, legacyHistory };
}
export type LearningContext = Awaited<ReturnType<typeof loadLearningContext>>;

export function evidenceFingerprint(context: LearningContext): string {
  return createHash('sha256').update(JSON.stringify({ path: context.path?._id, revision: context.path?.revision ?? 0,
    academic: context.profile?.academicRevision ?? 0, goal: context.profile?.goal, level: context.profile?.currentCefr,
    evidence: context.evidence.slice(0, 40).map((e) => [e.id, e.ratings, e.level]),
    observations: context.reports.slice(0, 80).map((r) => [String(r._id), r.goalOutcomes?.map((g) => [g.code, g.status, g.evidence]), r.skillRatings]),
    stages: context.path?.milestones.map((m) => [m.id, m.status, m.completedSessions, m.plannedSessions]) })).digest('hex');
}

export function measuredSkills(context: LearningContext): SkillKey[] {
  return [...new Set(context.evidence.filter((e) => e.eligible).flatMap((e) => Object.keys(e.ratings) as SkillKey[]))];
}

export function stageReadiness(stage: ILearningMilestone, context: LearningContext) {
  const validLessons = new Set(context.lessons.filter((s) => s.status === 'completed').map((s) => String(s._id)));
  const lessonDates = new Map(context.lessons.map((s) => [String(s._id), s.endAt.getTime()]));
  const reports = context.reports.filter((r) => validLessons.has(String(r.sessionId)) && r.goalOutcomes?.some((g) =>
    g.code === `stage:${stage.id}` && g.status !== 'not_observed')).sort((a, b) => (lessonDates.get(String(b.sessionId)) ?? 0) - (lessonDates.get(String(a.sessionId)) ?? 0));
  const cutoff = Date.now() - context.policy.evidenceMaxAgeDays * 86400000;
  const scored = reports.filter((r) => (lessonDates.get(String(r.sessionId)) ?? 0) >= cutoff && typeof r.skillRatings?.[stage.skillFocus] === 'number');
  const exams = context.exams.filter((e) => String(e.learningPathId) === String(context.path?._id) && e.milestoneId === stage.id &&
    (e.submittedAt ?? e.gradedAt ?? new Date(0)).getTime() >= cutoff &&
    LEVELS.indexOf(e.targetCefr ?? 'A1') >= LEVELS.indexOf(stage.cefrTarget) && typeof e.assessedSkillScores?.[stage.skillFocus] === 'number');
  const observations = [...scored.map((r) => ({ score: r.skillRatings![stage.skillFocus]!, date: lessonDates.get(String(r.sessionId))!, passed: true })),
    ...exams.map((e) => ({ score: e.assessedSkillScores![stage.skillFocus]!, date: (e.submittedAt ?? e.gradedAt!).getTime(), passed: e.passed === true }))]
    .sort((a, b) => b.date - a.date);
  const recent = observations.slice(0, context.policy.minEvidenceForCompletion);
  const score = recent.length ? Math.round(recent.reduce((sum, r) => sum + r.score, 0) / recent.length) : null;
  const blockers: string[] = [];
  if (observations.length < context.policy.minEvidenceForCompletion) blockers.push(`Cần ${context.policy.minEvidenceForCompletion} đánh giá kỹ năng từ buổi học hoặc bài kiểm tra của chặng; hiện có ${observations.length}.`);
  if (recent.some((r) => r.score < context.policy.masteryThreshold || !r.passed)) blockers.push(`Các đánh giá gần nhất cần đạt từ ${context.policy.masteryThreshold}/100 và bài kiểm tra phải đạt yêu cầu.`);
  const latestGoal = reports[0]?.goalOutcomes?.find((g) => g.code === `stage:${stage.id}`);
  if (latestGoal?.status !== 'achieved') blockers.push('Giáo viên chưa xác nhận đạt mục tiêu ở buổi gần nhất.');
  const index = context.path?.milestones.findIndex((m) => m.id === stage.id) ?? 0;
  if (context.path?.milestones.slice(0, index).some((m) => m.status !== 'completed' && m.status !== 'rejected')) blockers.push('Chặng trước chưa hoàn thành hoặc chưa được duyệt.');
  return { id: stage.id, skill: stage.skillFocus, observedSessions: reports.length, scoredSessions: observations.length,
    averageRecentScore: score, ready: blockers.length === 0, blockers };
}

/** Estimate educational work, never credit balance or a promise of certification. */
export function estimateRemaining(context: LearningContext, target: CefrLevel, skills: SkillKey[]) {
  const { profile, evidence, policy } = context;
  const measured = measuredSkills(context);
  const fresh = evidence.filter((e) => e.eligible && e.date.getTime() >= Date.now() - policy.evidenceMaxAgeDays * 86400000);
  const current = profile?.currentCefr;
  const gap = current ? Math.max(0, LEVELS.indexOf(target) - LEVELS.indexOf(current)) : 0;
  const samples = skills.filter((skill) => measured.includes(skill)).map((skill) => profile!.skillScores[skill]);
  const deficit = samples.length ? samples.reduce((n, score) => n + Math.max(0, policy.masteryThreshold - score), 0) / samples.length : 0;
  const unmeasured = skills.filter((skill) => !fresh.some((e) => typeof e.ratings[skill] === 'number'));
  const reportEvidence = fresh.filter((e) => e.type === 'session_report').slice(0, policy.trendWindow);
  const gains: number[] = [];
  for (const skill of skills) {
    const ratings = reportEvidence.map((e) => e.ratings[skill]).filter((n): n is number => typeof n === 'number');
    if (ratings.length >= 3) gains.push((ratings[0] - ratings[ratings.length - 1]) / (ratings.length - 1));
  }
  const gainPerLesson = gains.length ? gains.reduce((a, b) => a + b, 0) / gains.length : null;
  const stagnation = gainPerLesson !== null && gainPerLesson <= 0 ? policy.remedialSessions : 0;
  // A teaching allocation is a proposal. Forecasting a learner's progress requires observed gains.
  const canForecast = Boolean(current) && !unmeasured.length && gains.length === skills.length && gains.every((gain) => gain > 0) && reportEvidence.length >= 3 && gainPerLesson !== null && gainPerLesson > 0;
  const observedWorkload = canForecast ? Math.ceil(deficit / gainPerLesson!) : 0;
  const estimate = Math.max(skills.length, gap * policy.sessionsPerCefrStep, observedWorkload + unmeasured.length + stagnation);
  return { sessions: Math.min(policy.maxEstimatedSessions, estimate), cefrGap: gap, unmeasuredSkills: unmeasured,
    measuredSkills: measured, gainPerLesson, evidenceCount: fresh.length,
    forecastSessions: canForecast ? Math.min(policy.maxEstimatedSessions, estimate) : null,
    basis: canForecast ? 'observed_progress' : 'planning_policy',
    confidence: !fresh.length ? 'insufficient' : canForecast ? 'supported' : 'limited' };
}

export function buildMonitoring(context: LearningContext) {
  const { path, profile, evidence, reports, lessons, policy } = context;
  const focus = GOAL_SKILLS[path?.goalType ?? profile?.goal?.goalType ?? 'communication'];
  const estimate = path ? estimateRemaining(context, path.targetCefr, focus) : null;
  const reportIds = new Set(reports.map((r) => String(r.sessionId)));
  const stageCodes = new Set(path?.milestones.map((m) => `stage:${m.id}`) ?? []);
  const currentLessons = path ? lessons.filter((s) => {
    const bound = s.learningGoals?.filter((goal) => goal.code.startsWith('stage:')) ?? [];
    return bound.length ? bound.some((goal) => stageCodes.has(goal.code)) : s.startAt >= path.createdAt;
  }) : lessons;
  const missingReports = currentLessons.filter((s) => s.status === 'completed' && !reportIds.has(String(s._id)));
  const lateReports = missingReports.filter((s) => (s.endedAt ?? s.endAt).getTime() < Date.now() - context.bookingPolicy.reportDueHours * 3600000);
  const warnings: string[] = [];
  if (context.legacyHistory) warnings.push('Một số điểm lịch sử chưa lưu đầy đủ căn cứ ban đầu; cần đánh giá bổ sung trước khi kết luận mức đạt hiện tại.');
  if (!profile?.currentCefr) warnings.push('Chưa có kết quả đầu vào đáng tin cậy; cần kiểm tra hoặc giáo viên đánh giá.');
  if (estimate?.unmeasuredSkills.length) warnings.push(`Cần đánh giá thêm: ${estimate.unmeasuredSkills.join(', ')}.`);
  if (lateReports.length) warnings.push(`${lateReports.length} buổi đã học còn thiếu đánh giá; chưa đủ dữ liệu cập nhật tiến độ.`);
  if (estimate?.gainPerLesson !== null && estimate?.gainPerLesson !== undefined && estimate.gainPerLesson <= 0) warnings.push('Điểm các buổi gần đây chưa tăng; giáo viên cần xem lại phương pháp và nội dung luyện tập.');
  const noShows = currentLessons.filter((s) => ['no_show_student', 'no_show_teacher'].includes(s.status)).length;
  if (noShows) warnings.push(`Có ${noShows} buổi vắng; các buổi này không tính là đã học trong lộ trình.`);
  const approved = path?.milestones.filter((m) => m.status !== 'proposed' && m.status !== 'rejected') ?? [];
  const observed = approved.reduce((sum, m) => sum + m.completedSessions, 0);
  const planned = approved.reduce((sum, m) => sum + m.plannedSessions, 0);
  const stages = path?.milestones.map((m) => ({ ...stageReadiness(m, context), status: m.status, title: m.title })) ?? [];
  for (const stage of stages.filter((s) => s.status === 'completed' && !s.ready))
    warnings.push(`Giữ lịch sử hoàn thành "${stage.title}"; cần đánh giá bổ sung do dữ liệu xác nhận hiện tại chưa đủ hoặc đã cũ.`);
  const unfinished = path?.milestones.some((m) => m.status !== 'completed' && m.status !== 'rejected');
  if (path && !unfinished && profile?.currentCefr && LEVELS.indexOf(profile.currentCefr) >= LEVELS.indexOf(path.targetCefr) && estimate) estimate.sessions = 0;
  if (path && !unfinished && profile?.currentCefr && LEVELS.indexOf(profile.currentCefr) < LEVELS.indexOf(path.targetCefr))
    warnings.push('Đã học hết các chặng; cần bài đánh giá cuối lộ trình để xác nhận mục tiêu CEFR.');
  const deadline = profile?.goal?.deadline ?? path?.targetDeadline;
  const remaining = approved.reduce((sum, m) => sum + Math.max(0, m.plannedSessions - m.completedSessions), 0);
  const weeks = deadline ? Math.max(0, (deadline.getTime() - Date.now()) / 604800000) : null;
  const weeklyCapacity = path?.sessionsPerWeek ?? policy.sessionsPerWeek;
  const scheduleRisk = weeks !== null && remaining > weeks * weeklyCapacity;
  if (scheduleRisk) warnings.push('Số buổi còn lại vượt nhịp học tới hạn mục tiêu; cần điều chỉnh lịch hoặc thời hạn.');
  return { currentCefr: profile?.currentCefr ?? null, targetCefr: path?.targetCefr ?? null,
    levelSource: evidence.find((e) => e.level)?.authority ?? (profile?.currentCefr ? 'legacy' : 'unknown'),
    estimate, warnings, missingReportCount: missingReports.length, scheduleRisk, stages,
    progress: { attendedSessions: observed, plannedSessions: planned, completedStages: approved.filter((m) => m.status === 'completed').length,
      approvedStages: approved.length, remainingSessions: remaining },
    policy: { masteryThreshold: policy.masteryThreshold, minEvidenceForCompletion: policy.minEvidenceForCompletion },
    evidence: evidence.slice(0, 12).map((e) => ({ id: e.id, type: e.type, date: e.date, ratings: e.ratings, level: e.level, eligible: e.eligible })) };
}
