import mongoose, { Schema, type Document } from 'mongoose';
import type { CefrLevel, GrammarLevelUnlockSource } from '@webenglish/shared';

export interface IUnlockedLevelEntry {
  level: CefrLevel;
  source: GrammarLevelUnlockSource;
  unlockedAt: Date;
  examId?: mongoose.Types.ObjectId;
}

export interface IUserGrammarRoadmapState extends Document {
  studentId: mongoose.Types.ObjectId;
  unlockedLevels: IUnlockedLevelEntry[];
  bypassedLevels: CefrLevel[];
  totalXp: number;
  currentStreakDays: number;
  lastActivityDate?: string;
}

const unlockedLevelSchema = new Schema<IUnlockedLevelEntry>(
  {
    level: { type: String, enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'], required: true },
    source: { type: String, enum: ['default', 'progression', 'skip_exam'], required: true },
    unlockedAt: { type: Date, required: true, default: Date.now },
    examId: { type: Schema.Types.ObjectId, ref: 'GrammarSkipExamAttempt' },
  },
  { _id: false },
);

const userGrammarRoadmapStateSchema = new Schema<IUserGrammarRoadmapState>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    unlockedLevels: {
      type: [unlockedLevelSchema],
      default: () => [{ level: 'A1', source: 'default', unlockedAt: new Date() }],
    },
    bypassedLevels: {
      type: [String],
      enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
      default: [],
    },
    totalXp: { type: Number, default: 0, min: 0 },
    currentStreakDays: { type: Number, default: 0, min: 0 },
    lastActivityDate: { type: String },
  },
  { timestamps: true },
);

export const UserGrammarRoadmapState = mongoose.model<IUserGrammarRoadmapState>(
  'UserGrammarRoadmapState',
  userGrammarRoadmapStateSchema,
);
