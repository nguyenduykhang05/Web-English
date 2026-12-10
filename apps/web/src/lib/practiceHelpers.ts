import type { ApiWordDiffDto } from '@/lib/apiClient';

export type SrsRatingKey = 'again' | 'hard' | 'good' | 'easy';

export function playPronunciation(text: string, audioUrl?: string, rate = 1.0): void {
  if (typeof window === 'undefined') return;

  if (audioUrl) {
    try {
      const audio = new Audio(audioUrl);
      audio.playbackRate = rate;
      void audio.play().catch(() => {
        speakWithTts(text, rate);
      });
      return;
    } catch {
      // Fall through to SpeechSynthesis
    }
  }
  speakWithTts(text, rate);
}

export function speakWithTts(text: string, rate = 1.0, accent: 'en-US' | 'en-GB' = 'en-US'): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = accent;
    utter.rate = Math.min(1.5, Math.max(0.5, rate));
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore audio errors in headless environments
  }
}

export function playAccentAudio(
  text: string,
  accent: 'en-US' | 'en-GB',
  audioUrl?: string,
  rate = 1.0,
): void {
  if (typeof window === 'undefined') return;
  if (audioUrl) {
    try {
      const audio = new Audio(audioUrl);
      audio.playbackRate = rate;
      void audio.play().catch(() => {
        speakWithTts(text, rate, accent);
      });
      return;
    } catch {
      // Fall through to TTS
    }
  }
  speakWithTts(text, rate, accent);
}

export function extractYoutubeIdClient(url: string): string | null {
  const trimmed = url.trim();
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/,
    /^([A-Za-z0-9_-]{11})$/,
  ];
  for (const p of patterns) {
    const m = trimmed.match(p);
    if (m?.[1]) return m[1];
  }
  return null;
}

export function computeClientSrsPreview(
  repetitions: number,
  intervalDays: number,
  easeFactor: number,
  rating: SrsRatingKey,
): { repetitions: number; intervalDays: number; easeFactor: number; labelVi: string } {
  const qualityMap: Record<SrsRatingKey, number> = { again: 1, hard: 3, good: 4, easy: 5 };
  const q = qualityMap[rating];
  let nextRep = repetitions;
  let nextInt = intervalDays;
  let nextEf = easeFactor || 2.5;

  if (rating === 'again') {
    nextRep = 0;
    nextInt = 0;
  } else {
    if (nextRep === 0) {
      nextInt = rating === 'easy' ? 4 : 1;
    } else if (nextRep === 1) {
      nextInt = rating === 'easy' ? 8 : rating === 'hard' ? 3 : 6;
    } else {
      const mult = rating === 'hard' ? 1.2 : rating === 'easy' ? nextEf * 1.3 : nextEf;
      nextInt = Math.max(1, Math.round(nextInt * mult));
    }
    nextRep += 1;
  }

  const qDiff = 5 - q;
  nextEf = Math.min(3.0, Math.max(1.3, Number((nextEf + (0.1 - qDiff * (0.08 + qDiff * 0.02))).toFixed(2))));
  const labelVi = nextInt <= 0 ? 'Hôm nay' : nextInt === 1 ? '1 ngày' : `${nextInt} ngày`;
  return { repetitions: nextRep, intervalDays: nextInt, easeFactor: nextEf, labelVi };
}

function normalizeToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9']/g, '')
    .trim();
}

export function evaluatePracticeTextClient(
  expectedText: string,
  actualText: string,
  durationSec?: number,
): {
  accuracyPct: number;
  completenessPct: number;
  fluencyPct?: number;
  autoScore: number;
  wordDiffs: ApiWordDiffDto[];
} {
  const expected = expectedText
    .split(/\s+/)
    .map((raw) => ({ raw: raw.trim(), norm: normalizeToken(raw) }))
    .filter((t) => t.norm.length > 0);
  const actual = actualText
    .split(/\s+/)
    .map((raw) => ({ raw: raw.trim(), norm: normalizeToken(raw) }))
    .filter((t) => t.norm.length > 0);

  const m = expected.length;
  const n = actual.length;
  if (m === 0) {
    return { accuracyPct: 100, completenessPct: 100, autoScore: 100, wordDiffs: [] };
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      dp[i][j] =
        expected[i - 1].norm === actual[j - 1].norm
          ? dp[i - 1][j - 1] + 1
          : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }

  const matchedExp = new Set<number>();
  const matchedAct = new Set<number>();
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (expected[i - 1].norm === actual[j - 1].norm) {
      matchedExp.add(i - 1);
      matchedAct.add(j - 1);
      i -= 1;
      j -= 1;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i -= 1;
    } else {
      j -= 1;
    }
  }

  const extras = actual.filter((_, idx) => !matchedAct.has(idx));
  let cursor = 0;
  const wordDiffs: ApiWordDiffDto[] = expected.map((exp, idx) => {
    if (matchedExp.has(idx)) {
      return { expected: exp.raw, actual: exp.raw, status: 'exact' };
    }
    const candidate = extras[cursor];
    if (candidate) {
      cursor += 1;
      return { expected: exp.raw, actual: candidate.raw, status: 'wrong' };
    }
    return { expected: exp.raw, status: 'missing' };
  });

  const accuracyPct = Math.round((matchedExp.size / m) * 100);
  const completenessPct = Math.min(100, Math.round((Math.min(n, m) / m) * 100));
  const fluencyPct =
    durationSec && durationSec > 0.3
      ? (n / durationSec) * 60 >= 85 && (n / durationSec) * 60 <= 165
        ? 95
        : 80
      : undefined;
  const autoScore =
    fluencyPct !== undefined
      ? Math.round(accuracyPct * 0.55 + completenessPct * 0.25 + fluencyPct * 0.2)
      : Math.round(accuracyPct * 0.75 + completenessPct * 0.25);

  return { accuracyPct, completenessPct, fluencyPct, autoScore, wordDiffs };
}

export function maskSentenceForDictation(sentence: string, revealedIndices: number[]): string[] {
  return sentence.split(/\s+/).map((token, idx) => {
    if (revealedIndices.includes(idx)) return token;
    const clean = token.replace(/[^a-zA-Z0-9']/g, '');
    if (clean.length <= 1) return token;
    return `${clean[0]}${'_'.repeat(Math.min(6, clean.length - 1))}`;
  });
}

export function splitHighlightedWord(
  word: string,
  highlightPart: string,
): { prefix: string; match: string; suffix: string } {
  const cleanPattern = highlightPart.replace('_', '');
  const idx = word.toLowerCase().indexOf(cleanPattern.toLowerCase());
  if (idx === -1) {
    return { prefix: word, match: '', suffix: '' };
  }
  return {
    prefix: word.slice(0, idx),
    match: word.slice(idx, idx + cleanPattern.length),
    suffix: word.slice(idx + cleanPattern.length),
  };
}

export function buildYouGlishUrl(term: string, accent: 'us' | 'uk' = 'us'): string {
  const cleaned = term.trim().replace(/\s+/g, ' ');
  return `https://youglish.com/pronounce/${encodeURIComponent(cleaned)}/english/${accent}`;
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function maskTermInExample(exampleEn: string, term: string): string {
  const cleanTerm = term.trim();
  if (!exampleEn || !cleanTerm) return exampleEn;

  const exactRegex = new RegExp(`\\b${escapeRegExp(cleanTerm)}\\b`, 'gi');
  if (exactRegex.test(exampleEn)) {
    return exampleEn.replace(exactRegex, '________');
  }

  const words = cleanTerm.split(/\s+/).filter((w) => w.length >= 4);
  if (words.length > 0) {
    const stem = words[0].slice(0, Math.max(4, words[0].length - 2));
    const stemRegex = new RegExp(`\\b${escapeRegExp(stem)}[a-zA-Z]*\\b`, 'gi');
    if (stemRegex.test(exampleEn)) {
      return exampleEn.replace(stemRegex, '________');
    }
  }

  return exampleEn;
}

export function isRecallExactMatch(expected: string, typed: string): boolean {
  const normalize = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/\s+/g, ' ');
  const a = normalize(expected);
  const b = normalize(typed);
  return a.length > 0 && a === b;
}

export interface ParsedBulkVocabCard {
  term: string;
  meaningVi: string;
  exampleEn?: string;
  ipa?: string;
}

export function parseBulkVocabLines(rawText: string): {
  cards: ParsedBulkVocabCard[];
  skippedLines: number;
} {
  const lines = rawText.split(/\r?\n/);
  const cards: ParsedBulkVocabCard[] = [];
  const seen = new Set<string>();
  let skippedLines = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    let parts: string[];
    if (line.includes('|')) {
      parts = line.split('|').map((p) => p.trim());
    } else if (line.includes('\t')) {
      parts = line.split('\t').map((p) => p.trim());
    } else if (line.includes(' - ')) {
      parts = line.split(/\s+-\s+/).map((p) => p.trim());
    } else {
      skippedLines += 1;
      continue;
    }

    const [col0 = '', col1 = '', col2 = '', col3 = ''] = parts;
    if (
      /^(term|word|từ|tu|từ vựng)$/i.test(col0) &&
      /^(meaning|meaningvi|nghĩa|nghia)$/i.test(col1)
    ) {
      continue;
    }

    if (!col0 || !col1 || col0.length > 160 || col1.length > 400) {
      skippedLines += 1;
      continue;
    }

    const key = col0.toLowerCase();
    if (seen.has(key)) {
      skippedLines += 1;
      continue;
    }
    seen.add(key);

    let exampleEn: string | undefined;
    let ipa: string | undefined;
    if (col2) {
      if (!col3 && /^\/.+\/$/.test(col2)) {
        ipa = col2.slice(0, 120);
      } else {
        exampleEn = col2.slice(0, 500);
      }
    }
    if (col3) {
      ipa = col3.slice(0, 120);
    }

    cards.push({
      term: col0,
      meaningVi: col1,
      ...(exampleEn ? { exampleEn } : {}),
      ...(ipa ? { ipa } : {}),
    });
  }

  return { cards, skippedLines };
}
