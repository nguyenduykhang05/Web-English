import mongoose, { Schema, type Document } from 'mongoose';
import type { CefrLevel, SkillScores } from '@webenglish/shared';
import type { IPlacementSection } from './placementTest.model.js';

export type PlacementSubmissionStatus = 'submitted' | 'assigned' | 'graded';

export interface IPlacementSubmission extends Document {
  testId: mongoose.Types.ObjectId;
  testTitle: string;
  studentId: mongoose.Types.ObjectId;
  studentName: string;
  studentEmail: string;
  studentPhone?: string;
  targetGoal: string;
  paperLink?: string;
  googleFormLink?: string;
  answers?: Record<string, string>;
  antiCheatFlags?: {
    blurCount?: number;
    attemptedScreenCaptureCount?: number;
    timeSpentSeconds?: number;
  };
  submissionNote?: string;
  googleFormResponseEmail?: string;
  status: PlacementSubmissionStatus;
  submittedAt: Date;
  assignedTeacherId?: mongoose.Types.ObjectId;
  assignedTeacherName?: string;
  assignedBy?: mongoose.Types.ObjectId;
  assignedAt?: Date;
  gradedBy?: mongoose.Types.ObjectId;
  gradedTeacherName?: string;
  gradedAt?: Date;
  overallScore?: number;
  cefrLevel?: CefrLevel;
  skillScores?: SkillScores;
  assessedSkillScores?: Partial<SkillScores>;
  questionSnapshot?: IPlacementSection[];
  teacherFeedback?: string;
  strengths?: string[];
  weaknesses?: string[];
  recommendedCoursePackage?: string;
  recommendedSessionsCount?: number;
  createdAt: Date;
  updatedAt: Date;
}

const placementSubmissionSchema = new Schema<IPlacementSubmission>(
  {
    testId: { type: Schema.Types.ObjectId, ref: 'PlacementTest', required: true, index: true },
    testTitle: { type: String, required: true, trim: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    studentName: { type: String, required: true, trim: true },
    studentEmail: { type: String, required: true, trim: true },
    studentPhone: { type: String, trim: true },
    targetGoal: { type: String, default: 'other', trim: true },
    paperLink: { type: String, default: '', trim: true },
    googleFormLink: { type: String, default: '', trim: true },
    answers: { type: Schema.Types.Mixed, default: {} },
    antiCheatFlags: {
      type: {
        blurCount: { type: Number, default: 0 },
        attemptedScreenCaptureCount: { type: Number, default: 0 },
        timeSpentSeconds: { type: Number, default: 0 },
      },
      default: {},
    },
    submissionNote: { type: String, default: '', trim: true },
    googleFormResponseEmail: { type: String, trim: true },
    status: {
      type: String,
      enum: ['submitted', 'assigned', 'graded'],
      default: 'submitted',
      index: true,
    },
    submittedAt: { type: Date, default: Date.now },
    assignedTeacherId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    assignedTeacherName: { type: String, trim: true },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    assignedAt: { type: Date },
    gradedBy: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    gradedTeacherName: { type: String, trim: true },
    gradedAt: { type: Date },
    overallScore: { type: Number, min: 0, max: 100 },
    cefrLevel: {
      type: String,
      enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
    },
    skillScores: {
      listening: { type: Number, default: 50 },
      speaking: { type: Number, default: 50 },
      reading: { type: Number, default: 50 },
      writing: { type: Number, default: 50 },
      vocabulary: { type: Number, default: 50 },
      grammar: { type: Number, default: 50 },
      pronunciation: { type: Number, default: 50 },
    },
    teacherFeedback: { type: String, trim: true },
    assessedSkillScores: Schema.Types.Mixed,
    questionSnapshot: { type: Schema.Types.Mixed, select: false },
    strengths: { type: [String], default: [] },
    weaknesses: { type: [String], default: [] },
    recommendedCoursePackage: { type: String, trim: true },
    recommendedSessionsCount: { type: Number, min: 1, max: 100 },
  },
  { timestamps: true },
);

placementSubmissionSchema.index({ studentId: 1, createdAt: -1 });
placementSubmissionSchema.index({ status: 1, assignedTeacherId: 1 });
placementSubmissionSchema.index({ studentId: 1, testId: 1 }, {
  unique: true, partialFilterExpression: { status: { $in: ['submitted', 'assigned'] } },
});

export const PlacementSubmission = mongoose.model<IPlacementSubmission>(
  'PlacementSubmission',
  placementSubmissionSchema,
);
