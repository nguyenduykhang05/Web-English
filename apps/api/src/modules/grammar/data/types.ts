import type { CefrLevel, GrammarQuestionType, GrammarStarTier } from '@webenglish/shared';

export const CEFR_LEVELS: readonly CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export interface CefrBandMeta {
  level: CefrLevel;
  titleVi: string;
  subtitleVi: string;
  badgeText: string;
}

export const CEFR_META: Record<CefrLevel, CefrBandMeta> = {
  A1: {
    level: 'A1',
    titleVi: 'Nhập môn (Beginner)',
    subtitleVi: 'Làm quen câu đơn, đại từ, thì hiện tại và mẫu câu giao tiếp cơ bản nhất.',
    badgeText: 'Khởi động nền tảng',
  },
  A2: {
    level: 'A2',
    titleVi: 'Sơ cấp (Elementary)',
    subtitleVi: 'Diễn đạt quá khứ, dự định tương lai, so sánh và động từ khuyết thiếu thông dụng.',
    badgeText: 'Giao tiếp hàng ngày',
  },
  B1: {
    level: 'B1',
    titleVi: 'Trung cấp (Intermediate)',
    subtitleVi: 'Kết nối ý mạch lạc với câu điều kiện, bị động, mệnh đề quan hệ và lời nói gián tiếp.',
    badgeText: 'Tự tin hội thoại',
  },
  B2: {
    level: 'B2',
    titleVi: 'Trung cao cấp (Upper-Intermediate)',
    subtitleVi: 'Sắc thái suy luận, câu điều kiện hỗn hợp, bị động nâng cao và diễn đạt giả định.',
    badgeText: 'Làm chủ ngữ cảnh',
  },
  C1: {
    level: 'C1',
    titleVi: 'Cao cấp (Advanced)',
    subtitleVi: 'Đảo ngữ nhấn mạnh, câu chẻ, mệnh đề phân từ và cấu trúc giả định học thuật.',
    badgeText: 'Diễn đạt tinh tế',
  },
  C2: {
    level: 'C2',
    titleVi: 'Thành thạo (Mastery)',
    subtitleVi: 'Danh hóa, sắc thái rào đón học thuật, văn phong trang trọng và tinh chỉnh thì/thể.',
    badgeText: 'Chuẩn bản ngữ & học thuật',
  },
};

export interface GrammarExerciseSeed {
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
}

export interface GrammarTheorySeed {
  formula: string;
  rulesVi: string[];
  examples: { en: string; vi: string; note?: string }[];
  commonMistakes: { wrong: string; right: string; whyVi: string }[];
  tipVi: string;
}

export interface GrammarNodeSeed {
  slug: string;
  cefrLevel: CefrLevel;
  order: number;
  titleVi: string;
  titleEn: string;
  shortTag: string;
  summaryVi: string;
  prerequisiteSlugs: string[];
  theory: GrammarTheorySeed;
  exercises: GrammarExerciseSeed[];
}
