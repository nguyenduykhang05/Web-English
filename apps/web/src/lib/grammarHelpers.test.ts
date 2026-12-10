import { describe, expect, it } from 'vitest';
import {
  cefrLevelRank,
  computeXpTreeStage,
  formatCountdownMmSs,
  formatSecondsClock,
  getGrammarCategoryLabel,
  isQuestionAnswered,
  starTierStatusText,
  toggleWordOrderToken,
} from './grammarHelpers';

describe('grammarHelpers', () => {
  it('formats countdown timers safely without negative values', () => {
    const base = new Date('2026-12-07T12:00:00Z').getTime();
    const expires = new Date(base + 125_000).toISOString();
    expect(formatCountdownMmSs(expires, base)).toBe('02:05');
    expect(formatCountdownMmSs(expires, base + 200_000)).toBe('00:00');
  });

  it('ranks CEFR levels in ascending order', () => {
    expect(cefrLevelRank('A1')).toBe(0);
    expect(cefrLevelRank('B2')).toBe(3);
    expect(cefrLevelRank('C2')).toBe(5);
    expect(cefrLevelRank(null)).toBe(-1);
  });

  it('toggles word-order chips and builds sentence accurately', () => {
    const tokens = ['study', 'I', 'daily.', 'English'];
    const step1 = toggleWordOrderToken([], 1, tokens);
    expect(step1).toEqual({ nextIndices: [1], sentence: 'I' });

    const step2 = toggleWordOrderToken(step1.nextIndices, 0, tokens);
    expect(step2).toEqual({ nextIndices: [1, 0], sentence: 'I study' });

    const step3 = toggleWordOrderToken(step2.nextIndices, 0, tokens);
    expect(step3).toEqual({ nextIndices: [1], sentence: 'I' });
  });

  it('detects answered questions for both choice and text types', () => {
    expect(
      isQuestionAnswered(
        { id: 'q1', starLevel: 1, type: 'mcq', prompt: 'Pick', options: ['a', 'b'] },
        { questionId: 'q1', selectedIndex: 0 },
      ),
    ).toBe(true);
    expect(
      isQuestionAnswered(
        { id: 'q2', starLevel: 2, type: 'fill_blank', prompt: 'Fill' },
        { questionId: 'q2', textAnswer: '   ' },
      ),
    ).toBe(false);
    expect(starTierStatusText(3)).toContain('3★');
  });

  it('computes 6-stage XP tree progress and grammar category tags accurately', () => {
    const start = computeXpTreeStage(0);
    expect(start.current.nameVi).toBe('Hạt giống');
    expect(start.next?.nameVi).toBe('Nảy mầm');
    expect(start.xpToNext).toBe(150);

    const mid = computeXpTreeStage(400);
    expect(mid.current.step).toBe('03');
    expect(mid.current.nameVi).toBe('Phát triển thân');

    const max = computeXpTreeStage(3000);
    expect(max.current.step).toBe('06');
    expect(max.progressPercent).toBe(100);

    expect(formatSecondsClock(45)).toBe('0:45');
    expect(getGrammarCategoryLabel('a1-be-pronouns')).toBe('TỪ LOẠI');
    expect(getGrammarCategoryLabel('c1-inversion-emphasis')).toBe('ĐẢO NGỮ & NHẤN MẠNH');
  });
});
