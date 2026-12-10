import { describe, expect, it } from 'vitest';
import type { ApiVocabCardDto } from './apiClient';
import {
  buildVocabQuizQuestions,
  extractClozeParts,
  formatQuizClock,
  isVocabAnswerCorrect,
} from './vocabQuizHelpers';

function makeCard(index: number, overrides: Partial<ApiVocabCardDto> = {}): ApiVocabCardDto {
  return {
    id: `card-${index}`,
    deckId: 'deck-1',
    term: `term${index}`,
    ipa: '/tɜːm/',
    partOfSpeech: 'noun',
    meaningVi: `nghĩa tiếng Việt ${index}`,
    exampleEn: `This sample sentence highlights term${index} in context.`,
    cefrLevel: 'B1',
    starred: false,
    repetitions: 0,
    intervalDays: 0,
    dueAt: '2026-12-08T00:00:00.000Z',
    isDue: true,
    intervalPreviews: {
      again: '10p',
      hard: '1d',
      good: '1d',
      easy: '4d',
    },
    ...overrides,
  };
}

describe('extractClozeParts', () => {
  it('extracts exact multi-word phrases and preserves surrounding spacing', () => {
    const res = extractClozeParts(
      'Every student signs a statement on academic integrity before exams.',
      'academic integrity',
    );
    expect(res).toEqual({
      before: 'Every student signs a statement on ',
      answer: 'academic integrity',
      after: ' before exams.',
    });
  });

  it('extracts inflected word forms via stem matching', () => {
    const res = extractClozeParts(
      'The project attracted motivated volunteers who were eager to support local schools.',
      'motivate',
    );
    expect(res).toEqual({
      before: 'The project attracted ',
      answer: 'motivated',
      after: ' volunteers who were eager to support local schools.',
    });
  });

  it('returns null when example sentence is absent or does not contain the term', () => {
    expect(extractClozeParts('', 'academic')).toBeNull();
    expect(extractClozeParts('The weather looks bright today.', 'integrity')).toBeNull();
  });
});

describe('isVocabAnswerCorrect', () => {
  it('accepts primary or alternative term with case/whitespace/apostrophe tolerance', () => {
    expect(isVocabAnswerCorrect('motivated', 'motivate', '  MOTIVATED  ')).toBe(true);
    expect(isVocabAnswerCorrect("can't", undefined, 'can’t')).toBe(true);
    expect(isVocabAnswerCorrect('motivated', 'motivate', 'motivate')).toBe(true);
    expect(isVocabAnswerCorrect('motivated', undefined, '')).toBe(false);
    expect(isVocabAnswerCorrect('motivated', undefined, 'unmotivated')).toBe(false);
  });
});

describe('formatQuizClock', () => {
  it('formats countdown clocks as m:ss', () => {
    expect(formatQuizClock(13)).toBe('0:13');
    expect(formatQuizClock(25)).toBe('0:25');
    expect(formatQuizClock(0)).toBe('0:00');
    expect(formatQuizClock(-5)).toBe('0:00');
    expect(formatQuizClock(65)).toBe('1:05');
  });
});

describe('buildVocabQuizQuestions', () => {
  it('interleaves MCQ and Fill-in-the-Blank for lesson and appends Dictation in topic_exam (25+5=30)', () => {
    const cards = Array.from({ length: 20 }, (_, i) => makeCard(i + 1));
    let seed = 0.25;
    const deterministicRng = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };

    const lessonQuestions = buildVocabQuizQuestions(cards, cards, 'lesson', deterministicRng);
    expect(lessonQuestions).toHaveLength(10);
    expect(lessonQuestions[0].type).toBe('mcq_meaning');
    expect(lessonQuestions[1].type).toBe('fill_blank');

    for (const q of lessonQuestions) {
      if (q.type === 'mcq_meaning') {
        expect(q.options).toHaveLength(4);
        expect(q.options.map((o) => o.key)).toEqual(['A', 'B', 'C', 'D']);
        expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
        expect(new Set(q.options.map((o) => o.text)).size).toBe(4);
        expect(q.timeLimitSec).toBe(15);
      } else if (q.type === 'fill_blank') {
        expect(q.timeLimitSec).toBe(25);
        expect(q.blankAnswer.length).toBeGreaterThan(0);
      }
    }

    const topicExamQuestions = buildVocabQuizQuestions(cards, cards, 'topic_exam', deterministicRng);
    expect(topicExamQuestions).toHaveLength(30);
    const dictationInExam = topicExamQuestions.filter((q) => q.type === 'dictation');
    expect(dictationInExam).toHaveLength(5);
    expect(topicExamQuestions.slice(0, 25).every((q) => q.type !== 'dictation')).toBe(true);
  });

  it('builds dedicated dictation and pronunciation drill lists', () => {
    const cards = Array.from({ length: 5 }, (_, i) => makeCard(i + 1));
    const dictations = buildVocabQuizQuestions(cards, cards, 'dictation', () => 0.3);
    expect(dictations).toHaveLength(5);
    expect(dictations.every((q) => q.type === 'dictation')).toBe(true);

    const pronunciations = buildVocabQuizQuestions(cards, cards, 'pronunciation', () => 0.3);
    expect(pronunciations).toHaveLength(5);
    expect(pronunciations.every((q) => q.type === 'pronunciation')).toBe(true);
  });

  it('fills 4 distinct options using fallback distractors even when only 1 card exists', () => {
    const single = [makeCard(1, { exampleEn: undefined })];
    const questions = buildVocabQuizQuestions(single, [], 'lesson', () => 0.4);
    expect(questions).toHaveLength(1);
    const first = questions[0];
    expect(first.type).toBe('mcq_meaning');
    if (first.type === 'mcq_meaning') {
      expect(first.options).toHaveLength(4);
      expect(first.options.filter((o) => o.isCorrect)).toHaveLength(1);
    }
  });
});
