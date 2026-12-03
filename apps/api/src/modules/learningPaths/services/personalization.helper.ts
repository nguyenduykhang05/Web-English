import { randomUUID } from 'node:crypto';
import type { CefrLevel, GoalType, SkillKey, SkillScores } from '@webenglish/shared';
import type { ILearningMilestone } from '../models/learningPath.model.js';

const CEFR: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const SKILL_NAMES: Record<SkillKey, string> = {
  listening: 'Nghe', speaking: 'Nói', reading: 'Đọc', writing: 'Viết',
  vocabulary: 'Từ vựng', grammar: 'Ngữ pháp', pronunciation: 'Phát âm',
};
export const GOAL_SKILLS: Record<GoalType, SkillKey[]> = {
  ielts: ['listening', 'speaking', 'reading', 'writing'],
  toeic: ['listening', 'reading', 'grammar', 'vocabulary'],
  communication: ['speaking', 'listening', 'pronunciation'],
  business: ['speaking', 'writing', 'listening', 'vocabulary'],
  kids: ['listening', 'speaking', 'vocabulary', 'pronunciation'],
  interview: ['speaking', 'listening', 'pronunciation'],
  other: ['listening', 'speaking', 'reading', 'writing'],
};

export function nextCefr(current: CefrLevel): CefrLevel {
  return CEFR[Math.min(CEFR.indexOf(current) + 1, CEFR.length - 1)];
}

export function resolveGoalTarget(goal: GoalType, score: string | undefined, fallback: CefrLevel): CefrLevel {
  const value = score?.trim().toUpperCase();
  if (CEFR.includes(value as CefrLevel)) return value as CefrLevel;
  const band = goal === 'ielts' ? Number(value?.replace(/^IELTS\s*/, '')) : NaN;
  if (!Number.isFinite(band) || band < 1 || band > 9) return fallback;
  return band >= 8.5 ? 'C2' : band >= 7 ? 'C1' : band >= 5.5 ? 'B2' : band >= 4 ? 'B1' : 'A2';
}
export function hasExplicitGoalTarget(goal: GoalType, score?: string): boolean {
  const value = score?.trim().toUpperCase();
  if (CEFR.includes(value as CefrLevel)) return true;
  const band = goal === 'ielts' && value ? Number(value.replace(/^IELTS\s*/, '')) : NaN;
  return Number.isFinite(band) && band >= 1 && band <= 9 && Number.isInteger(band * 2);
}

/** Allocate the complete budget by measured weakness and the learner's goal. */
export function buildPersonalizedMilestones(input: {
  scores: SkillScores; goal: GoalType; currentCefr: CefrLevel;
  targetCefr: CefrLevel; totalSessions: number; measuredSkills?: SkillKey[];
}): ILearningMilestone[] {
  const candidates = (Object.keys(SKILL_NAMES) as SkillKey[])
    .map((skill) => ({ skill, weight: Math.max(1, 100 - input.scores[skill]) +
      (GOAL_SKILLS[input.goal].includes(skill) ? 10 : 0) }))
    .sort((a, b) => b.weight - a.weight)
    .filter((item, index) => GOAL_SKILLS[input.goal].includes(item.skill) || index === 0)
    .slice(0, input.totalSessions);
  const weightSum = candidates.reduce((sum, item) => sum + item.weight, 0);
  const extra = input.totalSessions - candidates.length;
  const allocations = candidates.map((item) => {
    const raw = extra * item.weight / weightSum;
    return { ...item, sessions: 1 + Math.floor(raw), fraction: raw % 1 };
  });
  let remainder = input.totalSessions - allocations.reduce((sum, item) => sum + item.sessions, 0);
  for (const item of [...allocations].sort((a, b) => b.fraction - a.fraction)) {
    if (remainder-- <= 0) break;
    item.sessions++;
  }
  return allocations.map((item, index) => ({
    id: `ms-${randomUUID()}`,
    title: `Chặng ${index + 1}: ${SKILL_NAMES[item.skill]} theo mục tiêu ${input.goal.toUpperCase()}`,
    description: `${!input.measuredSkills || input.measuredSkills.includes(item.skill) ? `Điểm được ghi nhận ${input.scores[item.skill]}/100.` : 'Kỹ năng chưa được đánh giá; giáo viên cần xác định mức ban đầu.'} Dự kiến ${item.sessions} buổi luyện tập và đánh giá cuối chặng. Đủ số buổi chưa đồng nghĩa đã đạt mục tiêu CEFR ${input.targetCefr}.`,
    cefrTarget: input.targetCefr, skillFocus: item.skill,
    plannedSessions: item.sessions, completedSessions: 0, legacyCompletedSessions: 0,
    status: 'proposed', source: 'rule_engine',
    aiReason: `Ưu tiên dựa trên điểm ${SKILL_NAMES[item.skill]} và mục tiêu ${input.goal}; chờ giáo viên phê duyệt.`,
  }));
}
