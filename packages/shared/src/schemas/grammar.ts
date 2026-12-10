import { z } from 'zod';
import { CefrEnum } from '../enums.js';

export const GrammarQuestionTypeEnum = z.enum([
  'mcq',
  'fill_blank',
  'error_correction',
  'word_order',
]);

export const GrammarStarTierEnum = z.union([z.literal(1), z.literal(2), z.literal(3)]);

export const GrammarLevelUnlockSourceEnum = z.enum(['default', 'progression', 'skip_exam']);

export const GrammarSkipExamStatusEnum = z.enum(['active', 'submitted', 'expired']);

export const GrammarSkipTargetLevelEnum = z.enum(['A2', 'B1', 'B2', 'C1', 'C2']);

export const GrammarNodeStatusEnum = z.enum(['locked', 'available', 'completed', 'mastered']);

export const GrammarAnswerItemSchema = z.object({
  questionId: z.string().trim().min(1).max(120),
  selectedIndex: z.number().int().min(0).max(5).optional(),
  textAnswer: z.string().trim().max(500).optional(),
});

export const SubmitGrammarPracticeSchema = z.object({
  starLevel: GrammarStarTierEnum,
  answers: z.array(GrammarAnswerItemSchema).min(1).max(20),
});

export const CheckGrammarAnswerSchema = z.object({
  starLevel: GrammarStarTierEnum,
  questionId: z.string().trim().min(1).max(120),
  selectedIndex: z.number().int().min(0).max(5).optional(),
  textAnswer: z.string().trim().max(500).optional(),
});

export const AbandonGrammarPracticeSchema = z.object({
  starLevel: GrammarStarTierEnum,
  answeredCount: z.number().int().min(0).max(50),
  correctCount: z.number().int().min(0).max(50),
  totalCount: z.number().int().min(1).max(50),
  reason: z.enum(['exit', 'strict_mistake']).default('exit'),
});

export const StartSkipExamSchema = z.object({
  targetLevel: GrammarSkipTargetLevelEnum,
});

export const SubmitSkipExamSchema = z.object({
  answers: z.array(GrammarAnswerItemSchema).min(1).max(30),
});

export const GrammarSlugParamSchema = z.object({
  slug: z.string().trim().min(2).max(120),
});

export type GrammarQuestionType = z.infer<typeof GrammarQuestionTypeEnum>;
export type GrammarStarTier = z.infer<typeof GrammarStarTierEnum>;
export type GrammarLevelUnlockSource = z.infer<typeof GrammarLevelUnlockSourceEnum>;
export type GrammarSkipExamStatus = z.infer<typeof GrammarSkipExamStatusEnum>;
export type GrammarSkipTargetLevel = z.infer<typeof GrammarSkipTargetLevelEnum>;
export type GrammarNodeStatus = z.infer<typeof GrammarNodeStatusEnum>;
export type GrammarAnswerItem = z.infer<typeof GrammarAnswerItemSchema>;
export type SubmitGrammarPracticeInput = z.infer<typeof SubmitGrammarPracticeSchema>;
export type CheckGrammarAnswerInput = z.infer<typeof CheckGrammarAnswerSchema>;
export type AbandonGrammarPracticeInput = z.infer<typeof AbandonGrammarPracticeSchema>;
export type StartSkipExamInput = z.infer<typeof StartSkipExamSchema>;
export type SubmitSkipExamInput = z.infer<typeof SubmitSkipExamSchema>;

export const GRAMMAR_CEFR_LEVELS = CefrEnum.options;
