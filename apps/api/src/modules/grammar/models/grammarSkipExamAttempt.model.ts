import mongoose, { Schema, type Document } from 'mongoose';
import type {
  CefrLevel,
  GrammarQuestionType,
  GrammarSkipExamStatus,
  GrammarSkipTargetLevel,
  GrammarStarTier,
} from '@webenglish/shared';

export interface ISkipExamQuestionSnapshot {
  id: string;
  nodeSlug: string;
  nodeTitleVi: string;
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

export interface ISkipExamNodeBreakdown {
  nodeSlug: string;
  nodeTitleVi: string;
  correct: number;
  total: number;
  accuracyPercent: number;
}

export interface ISkipExamAnswerDetail {
  questionId: string;
  nodeSlug: string;
  nodeTitleVi: string;
  prompt: string;
  isCorrect: boolean;
  userAnswer: string;
  correctAnswer: string;
  explanationVi: string;
}

export interface ISkipExamResult {
  scorePercent: number;
  correctCount: number;
  totalCount: number;
  passed: boolean;
  passThreshold: number;
  unlockedLevels: CefrLevel[];
  byNode: ISkipExamNodeBreakdown[];
  details: ISkipExamAnswerDetail[];
}

export interface IGrammarSkipExamAttempt extends Document {
  studentId: mongoose.Types.ObjectId;
  targetLevel: GrammarSkipTargetLevel;
  testedLevel: CefrLevel;
  status: GrammarSkipExamStatus;
  expiresAt: Date;
  submittedAt?: Date;
  questions: ISkipExamQuestionSnapshot[];
  result?: ISkipExamResult;
}

const skipExamQuestionSchema = new Schema<ISkipExamQuestionSnapshot>(
  {
    id: { type: String, required: true },
    nodeSlug: { type: String, required: true },
    nodeTitleVi: { type: String, required: true },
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

const grammarSkipExamAttemptSchema = new Schema<IGrammarSkipExamAttempt>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    targetLevel: { type: String, enum: ['A2', 'B1', 'B2', 'C1', 'C2'], required: true },
    testedLevel: { type: String, enum: ['A1', 'A2', 'B1', 'B2', 'C1'], required: true },
    status: { type: String, enum: ['active', 'submitted', 'expired'], default: 'active', index: true },
    expiresAt: { type: Date, required: true },
    submittedAt: { type: Date },
    questions: { type: [skipExamQuestionSchema], required: true, default: [] },
    result: { type: Schema.Types.Mixed },
  },
  { timestamps: true },
);

grammarSkipExamAttemptSchema.index(
  { studentId: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } },
);

export const GrammarSkipExamAttempt = mongoose.model<IGrammarSkipExamAttempt>(
  'GrammarSkipExamAttempt',
  grammarSkipExamAttemptSchema,
);
