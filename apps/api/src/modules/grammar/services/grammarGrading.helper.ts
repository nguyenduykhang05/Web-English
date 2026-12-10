import type {
  GrammarAnswerItem,
  GrammarQuestionType,
  GrammarStarTier,
} from '@webenglish/shared';

export const NODE_PRACTICE_PASS_PERCENT = 75;
export const SKIP_EXAM_PASS_PERCENT = 80;
export const SKIP_EXAM_DURATION_MINUTES = 15;
export const SKIP_EXAM_QUESTION_COUNT = 12;

export const TIER_CONFIG: Record<
  GrammarStarTier,
  {
    labelVi: string;
    titleVi: string;
    descriptionVi: string;
    timePerQuestionSec: number;
    passThreshold: number;
    strictMode: boolean;
  }
> = {
  1: {
    labelVi: 'Dễ',
    titleVi: 'Dễ · Nền tảng (1★)',
    descriptionVi: '45 giây/câu · Giữ gợi ý ngữ cảnh · Đạt ≥ 75% nhận 1★.',
    timePerQuestionSec: 45,
    passThreshold: 75,
    strictMode: false,
  },
  2: {
    labelVi: 'Vừa',
    titleVi: 'Vừa · Vận dụng (2★)',
    descriptionVi: '30 giây/câu · Bấm tra từ tại chỗ · Đạt ≥ 75% nhận 2★.',
    timePerQuestionSec: 30,
    passThreshold: 75,
    strictMode: false,
  },
  3: {
    labelVi: 'Khó',
    titleVi: 'Khó · Thành thạo (3★)',
    descriptionVi: '30 giây/câu · Chính xác 100% (sai 1 câu quay lại ôn Lý thuyết) · Nhận 3★.',
    timePerQuestionSec: 30,
    passThreshold: 100,
    strictMode: true,
  },
};

export interface GradableExercise {
  id: string;
  starLevel: GrammarStarTier;
  type: GrammarQuestionType;
  prompt: string;
  sentence?: string;
  options?: string[];
  correctIndex?: number;
  acceptedAnswers?: string[];
  tokens?: string[];
  correctSentence?: string;
  acceptedSentences?: string[];
  explanationVi: string;
  nodeSlug?: string;
  nodeTitleVi?: string;
}

export interface SanitizedGrammarExercise {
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

export interface GradedExerciseResult {
  isCorrect: boolean;
  userAnswer: string;
  correctAnswer: string;
  explanationVi: string;
}

export function normalizeGrammarAnswer(input: string): string {
  return input
    .replace(/[’‘`]/g, "'")
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/[.!?]+$/g, '')
    .toLowerCase();
}

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function shuffleTokensDeterministically(tokens: string[], seed: string): string[] {
  const result = [...tokens];
  if (result.length < 2) return result;

  let state = hashSeed(seed) || 1;
  for (let i = result.length - 1; i > 0; i -= 1) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }

  const hasDistinct = new Set(tokens).size >= 2;
  if (hasDistinct && result.every((token, index) => token === tokens[index])) {
    const first = result.shift();
    if (first !== undefined) result.push(first);
  }
  return result;
}

export function sanitizeExerciseForClient(
  exercise: GradableExercise,
  extra?: { seed?: string; nodeSlug?: string; nodeTitleVi?: string },
): SanitizedGrammarExercise {
  const sanitized: SanitizedGrammarExercise = {
    id: exercise.id,
    starLevel: exercise.starLevel,
    type: exercise.type,
    prompt: exercise.prompt,
  };
  if (exercise.sentence) sanitized.sentence = exercise.sentence;
  if (exercise.options?.length) sanitized.options = [...exercise.options];
  if (exercise.type === 'word_order' && exercise.tokens?.length) {
    sanitized.tokens = shuffleTokensDeterministically(
      exercise.tokens,
      extra?.seed ?? exercise.id,
    );
  }
  const nodeSlug = extra?.nodeSlug ?? exercise.nodeSlug;
  const nodeTitleVi = extra?.nodeTitleVi ?? exercise.nodeTitleVi;
  if (nodeSlug) sanitized.nodeSlug = nodeSlug;
  if (nodeTitleVi) sanitized.nodeTitleVi = nodeTitleVi;
  return sanitized;
}

export function gradeGrammarExercise(
  exercise: GradableExercise,
  answer?: GrammarAnswerItem,
): GradedExerciseResult {
  if (exercise.type === 'mcq' || exercise.type === 'error_correction') {
    const options = exercise.options ?? [];
    const correctIndex = exercise.correctIndex ?? -1;
    const selectedIndex = answer?.selectedIndex;
    const isCorrect =
      typeof selectedIndex === 'number' &&
      Number.isInteger(selectedIndex) &&
      selectedIndex === correctIndex;
    const userAnswer =
      typeof selectedIndex === 'number' && options[selectedIndex] ? options[selectedIndex] : '';
    const correctAnswer = options[correctIndex] ?? '';
    return {
      isCorrect,
      userAnswer,
      correctAnswer,
      explanationVi: exercise.explanationVi,
    };
  }

  if (exercise.type === 'fill_blank') {
    const rawUser = answer?.textAnswer ?? '';
    const normalizedUser = normalizeGrammarAnswer(rawUser);
    const accepted = exercise.acceptedAnswers ?? [];
    const isCorrect =
      normalizedUser.length > 0 &&
      accepted.some((candidate) => normalizeGrammarAnswer(candidate) === normalizedUser);
    return {
      isCorrect,
      userAnswer: rawUser.trim(),
      correctAnswer: accepted[0] ?? '',
      explanationVi: exercise.explanationVi,
    };
  }

  // word_order
  const rawUser = answer?.textAnswer ?? '';
  const normalizedUser = normalizeGrammarAnswer(rawUser);
  const candidates = [
    ...(exercise.correctSentence ? [exercise.correctSentence] : []),
    ...(exercise.acceptedSentences ?? []),
  ];
  const isCorrect =
    normalizedUser.length > 0 &&
    candidates.some((candidate) => normalizeGrammarAnswer(candidate) === normalizedUser);
  return {
    isCorrect,
    userAnswer: rawUser.trim(),
    correctAnswer: exercise.correctSentence ?? candidates[0] ?? '',
    explanationVi: exercise.explanationVi,
  };
}
