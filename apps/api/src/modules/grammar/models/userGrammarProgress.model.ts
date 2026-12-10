import mongoose, { Schema, type Document } from 'mongoose';
import type { CefrLevel } from '@webenglish/shared';

export interface IUserGrammarProgress extends Document {
  studentId: mongoose.Types.ObjectId;
  nodeSlug: string;
  cefrLevel: CefrLevel;
  starsEarned: 0 | 1 | 2 | 3;
  bestScoreTier1: number;
  bestScoreTier2: number;
  bestScoreTier3: number;
  attemptsCount: number;
  lastPracticedAt?: Date;
  masteredAt?: Date;
}

const userGrammarProgressSchema = new Schema<IUserGrammarProgress>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    nodeSlug: { type: String, required: true, index: true },
    cefrLevel: {
      type: String,
      enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
      required: true,
      index: true,
    },
    starsEarned: { type: Number, enum: [0, 1, 2, 3], default: 0 },
    bestScoreTier1: { type: Number, min: 0, max: 100, default: 0 },
    bestScoreTier2: { type: Number, min: 0, max: 100, default: 0 },
    bestScoreTier3: { type: Number, min: 0, max: 100, default: 0 },
    attemptsCount: { type: Number, min: 0, default: 0 },
    lastPracticedAt: { type: Date },
    masteredAt: { type: Date },
  },
  { timestamps: true },
);

userGrammarProgressSchema.index({ studentId: 1, nodeSlug: 1 }, { unique: true });

export const UserGrammarProgress = mongoose.model<IUserGrammarProgress>(
  'UserGrammarProgress',
  userGrammarProgressSchema,
);
