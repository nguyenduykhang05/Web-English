import type { ApiVocabCardDto } from '@/lib/apiClient';

export type VocabQuizOptionKey = 'A' | 'B' | 'C' | 'D';
export type VocabQuizMode = 'lesson' | 'topic_exam' | 'dictation' | 'pronunciation';

export interface VocabQuizMcqQuestion {
  id: string;
  type: 'mcq_meaning';
  card: ApiVocabCardDto;
  promptTerm: string;
  options: {
    key: VocabQuizOptionKey;
    text: string;
    isCorrect: boolean;
  }[];
  timeLimitSec: number;
}

export interface VocabQuizClozeQuestion {
  id: string;
  type: 'fill_blank';
  card: ApiVocabCardDto;
  sentenceBefore: string;
  blankAnswer: string;
  sentenceAfter: string;
  fullSentence: string;
  partOfSpeechVi: string;
  timeLimitSec: number;
}

export interface VocabQuizDictationQuestion {
  id: string;
  type: 'dictation';
  card: ApiVocabCardDto;
  answer: string;
  wordCount: number;
  partOfSpeechVi: string;
  timeLimitSec: number;
}

export interface VocabQuizPronunciationQuestion {
  id: string;
  type: 'pronunciation';
  card: ApiVocabCardDto;
  targetTerm: string;
  ipa: string;
  meaningVi: string;
  timeLimitSec: number;
}

export type VocabQuizQuestion =
  | VocabQuizMcqQuestion
  | VocabQuizClozeQuestion
  | VocabQuizDictationQuestion
  | VocabQuizPronunciationQuestion;

const OPTION_KEYS: VocabQuizOptionKey[] = ['A', 'B', 'C', 'D'];

const FALLBACK_DISTRACTOR_MEANINGS = [
  'đánh giá thường xuyên',
  'bảng xếp hạng trường',
  'kiểm tra chuẩn hoá',
  'quản lý thời gian',
  'phát triển bền vững',
  'nghiên cứu thực nghiệm',
  'kỹ năng phản biện',
  'tài liệu tham khảo',
  'cộng tác nhóm hiệu quả',
  'nâng cao nhận thức',
  'môi trường học tập',
  'chiến lược dài hạn',
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function shuffleWithRng<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function mapPartOfSpeechVi(pos?: string): string {
  const norm = (pos ?? '').trim().toLowerCase();
  if (!norm) return '';
  if (norm === 'n' || norm === 'noun' || norm === 'nouns') return 'danh từ';
  if (norm === 'v' || norm === 'verb' || norm === 'verbs') return 'động từ';
  if (norm === 'adj' || norm === 'adjective') return 'tính từ';
  if (norm === 'adv' || norm === 'adverb') return 'trạng từ';
  if (norm === 'prep' || norm === 'preposition') return 'giới từ';
  if (norm === 'conj' || norm === 'conjunction') return 'liên từ';
  if (norm === 'phrase' || norm === 'idiom' || norm === 'collocation') return 'cụm từ';
  return norm;
}

export function extractClozeParts(
  exampleEn: string | undefined,
  term: string,
): { before: string; answer: string; after: string } | null {
  const sentence = (exampleEn ?? '').trim();
  const cleanTerm = term.trim();
  if (!sentence || !cleanTerm) return null;

  const exactRegex = new RegExp(`\\b${escapeRegExp(cleanTerm)}\\b`, 'i');
  const exactMatch = exactRegex.exec(sentence);
  if (exactMatch && exactMatch.index !== undefined) {
    const answer = exactMatch[0];
    return {
      before: sentence.slice(0, exactMatch.index),
      answer,
      after: sentence.slice(exactMatch.index + answer.length),
    };
  }

  const words = cleanTerm.split(/\s+/).filter((w) => w.length >= 4);
  if (words.length === 1) {
    const stem = words[0].slice(0, Math.max(4, words[0].length - 2));
    const stemRegex = new RegExp(`\\b${escapeRegExp(stem)}[a-zA-Z]*\\b`, 'i');
    const stemMatch = stemRegex.exec(sentence);
    if (stemMatch && stemMatch.index !== undefined) {
      const answer = stemMatch[0];
      return {
        before: sentence.slice(0, stemMatch.index),
        answer,
        after: sentence.slice(stemMatch.index + answer.length),
      };
    }
  }

  return null;
}

function normalizeQuizText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ');
}

export function isVocabAnswerCorrect(
  expectedPrimary: string,
  expectedAlt: string | undefined,
  typed: string,
): boolean {
  const candidate = normalizeQuizText(typed);
  if (!candidate) return false;
  if (candidate === normalizeQuizText(expectedPrimary)) return true;
  if (expectedAlt && candidate === normalizeQuizText(expectedAlt)) return true;
  return false;
}

export function formatQuizClock(secondsLeft: number): string {
  const safe = Math.max(0, Math.floor(secondsLeft));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function buildInterleavedExercisePool(
  cards: ApiVocabCardDto[],
  distractorPool: ApiVocabCardDto[],
  rng: () => number,
  maxItems: number,
): (VocabQuizMcqQuestion | VocabQuizClozeQuestion)[] {
  const meaningPoolSet = new Map<string, string>();
  for (const item of [...distractorPool, ...cards]) {
    const clean = item.meaningVi.trim();
    const norm = normalizeQuizText(clean);
    if (clean && !meaningPoolSet.has(norm)) {
      meaningPoolSet.set(norm, clean);
    }
  }
  for (const fallback of FALLBACK_DISTRACTOR_MEANINGS) {
    const norm = normalizeQuizText(fallback);
    if (!meaningPoolSet.has(norm)) {
      meaningPoolSet.set(norm, fallback);
    }
  }
  const allMeanings = Array.from(meaningPoolSet.entries());

  const mcqPool: VocabQuizMcqQuestion[] = shuffleWithRng(cards, rng).map((card, i) => {
    const targetNorm = normalizeQuizText(card.meaningVi);
    const otherMeanings = shuffleWithRng(
      allMeanings.filter(([norm]) => norm !== targetNorm).map(([, text]) => text),
      rng,
    ).slice(0, 3);

    const rawOptions = shuffleWithRng(
      [
        { text: card.meaningVi.trim(), isCorrect: true },
        ...otherMeanings.map((text) => ({ text, isCorrect: false })),
      ],
      rng,
    );

    return {
      id: `mcq-${card.id}-${i}`,
      type: 'mcq_meaning',
      card,
      promptTerm: card.term,
      options: rawOptions.map((opt, idx) => ({
        key: OPTION_KEYS[idx] ?? 'A',
        text: opt.text,
        isCorrect: opt.isCorrect,
      })),
      timeLimitSec: 15,
    };
  });

  const clozePool: VocabQuizClozeQuestion[] = [];
  for (const card of shuffleWithRng(cards, rng)) {
    const parts = extractClozeParts(card.exampleEn, card.term);
    if (!parts) continue;
    clozePool.push({
      id: `cloze-${card.id}-${clozePool.length}`,
      type: 'fill_blank',
      card,
      sentenceBefore: parts.before,
      blankAnswer: parts.answer,
      sentenceAfter: parts.after,
      fullSentence: (card.exampleEn ?? '').trim(),
      partOfSpeechVi: mapPartOfSpeechVi(card.partOfSpeech),
      timeLimitSec: 25,
    });
  }

  const questions: (VocabQuizMcqQuestion | VocabQuizClozeQuestion)[] = [];
  let mIdx = 0;
  let cIdx = 0;
  let turnMcq = true;

  while (questions.length < maxItems && (mIdx < mcqPool.length || cIdx < clozePool.length)) {
    if (turnMcq) {
      if (mIdx < mcqPool.length) {
        questions.push(mcqPool[mIdx]);
        mIdx += 1;
      } else if (cIdx < clozePool.length) {
        questions.push(clozePool[cIdx]);
        cIdx += 1;
      }
    } else {
      if (cIdx < clozePool.length) {
        questions.push(clozePool[cIdx]);
        cIdx += 1;
      } else if (mIdx < mcqPool.length) {
        questions.push(mcqPool[mIdx]);
        mIdx += 1;
      }
    }
    turnMcq = !turnMcq;
  }

  return questions;
}

export function buildVocabQuizQuestions(
  cards: ApiVocabCardDto[],
  distractorPool: ApiVocabCardDto[],
  mode: VocabQuizMode,
  rng: () => number = Math.random,
): VocabQuizQuestion[] {
  if (!cards.length) return [];

  if (mode === 'dictation') {
    return shuffleWithRng(cards, rng)
      .slice(0, 10)
      .map((card, i) => ({
        id: `dictation-${card.id}-${i}`,
        type: 'dictation',
        card,
        answer: card.term.trim(),
        wordCount: card.term.trim().split(/\s+/).filter(Boolean).length,
        partOfSpeechVi: mapPartOfSpeechVi(card.partOfSpeech),
        timeLimitSec: 25,
      }));
  }

  if (mode === 'pronunciation') {
    return shuffleWithRng(cards, rng)
      .slice(0, 10)
      .map((card, i) => ({
        id: `pron-${card.id}-${i}`,
        type: 'pronunciation',
        card,
        targetTerm: card.term.trim(),
        ipa: card.ipa,
        meaningVi: card.meaningVi,
        timeLimitSec: 25,
      }));
  }

  if (mode === 'lesson') {
    return buildInterleavedExercisePool(cards, distractorPool, rng, 10);
  }

  // mode === 'topic_exam': up to 25 exercise questions + up to 5 dictation questions (total <= 30)
  const dictationCount =
    cards.length >= 2 ? Math.min(5, Math.max(1, Math.round(cards.length / 4))) : 0;
  const exerciseCap = Math.min(25, 30 - dictationCount);
  const exercises = buildInterleavedExercisePool(cards, distractorPool, rng, exerciseCap);
  const dictations: VocabQuizDictationQuestion[] =
    dictationCount > 0
      ? shuffleWithRng(cards, rng)
          .slice(0, dictationCount)
          .map((card, i) => ({
            id: `topic-dict-${card.id}-${i}`,
            type: 'dictation',
            card,
            answer: card.term.trim(),
            wordCount: card.term.trim().split(/\s+/).filter(Boolean).length,
            partOfSpeechVi: mapPartOfSpeechVi(card.partOfSpeech),
            timeLimitSec: 25,
          }))
      : [];

  return [...exercises, ...dictations];
}
