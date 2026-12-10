import type { CefrLevel, GrammarAnswerItem, GrammarQuestionType } from '@webenglish/shared';
import type { GrammarSanitizedQuestionDto } from './grammarApi';

export const CEFR_ORDER: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export const CEFR_BAND_THEMES: Record<
  CefrLevel,
  { accent: string; softBg: string; border: string; labelVi: string }
> = {
  A1: {
    accent: '#2563eb',
    softBg: '#eff6ff',
    border: '#bfdbfe',
    labelVi: 'A1 · Nhập môn',
  },
  A2: {
    accent: '#0d9488',
    softBg: '#f0fdfa',
    border: '#99f6e4',
    labelVi: 'A2 · Sơ cấp',
  },
  B1: {
    accent: '#4f46e5',
    softBg: '#eef2ff',
    border: '#c7d2fe',
    labelVi: 'B1 · Trung cấp',
  },
  B2: {
    accent: '#7c3aed',
    softBg: '#f5f3ff',
    border: '#ddd6fe',
    labelVi: 'B2 · Trung cao cấp',
  },
  C1: {
    accent: '#d97706',
    softBg: '#fffbeb',
    border: '#fde68a',
    labelVi: 'C1 · Cao cấp',
  },
  C2: {
    accent: '#be123c',
    softBg: '#fff1f2',
    border: '#fecdd3',
    labelVi: 'C2 · Thành thạo',
  },
};

export const QUESTION_TYPE_LABELS: Record<GrammarQuestionType, string> = {
  mcq: 'Trắc nghiệm',
  fill_blank: 'Điền từ / Chia động từ',
  error_correction: 'Tìm & sửa lỗi sai',
  word_order: 'Sắp xếp thành câu',
};

export interface XpTreeStage {
  step: string;
  nameVi: string;
  minXp: number;
  hintVi: string;
}

export const XP_TREE_STAGES: XpTreeStage[] = [
  { step: '01', nameVi: 'Hạt giống', minXp: 0, hintVi: 'Khởi đầu lộ trình CEFR' },
  { step: '02', nameVi: 'Nảy mầm', minXp: 150, hintVi: 'Hình thành thói quen mỗi ngày' },
  { step: '03', nameVi: 'Phát triển thân', minXp: 400, hintVi: 'Nắm vững cấu trúc nền tảng' },
  { step: '04', nameVi: 'Phân cành', minXp: 800, hintVi: 'Kết nối đa dạng mẫu câu' },
  { step: '05', nameVi: 'Ra lá', minXp: 1400, hintVi: 'Phản xạ ngữ pháp tự nhiên' },
  { step: '06', nameVi: 'Kết trái', minXp: 2200, hintVi: 'Làm chủ ngữ pháp học thuật' },
];

export function computeXpTreeStage(totalXp: number) {
  const xp = Math.max(0, Math.floor(totalXp));
  let currentIndex = 0;
  for (let i = 0; i < XP_TREE_STAGES.length; i += 1) {
    if (xp >= XP_TREE_STAGES[i].minXp) currentIndex = i;
  }
  const current = XP_TREE_STAGES[currentIndex];
  const next = XP_TREE_STAGES[currentIndex + 1] ?? null;
  const span = next ? Math.max(1, next.minXp - current.minXp) : 1;
  const progressPercent = next
    ? Math.min(100, Math.max(0, Math.round(((xp - current.minXp) * 100) / span)))
    : 100;
  const xpToNext = next ? Math.max(0, next.minXp - xp) : 0;

  return {
    currentIndex,
    current,
    next,
    xp,
    progressPercent,
    xpToNext,
  };
}

const GRAMMAR_CATEGORY_MAP: Record<string, string> = {
  'a1-be-pronouns': 'TỪ LOẠI',
  'a1-present-simple': 'THÌ',
  'a1-articles-nouns': 'MẠO TỪ & DANH TỪ',
  'a1-present-continuous': 'THÌ',
  'a1-there-prepositions': 'GIỚI TỪ & CẤU TRÚC',
  'a1-can-imperatives': 'ĐỘNG TỪ KHUYẾT THIẾU',
  'a2-past-simple': 'THÌ',
  'a2-past-continuous': 'THÌ',
  'a2-future-will-going-to': 'THÌ TƯƠNG LAI',
  'a2-comparatives-superlatives': 'SO SÁNH',
  'a2-present-perfect-intro': 'THÌ',
  'a2-modals-obligation': 'ĐỘNG TỪ KHUYẾT THIẾU',
  'b1-present-perfect-vs-past': 'PHÂN BIỆT THÌ',
  'b1-conditionals-0-1-2': 'CÂU ĐIỀU KIỆN',
  'b1-passive-voice-core': 'CÂU BỊ ĐỘNG',
  'b1-relative-clauses': 'MỆNH ĐỀ QUAN HỆ',
  'b1-gerunds-infinitives': 'DẠNG THỨC ĐỘNG TỪ',
  'b1-reported-speech': 'CÂU TƯỜNG THUẬT',
  'b2-past-perfect-narrative': 'THÌ KỂ CHUYỆN',
  'b2-third-mixed-conditionals': 'CÂU ĐIỀU KIỆN',
  'b2-modals-deduction': 'SUY LUẬN',
  'b2-non-defining-relative': 'MỆNH ĐỀ QUAN HỆ',
  'b2-passive-advanced': 'CÂU BỊ ĐỘNG',
  'b2-wishes-regrets': 'CÂU ƯỚC & GIẢ ĐỊNH',
  'c1-inversion-emphasis': 'ĐẢO NGỮ & NHẤN MẠNH',
  'c1-cleft-fronting': 'CÂU CHẺ & NHẤN MẠNH',
  'c1-participle-clauses': 'MỆNH ĐỀ PHÂN TỪ',
  'c1-subjunctive-unreal-past': 'THỨC GIẢ ĐỊNH',
  'c1-ellipsis-substitution': 'TỈNH LƯỢC & THAY THẾ',
  'c1-advanced-conditionals': 'CÂU ĐIỀU KIỆN',
  'c2-complex-hedging-modality': 'HỌC THUẬT & RÀO ĐÓN',
  'c2-nominalization-cohesion': 'DANH HÓA & MẠCH LẠC',
  'c2-concession-contrast': 'NHƯỢNG BỘ & TƯƠNG PHẢN',
  'c2-extraposition-clefts': 'CHỦ NGỮ GIẢ',
  'c2-register-style-syntax': 'VĂN PHONG & SONG SONG',
  'c2-subtle-tense-aspect': 'TINH CHỈNH THÌ & THỂ',
};

export function getGrammarCategoryLabel(slug: string): string {
  return GRAMMAR_CATEGORY_MAP[slug] ?? 'NGỮ PHÁP';
}

export function formatCountdownMmSs(expiresAtIso: string, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000));
  const minutes = Math.floor(diffSec / 60);
  const seconds = diffSec % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatSecondsClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function cefrLevelRank(level: CefrLevel | null | undefined): number {
  if (!level) return -1;
  return CEFR_ORDER.indexOf(level);
}

export function isQuestionAnswered(
  question: GrammarSanitizedQuestionDto,
  answer: GrammarAnswerItem | undefined,
): boolean {
  if (!answer) return false;
  if (question.type === 'mcq' || question.type === 'error_correction') {
    return typeof answer.selectedIndex === 'number' && Number.isInteger(answer.selectedIndex);
  }
  return Boolean(answer.textAnswer && answer.textAnswer.trim().length > 0);
}

export function toggleWordOrderToken(
  selectedIndices: number[],
  tokenIndex: number,
  tokens: string[],
): { nextIndices: number[]; sentence: string } {
  const existingPos = selectedIndices.indexOf(tokenIndex);
  const nextIndices =
    existingPos >= 0
      ? selectedIndices.filter((idx) => idx !== tokenIndex)
      : [...selectedIndices, tokenIndex];
  const sentence = nextIndices.map((idx) => tokens[idx] ?? '').filter(Boolean).join(' ');
  return { nextIndices, sentence };
}

export function starTierStatusText(starsEarned: 0 | 1 | 2 | 3): string {
  if (starsEarned >= 3) return 'Thành thạo 3★';
  if (starsEarned === 2) return 'Đã đạt 2★';
  if (starsEarned === 1) return 'Đã đạt 1★';
  return 'Chưa có sao';
}
