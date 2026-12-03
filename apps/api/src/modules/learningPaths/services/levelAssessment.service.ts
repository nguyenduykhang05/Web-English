import { randomInt } from 'node:crypto';
import type { CefrLevel } from '@webenglish/shared';
import { withTransaction } from '../../../config/db.js';
import { AppError } from '../../../middleware/errorHandler.js';
import { applyStudentSkillUpdate } from '../../reports/services/skillMastery.helper.js';
import { PlacementSubmission } from '../models/placementSubmission.model.js';
import { LevelAttempt } from '../models/levelAttempt.model.js';
import { type LevelQuestion } from '../data/levelQuestionBank.js';
import { DiagnosticQuestion } from '../models/diagnosticQuestion.model.js';
import { ensureDiagnosticBank } from './diagnosticBank.service.js';
import { proposePathRecalculation } from './pathRevision.service.js';
import { generatePersonalizedPath } from './learningPath.service.js';
import { LearningPath } from '../models/learningPath.model.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { ProgressSnapshot } from '../../reports/models/progressSnapshot.model.js';
import { hasExplicitGoalTarget } from './personalization.helper.js';

const levels: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) { const j = randomInt(i + 1); [result[i], result[j]] = [result[j], result[i]]; }
  return result;
}
function publicAttempt(attempt: { _id: unknown; initial: boolean; mode: string; target?: string | null;
  expiresAt: Date; questions: { id?: string | null; level?: string | null; skill?: string | null;
    prompt?: string | null; options: string[] }[] }) {
  return { id: String(attempt._id), initial: attempt.initial, mode: attempt.mode, target: attempt.target,
    expiresAt: attempt.expiresAt, questions: attempt.questions.map((q) => ({ id: q.id,
      level: q.level, skill: q.skill, prompt: q.prompt, options: q.options })) };
}
export async function levelAssessmentOverview(studentId: string) {
  await ensureDiagnosticBank();
  const [history, officialPlacement] = await Promise.all([
    LevelAttempt.find({ studentId, status: 'submitted' }).sort({ submittedAt: -1 }).limit(20).select('-questions -answers').lean(),
    PlacementSubmission.exists({ studentId, status: 'graded' }),
  ]);
  return { initial: !history.length && !officialPlacement, bankSize: await DiagnosticQuestion.countDocuments({ active: true }), history };
}
export async function startLevelAssessment(studentId: string, mode: 'general' | 'targeted', target?: string) {
  const now = new Date();
  await LevelAttempt.updateMany({ studentId, status: 'active', expiresAt: { $lte: now } }, { $set: { status: 'expired' } });
  const current = await LevelAttempt.findOne({ studentId, status: 'active' });
  if (current) return publicAttempt(current);
  const overview = await levelAssessmentOverview(studentId);
  const bank = await DiagnosticQuestion.find({ active: true }).lean() as unknown as LevelQuestion[];
  if (overview.initial) { mode = 'general'; target = undefined; }
  if (mode === 'targeted' && !target) throw new AppError(400, 'TARGET_REQUIRED', 'Hãy chọn trình độ muốn kiểm tra');
  const recent = await LevelAttempt.find({ studentId, status: 'submitted' }).sort({ submittedAt: -1 }).limit(10).select('questions.id').lean();
  const lastSeen = new Map<string, number>();
  recent.forEach((attempt, index) => attempt.questions.forEach((q) => { if (q.id && !lastSeen.has(q.id)) lastSeen.set(q.id, index); }));
  const pick = (candidates: LevelQuestion[], count: number) => shuffled(candidates)
    .sort((a, b) => (lastSeen.get(b.id) ?? recent.length + 1) - (lastSeen.get(a.id) ?? recent.length + 1))
    .slice(0, count);
  const selected = mode === 'targeted' ? pick(bank.filter((q) => q.target === target), 15)
    : levels.flatMap((level) => pick(bank.filter((q) => q.target === level), 5));
  if (selected.length < (mode === 'general' ? 30 : 15)) throw new AppError(409, 'INSUFFICIENT_BANK', 'Ngân hàng chưa đủ câu cho mức này');
  const questions = shuffled(selected).map((q) => {
    const options = shuffled(q.options.map((text, i) => ({ text, correct: i === q.correct })));
    return { ...q, options: options.map((o) => o.text), correct: options.findIndex((o) => o.correct) };
  });
  try {
    return publicAttempt(await LevelAttempt.create({ studentId, mode, target, initial: overview.initial,
      expiresAt: new Date(now.getTime() + 45 * 60000), questions }));
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return publicAttempt((await LevelAttempt.findOne({ studentId, status: 'active' }))!);
    throw error;
  }
}
export async function submitLevelAssessment(id: string, studentId: string, answers: Record<string, number>) {
  const outcome = await withTransaction(async (session) => {
    const attempt = await LevelAttempt.findOne({ _id: id, studentId, status: 'active' }).session(session);
    if (!attempt) throw new AppError(409, 'ATTEMPT_CLOSED', 'Bài kiểm tra đã nộp hoặc không thuộc tài khoản');
    if (attempt.expiresAt < new Date()) throw new AppError(409, 'ATTEMPT_EXPIRED', 'Lượt kiểm tra đã hết hạn');
    if (Object.keys(answers).length !== attempt.questions.length || attempt.questions.some((q) =>
      !q.id || !Number.isInteger(answers[q.id]) || answers[q.id] < 0 || answers[q.id] >= q.options.length))
      throw new AppError(400, 'INCOMPLETE_ANSWERS', 'Hãy trả lời đầy đủ, đúng bộ câu hỏi của lượt kiểm tra');
    const byLevel: Record<string, { correct: number; total: number }> = {};
    const bySkill: Record<string, { correct: number; total: number }> = {};
    let correct = 0;
    for (const q of attempt.questions) {
      const earned = answers[q.id!] === q.correct ? 1 : 0; correct += earned;
      const measuredSkill = q.skill === 'writing' ? 'grammar' : ['listening', 'speaking', 'pronunciation'].includes(q.skill ?? '') ? 'reading' : q.skill!;
      for (const [map, key] of [[byLevel, q.level!], [bySkill, measuredSkill]] as const) {
        map[key] ??= { correct: 0, total: 0 }; map[key].correct += earned; map[key].total++;
      }
    }
    const percent = Math.round(correct * 100 / attempt.questions.length);
    let level: CefrLevel = 'A1';
    if (attempt.mode === 'general') {
      for (const candidate of levels) {
        if ((byLevel[candidate]?.correct ?? 0) / Math.max(1, byLevel[candidate]?.total ?? 0) < 0.7) break;
        level = candidate;
      }
    } else {
      const targetLevel = attempt.questions[0].level as CefrLevel;
      level = levels[Math.max(0, levels.indexOf(targetLevel) - (percent >= 80 ? 0 : percent >= 60 ? 1 : 2))];
    }
    const ratings = Object.fromEntries(Object.entries(bySkill).map(([skill, score]) => [skill, Math.round(score.correct * 100 / score.total)]));
    const [profile, verified] = await Promise.all([
      StudentProfile.findOne({ userId: studentId }).session(session),
      ProgressSnapshot.exists({ studentId, cefrAuthority: 'teacher', assessedCefr: { $exists: true } }).session(session),
    ]);
    const testedLevel = attempt.questions[0].level as CefrLevel;
    const ceiling = ({ A1: 19, A2: 34, B1: 54, B2: 71, C1: 87, C2: 100 })[testedLevel];
    const calibrated = attempt.mode === 'general' ? ratings : Object.fromEntries(Object.entries(ratings).map(([skill, score]) => [skill, Math.round(score * ceiling / 100)]));
    const eligible = attempt.mode === 'general' || levels.indexOf(testedLevel) >= levels.indexOf(profile?.currentCefr ?? 'A1');
    await applyStudentSkillUpdate({ studentId, ratings: calibrated, alpha: attempt.initial ? 1 : 0.3,
      mode: attempt.initial ? 'replace' : 'ema', source: 'assessment', session,
      cefrOverride: attempt.mode === 'general' && !verified ? level : undefined,
      cefrAuthority: 'diagnostic', evidenceKey: `diagnostic:${id}`, evidenceType: 'diagnostic', questionCount: attempt.questions.length,
      masteryEligible: eligible });
    const result = { level, percent, correct, total: attempt.questions.length, byLevel, ratings,
      notice: 'Đánh giá tham khảo từ câu hỏi khách quan; kỹ năng nghe, nói và viết thực tế cần giảng viên xác nhận.' };
    attempt.status = 'submitted'; attempt.submittedAt = new Date(); attempt.answers = new Map(Object.entries(answers)); attempt.result = result;
    await attempt.save({ session });
    return result;
  });
  if (!await LearningPath.exists({ studentId })) {
    const profile = await StudentProfile.findOne({ userId: studentId }).lean();
    if (!profile?.goal || !hasExplicitGoalTarget(profile.goal.goalType, profile.goal.targetScore))
      return { ...outcome, pathProposalCreated: false, pathNotice: 'Đã lưu kết quả. Hãy chọn mục đích học và mức mục tiêu để lập lộ trình cá nhân.' };
    await generatePersonalizedPath({}, { id: studentId, role: 'student' });
  }
  const proposal = await proposePathRecalculation(studentId, `level-test:${id}`, `Đánh giá lại trình độ: ${outcome.level} · ${outcome.percent}%`);
  return { ...outcome, pathProposalCreated: Boolean(proposal) };
}
