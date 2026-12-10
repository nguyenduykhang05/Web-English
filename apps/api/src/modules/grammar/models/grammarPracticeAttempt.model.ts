import mongoose, { Schema, type Document } from 'mongoose';
import type { CefrLevel, GrammarStarTier } from '@webenglish/shared';

export interface IGrammarPracticeAttemptDetail {
  questionId: string;
  prompt: string;
  sentence?: string;
  isCorrect: boolean;
  userAnswer: string;
  correctAnswer: string;
  explanationVi: string;
}

export interface IGrammarPracticeAttempt extends Document {
  studentId: mongoose.Types.ObjectId;
  nodeSlug: string;
  nodeTitleVi: string;
  cefrLevel: CefrLevel;
  starLevel: GrammarStarTier;
  status: 'completed' | 'abandoned';
  abandonReason?: 'exit' | 'strict_mistake';
  scorePercent: number;
  correctCount: number;
  totalCount: number;
  passed: boolean;
  xpEarned: number;
  details: IGrammarPracticeAttemptDetail[];
  createdAt: Date;
  updatedAt: Date;
}

const attemptDetailSchema = new Schema<IGrammarPracticeAttemptDetail>(
  {
    questionId: { type: String, required: true },
    prompt: { type: String, required: true },
    sentence: { type: String },
    isCorrect: { type: Boolean, required: true },
    userAnswer: { type: String, default: '' },
    correctAnswer: { type: String, default: '' },
    explanationVi: { type: String, default: '' },
  },
  { _id: false },
);

const grammarPracticeAttemptSchema = new Schema<IGrammarPracticeAttempt>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    nodeSlug: { type: String, required: true, index: true },
    nodeTitleVi: { type: String, required: true },
    cefrLevel: {
      type: String,
      enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
      required: true,
    },
    starLevel: { type: Number, enum: [1, 2, 3], required: true },
    status: { type: String, enum: ['completed', 'abandoned'], required: true },
    abandonReason: { type: String, enum: ['exit', 'strict_mistake'] },
    scorePercent: { type: Number, min: 0, max: 100, required: true },
    correctCount: { type: Number, min: 0, required: true },
    totalCount: { type: Number, min: 1, required: true },
    passed: { type: Boolean, required: true },
    xpEarned: { type: Number, min: 0, default: 0 },
    details: { type: [attemptDetailSchema], default: [] },
  },
  { timestamps: true },
);

grammarPracticeAttemptSchema.index({ studentId: 1, createdAt: -1 });

export const GrammarPracticeAttempt = mongoose.model<IGrammarPracticeAttempt>(
  'GrammarPracticeAttempt',
  grammarPracticeAttemptSchema,
);
