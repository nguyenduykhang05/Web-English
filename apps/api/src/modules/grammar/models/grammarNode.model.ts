import mongoose, { Schema, type Document } from 'mongoose';
import type { CefrLevel, GrammarQuestionType, GrammarStarTier } from '@webenglish/shared';

export interface IGrammarExample {
  en: string;
  vi: string;
  note?: string;
}

export interface IGrammarCommonMistake {
  wrong: string;
  right: string;
  whyVi: string;
}

export interface IGrammarTheory {
  formula: string;
  rulesVi: string[];
  examples: IGrammarExample[];
  commonMistakes: IGrammarCommonMistake[];
  tipVi: string;
}

export interface IGrammarExercise {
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

export interface IGrammarNode extends Document {
  slug: string;
  cefrLevel: CefrLevel;
  order: number;
  titleVi: string;
  titleEn: string;
  shortTag: string;
  summaryVi: string;
  prerequisiteSlugs: string[];
  theory: IGrammarTheory;
  exercises: IGrammarExercise[];
  isActive: boolean;
}

const grammarExampleSchema = new Schema<IGrammarExample>(
  {
    en: { type: String, required: true },
    vi: { type: String, required: true },
    note: { type: String },
  },
  { _id: false },
);

const grammarMistakeSchema = new Schema<IGrammarCommonMistake>(
  {
    wrong: { type: String, required: true },
    right: { type: String, required: true },
    whyVi: { type: String, required: true },
  },
  { _id: false },
);

const grammarTheorySchema = new Schema<IGrammarTheory>(
  {
    formula: { type: String, required: true },
    rulesVi: { type: [String], required: true, default: [] },
    examples: { type: [grammarExampleSchema], required: true, default: [] },
    commonMistakes: { type: [grammarMistakeSchema], required: true, default: [] },
    tipVi: { type: String, required: true },
  },
  { _id: false },
);

const grammarExerciseSchema = new Schema<IGrammarExercise>(
  {
    id: { type: String, required: true },
    starLevel: { type: Number, enum: [1, 2, 3], required: true },
    type: {
      type: String,
      enum: ['mcq', 'fill_blank', 'error_correction', 'word_order'],
      required: true,
    },
    prompt: { type: String, required: true },
    sentence: { type: String },
    options: { type: [String], default: undefined },
    correctIndex: { type: Number },
    acceptedAnswers: { type: [String], default: undefined },
    tokens: { type: [String], default: undefined },
    correctSentence: { type: String },
    acceptedSentences: { type: [String], default: undefined },
    explanationVi: { type: String, required: true },
  },
  { _id: false },
);

const grammarNodeSchema = new Schema<IGrammarNode>(
  {
    slug: { type: String, required: true, unique: true, index: true },
    cefrLevel: {
      type: String,
      enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
      required: true,
      index: true,
    },
    order: { type: Number, required: true, min: 1, max: 6 },
    titleVi: { type: String, required: true },
    titleEn: { type: String, required: true },
    shortTag: { type: String, required: true },
    summaryVi: { type: String, required: true },
    prerequisiteSlugs: { type: [String], default: [] },
    theory: { type: grammarTheorySchema, required: true },
    exercises: { type: [grammarExerciseSchema], required: true, default: [] },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

grammarNodeSchema.index({ cefrLevel: 1, order: 1 }, { unique: true });

export const GrammarNode = mongoose.model<IGrammarNode>('GrammarNode', grammarNodeSchema);
