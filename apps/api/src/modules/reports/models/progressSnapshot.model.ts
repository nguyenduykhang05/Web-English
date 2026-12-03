import mongoose, { Schema, type Document } from 'mongoose';
import type { CefrLevel, SkillScores } from '@webenglish/shared';

export interface IProgressSnapshot extends Document {
  studentId: mongoose.Types.ObjectId;
  sessionId?: mongoose.Types.ObjectId;
  source: 'report' | 'assessment' | 'manual';
  cefrLevel: CefrLevel;
  overallScore: number;
  skillScores: SkillScores;
  capturedAt: Date;
  observedAt?: Date;
  evidenceKey?: string;
  evidenceType?: 'placement' | 'diagnostic' | 'session_report' | 'homework' | 'course_exam' | 'manual';
  rawRatings?: Partial<SkillScores>;
  baselineScores?: SkillScores;
  baselineCefr?: CefrLevel;
  assessedCefr?: CefrLevel;
  cefrAuthority?: 'teacher' | 'diagnostic';
  masteryEligible?: boolean;
  alpha?: number;
  updateMode?: 'ema' | 'replace';
  questionCount?: number;
  baselineEstimated?: boolean;
}

const progressSnapshotSchema = new Schema<IProgressSnapshot>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'Session' },
    source: { type: String, enum: ['report', 'assessment', 'manual'], default: 'report' },
    cefrLevel: { type: String, enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'], required: true },
    overallScore: { type: Number, required: true, min: 0, max: 100 },
    skillScores: {
      listening: { type: Number, required: true },
      speaking: { type: Number, required: true },
      reading: { type: Number, required: true },
      writing: { type: Number, required: true },
      vocabulary: { type: Number, required: true },
      grammar: { type: Number, required: true },
      pronunciation: { type: Number, required: true },
    },
    capturedAt: { type: Date, required: true, index: true },
    observedAt: Date,
    evidenceKey: String,
    evidenceType: { type: String, enum: ['placement', 'diagnostic', 'session_report', 'homework', 'course_exam', 'manual'] },
    rawRatings: Schema.Types.Mixed,
    baselineScores: Schema.Types.Mixed,
    baselineCefr: String,
    assessedCefr: String,
    cefrAuthority: { type: String, enum: ['teacher', 'diagnostic'] },
    masteryEligible: { type: Boolean, default: true },
    alpha: Number,
    updateMode: { type: String, enum: ['ema', 'replace'] },
    questionCount: Number,
    baselineEstimated: Boolean,
  },
  { timestamps: true },
);

progressSnapshotSchema.index({ studentId: 1, capturedAt: -1 });
progressSnapshotSchema.index({ studentId: 1, evidenceKey: 1 }, { unique: true,
  partialFilterExpression: { evidenceKey: { $type: 'string' } } });

export const ProgressSnapshot = mongoose.model<IProgressSnapshot>(
  'ProgressSnapshot',
  progressSnapshotSchema,
);
