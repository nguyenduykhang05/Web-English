import { describe, expect, it } from 'vitest';
import {
  buildYouGlishUrl,
  isRecallExactMatch,
  maskTermInExample,
  parseBulkVocabLines,
} from './practiceHelpers';
import { resolveEffectiveTheme, useUIStore } from '@/stores/useUIStore';

describe('Phase A practice helpers and UI preferences', () => {
  it('builds safe YouGlish pronunciation links', () => {
    expect(buildYouGlishUrl('mitigate congestion')).toBe(
      'https://youglish.com/pronounce/mitigate%20congestion/english/us',
    );
    expect(buildYouGlishUrl('schedule', 'uk')).toBe(
      'https://youglish.com/pronounce/schedule/english/uk',
    );
  });

  it('masks target vocabulary terms in example sentences for cloze active recall', () => {
    expect(maskTermInExample('Metro lines mitigate urban congestion.', 'mitigate')).toBe(
      'Metro lines ________ urban congestion.',
    );
    expect(maskTermInExample('She mitigated the risk early.', 'mitigate')).toBe(
      'She ________ the risk early.',
    );
    expect(maskTermInExample('Unrelated sentence here.', 'curriculum')).toBe(
      'Unrelated sentence here.',
    );
  });

  it('validates active recall typed matches flexibly for whitespace and apostrophes', () => {
    expect(isRecallExactMatch("it's   essential", 'IT’S essential ')).toBe(true);
    expect(isRecallExactMatch('sustainable', 'sustain')).toBe(false);
    expect(isRecallExactMatch('mitigate', '')).toBe(false);
  });

  it('parses bulk vocabulary imports across pipe, tab, and dash formats with header skipping and deduplication', () => {
    const raw = [
      'Term | Meaning',
      'mitigate | giảm thiểu | Metro lines mitigate congestion. | /ˈmɪt.ɪ.ɡeɪt/',
      'MITIGATE | trùng lặp | duplicate',
      'sustainable\tbền vững\t/səˈsteɪ.nə.bəl/',
      'resilient - kiên cường - Communities stay resilient.',
      'malformed-single-column-line',
    ].join('\n');

    const result = parseBulkVocabLines(raw);
    expect(result.cards).toEqual([
      {
        term: 'mitigate',
        meaningVi: 'giảm thiểu',
        exampleEn: 'Metro lines mitigate congestion.',
        ipa: '/ˈmɪt.ɪ.ɡeɪt/',
      },
      {
        term: 'sustainable',
        meaningVi: 'bền vững',
        ipa: '/səˈsteɪ.nə.bəl/',
      },
      {
        term: 'resilient',
        meaningVi: 'kiên cường',
        exampleEn: 'Communities stay resilient.',
      },
    ]);
    expect(result.skippedLines).toBe(2);
  });

  it('updates font scale, zen mode, and theme preferences in useUIStore', () => {
    const store = useUIStore.getState();
    store.setFontScale('lg');
    expect(useUIStore.getState().fontScale).toBe('lg');

    store.setZenMode(true);
    expect(useUIStore.getState().zenMode).toBe(true);
    store.toggleZenMode();
    expect(useUIStore.getState().zenMode).toBe(false);

    store.setTheme('system');
    expect(useUIStore.getState().theme).toBe('system');
    expect(['light', 'dark']).toContain(resolveEffectiveTheme('system'));
  });
});
