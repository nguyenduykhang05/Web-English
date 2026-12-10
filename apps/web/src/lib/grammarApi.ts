import type {
  AbandonGrammarPracticeInput,
  CefrLevel,
  CheckGrammarAnswerInput,
  GrammarAnswerItem,
  GrammarLevelUnlockSource,
  GrammarNodeStatus,
  GrammarQuestionType,
  GrammarSkipTargetLevel,
  GrammarStarTier,
} from '@webenglish/shared';
import { apiJson } from './apiClient';

export interface GrammarExampleDto {
  en: string;
  vi: string;
  note?: string;
}

export interface GrammarCommonMistakeDto {
  wrong: string;
  right: string;
  whyVi: string;
}

export interface GrammarTheoryDto {
  formula: string;
  rulesVi: string[];
  examples: GrammarExampleDto[];
  commonMistakes: GrammarCommonMistakeDto[];
  tipVi: string;
}

export interface GrammarNodeSummaryDto {
  slug: string;
  cefrLevel: CefrLevel;
  order: number;
  titleVi: string;
  titleEn: string;
  shortTag: string;
  summaryVi: string;
  prerequisiteSlugs: string[];
  status: GrammarNodeStatus;
  starsEarned: 0 | 1 | 2 | 3;
  bestScores: { tier1: number; tier2: number; tier3: number };
  attemptsCount: number;
  isCurrentRecommended: boolean;
  lockReason?: string;
}

export interface GrammarLevelSummaryDto {
  level: CefrLevel;
  titleVi: string;
  subtitleVi: string;
  badgeText: string;
  unlocked: boolean;
  unlockSource?: GrammarLevelUnlockSource;
  unlockedAt?: string;
  bypassed: boolean;
  canSkipExam: boolean;
  skipExamTarget?: GrammarSkipTargetLevel;
  testedPrerequisiteLevel?: CefrLevel;
  starsEarned: number;
  maxStars: number;
  completedNodesCount: number;
  masteredNodesCount: number;
  totalNodesCount: number;
  nodes: GrammarNodeSummaryDto[];
}

export interface GrammarSkipHistoryItemDto {
  id: string;
  targetLevel: GrammarSkipTargetLevel;
  testedLevel: CefrLevel;
  submittedAt?: string;
  scorePercent: number;
  passed: boolean;
  byNode: {
    nodeSlug: string;
    nodeTitleVi: string;
    correct: number;
    total: number;
    accuracyPercent: number;
  }[];
}

export interface GrammarRoadmapDto {
  summary: {
    totalStarsEarned: number;
    totalMaxStars: number;
    completedNodesCount: number;
    masteredNodesCount: number;
    totalNodesCount: number;
    highestUnlockedLevel: CefrLevel;
    recommendedNodeSlug?: string;
    profileCefr: CefrLevel | null;
    totalXp: number;
    currentStreakDays: number;
  };
  levels: GrammarLevelSummaryDto[];
  activeSkipExam: {
    id: string;
    targetLevel: GrammarSkipTargetLevel;
    testedLevel: CefrLevel;
    expiresAt: string;
    questionCount: number;
  } | null;
  skipExamHistory: GrammarSkipHistoryItemDto[];
}

export interface GrammarSanitizedQuestionDto {
  id: string;
  starLevel: GrammarStarTier;
  type: GrammarQuestionType;
  prompt: string;
  sentence?: string;
  options?: string[];
  tokens?: string[];
  nodeSlug?: string;
  nodeTitleVi?: string;
}

export interface GrammarTierDto {
  starLevel: GrammarStarTier;
  labelVi: string;
  titleVi: string;
  descriptionVi: string;
  unlocked: boolean;
  passed: boolean;
  bestScore: number;
  passThreshold: number;
  timePerQuestionSec: number;
  strictMode: boolean;
  questionCount: number;
  questions: GrammarSanitizedQuestionDto[];
}

export interface GrammarNodeDetailDto {
  node: {
    slug: string;
    cefrLevel: CefrLevel;
    order: number;
    titleVi: string;
    titleEn: string;
    shortTag: string;
    summaryVi: string;
    prerequisiteSlugs: string[];
    theory: GrammarTheoryDto;
  };
  unlocked: boolean;
  lockReason?: string;
  starsEarned: 0 | 1 | 2 | 3;
  bestScores: { tier1: number; tier2: number; tier3: number };
  attemptsCount: number;
  tiers: GrammarTierDto[];
}

export interface GrammarCheckAnswerResultDto {
  questionId: string;
  starLevel: GrammarStarTier;
  isCorrect: boolean;
  userAnswer: string;
  correctAnswer: string;
  explanationVi: string;
  strictFailed: boolean;
}

export interface GrammarPracticeResultDto {
  nodeSlug: string;
  cefrLevel: CefrLevel;
  starLevel: GrammarStarTier;
  scorePercent: number;
  correctCount: number;
  totalCount: number;
  passed: boolean;
  passThreshold: number;
  strictMode: boolean;
  previousStars: 0 | 1 | 2 | 3;
  starsEarned: 0 | 1 | 2 | 3;
  bestScores: { tier1: number; tier2: number; tier3: number };
  xpEarned: number;
  totalXp: number;
  currentStreakDays: number;
  unlockedNextNodeSlug?: string;
  unlockedLevel?: CefrLevel;
  details: {
    questionId: string;
    prompt: string;
    sentence?: string;
    isCorrect: boolean;
    userAnswer: string;
    correctAnswer: string;
    explanationVi: string;
  }[];
}

export interface GrammarSkipExamActiveDto {
  id: string;
  targetLevel: GrammarSkipTargetLevel;
  testedLevel: CefrLevel;
  status: 'active';
  expiresAt: string;
  durationMinutes: number;
  passThreshold: number;
  questions: GrammarSanitizedQuestionDto[];
}

export interface GrammarSkipExamResultDto {
  id: string;
  targetLevel: GrammarSkipTargetLevel;
  testedLevel: CefrLevel;
  submittedAt?: string;
  scorePercent: number;
  correctCount: number;
  totalCount: number;
  passed: boolean;
  passThreshold: number;
  unlockedLevels: CefrLevel[];
  byNode: {
    nodeSlug: string;
    nodeTitleVi: string;
    correct: number;
    total: number;
    accuracyPercent: number;
  }[];
  weakNodes: {
    nodeSlug: string;
    nodeTitleVi: string;
    correct: number;
    total: number;
    accuracyPercent: number;
  }[];
  details: {
    questionId: string;
    nodeSlug: string;
    nodeTitleVi: string;
    prompt: string;
    isCorrect: boolean;
    userAnswer: string;
    correctAnswer: string;
    explanationVi: string;
  }[];
}

export interface GrammarHistoryItemDto {
  id: string;
  kind: 'practice' | 'skip_exam';
  nodeSlug?: string;
  title: string;
  cefrLevel: CefrLevel;
  starLevel?: GrammarStarTier;
  tierLabel: string;
  status: 'completed' | 'abandoned';
  abandonReason?: 'exit' | 'strict_mistake';
  scorePercent: number;
  correctCount: number;
  totalCount: number;
  passed: boolean;
  xpEarned: number;
  createdAt: string;
  details: {
    questionId: string;
    prompt: string;
    sentence?: string;
    isCorrect: boolean;
    userAnswer: string;
    correctAnswer: string;
    explanationVi: string;
  }[];
}

export interface GrammarHistoryResponseDto {
  summary: {
    totalAttempts: number;
    passedCount: number;
    avgScorePercent: number;
    totalXp: number;
    currentStreakDays: number;
  };
  items: GrammarHistoryItemDto[];
}

export interface DictionaryLookupDto {
  term: string;
  ipa: string;
  partOfSpeech: string;
  meaningVi: string;
  definitionEn: string;
  exampleEn: string;
  audioUsUrl?: string;
  audioUkUrl?: string;
  cambridgeUrl: string;
  oxfordUrl: string;
}

export function fetchGrammarRoadmap() {
  return apiJson<GrammarRoadmapDto>('/api/v1/grammar/roadmap');
}

export function fetchGrammarNodeDetail(slug: string) {
  return apiJson<GrammarNodeDetailDto>(`/api/v1/grammar/nodes/${encodeURIComponent(slug)}`);
}

export function checkGrammarAnswer(slug: string, payload: CheckGrammarAnswerInput) {
  return apiJson<GrammarCheckAnswerResultDto>(
    `/api/v1/grammar/nodes/${encodeURIComponent(slug)}/check-answer`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function abandonGrammarPractice(slug: string, payload: AbandonGrammarPracticeInput) {
  return apiJson<{ id: string; status: string }>(
    `/api/v1/grammar/nodes/${encodeURIComponent(slug)}/abandon`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function submitGrammarNodePractice(
  slug: string,
  payload: { starLevel: GrammarStarTier; answers: GrammarAnswerItem[] },
) {
  return apiJson<GrammarPracticeResultDto>(
    `/api/v1/grammar/nodes/${encodeURIComponent(slug)}/practice`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function startGrammarSkipExam(targetLevel: GrammarSkipTargetLevel) {
  return apiJson<GrammarSkipExamActiveDto>('/api/v1/grammar/skip-exams/start', {
    method: 'POST',
    body: JSON.stringify({ targetLevel }),
  });
}

export function fetchGrammarSkipExam(attemptId: string) {
  return apiJson<GrammarSkipExamActiveDto | GrammarSkipExamResultDto>(
    `/api/v1/grammar/skip-exams/${encodeURIComponent(attemptId)}`,
  );
}

export function submitGrammarSkipExam(attemptId: string, answers: GrammarAnswerItem[]) {
  return apiJson<GrammarSkipExamResultDto>(
    `/api/v1/grammar/skip-exams/${encodeURIComponent(attemptId)}/submit`,
    {
      method: 'POST',
      body: JSON.stringify({ answers }),
    },
  );
}

export function fetchGrammarHistory() {
  return apiJson<GrammarHistoryResponseDto>('/api/v1/grammar/history');
}

export function lookupGrammarWord(word: string) {
  return apiJson<DictionaryLookupDto>(
    `/api/v1/practice/lookup?word=${encodeURIComponent(word)}`,
  );
}

export function saveWordToSrs(payload: {
  term: string;
  meaningVi: string;
  ipa?: string;
  partOfSpeech?: string;
  exampleEn?: string;
  definitionEn?: string;
  contextNote?: string;
  cefrLevel?: CefrLevel;
}) {
  return apiJson<{ id: string }>('/api/v1/practice/cards', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
