import mongoose, { Schema, type Document } from 'mongoose';
import type { AssessmentType, CefrLevel, SkillKey, SkillScores } from '@webenglish/shared';

export interface IAssessmentAnswer {
  questionId: string;
  level: CefrLevel;
  skill: SkillKey;
  selectedIndex: number;
  correct: boolean;
  answeredAt: Date;
}

export interface IAssessmentExamQuestion {
  id: string;
  prompt: string;
  options?: string[];
  correctAnswer?: string;
  maxPoints: number;
}

export interface IAssessmentDeliveryReceipt {
  channel: 'in_app' | 'email' | 'sms';
  target: string;
  delivered: boolean;
  sentAt: Date;
  messageId?: string;
  provider?: string;
  status?: 'simulated' | 'accepted' | 'failed';
}

export interface IAssessment extends Document {
  studentId: mongoose.Types.ObjectId;
  teacherId?: mongoose.Types.ObjectId;
  enrollmentId?: mongoose.Types.ObjectId;
  learningPathId?: mongoose.Types.ObjectId;
  milestoneId?: string;
  previousExamId?: mongoose.Types.ObjectId;
  selfReported?: boolean;
  attemptNumber?: number;
  baselineSkillScores?: SkillScores;
  baselineMeasuredSkills?: string[];
  assessedSkillScores?: Partial<SkillScores>;
  nextSteps?: string;
  notifyEmail?: boolean;
  notifySms?: boolean;
  deliveryLeaseUntil?: Date;
  type: AssessmentType;
  status: 'in_progress' | 'completed' | 'assigned' | 'submitted' | 'graded';
  currentLevel: CefrLevel;
  maxQuestions: number;
  askedQuestionIds: string[];
  answers: IAssessmentAnswer[];
  courseTitle?: string;
  title?: string;
  instructions?: string;
  targetCefr?: CefrLevel;
  passingScore?: number;
  dueAt?: Date;
  examQuestions?: IAssessmentExamQuestion[];
  submittedAnswers?: { questionId: string; answer: string }[];
  studentNotes?: string;
  speakingAudioUrl?: string;
  autoSuggestedScore?: number;
  submittedAt?: Date;
  passed?: boolean;
  teacherEvaluation?: string;
  gradedBy?: mongoose.Types.ObjectId;
  gradedAt?: Date;
  deliveryReceipts?: IAssessmentDeliveryReceipt[];
  overallScore?: number;
  cefrResult?: CefrLevel;
  skillScores?: SkillScores;
  completedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const assessmentSchema = new Schema<IAssessment>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    learningPathId: { type: Schema.Types.ObjectId, ref: 'LearningPath' },
    milestoneId: String,
    teacherId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    enrollmentId: { type: Schema.Types.ObjectId, ref: 'Enrollment', index: true },
    previousExamId: { type: Schema.Types.ObjectId, ref: 'Assessment' },
    selfReported: { type: Boolean, default: false },
    attemptNumber: { type: Number, default: 1, min: 1 },
    baselineSkillScores: { type: Object },
    baselineMeasuredSkills: { type: [String], default: [] },
    assessedSkillScores: { type: Object },
    nextSteps: { type: String },
    notifyEmail: { type: Boolean, default: true },
    notifySms: { type: Boolean, default: true },
    deliveryLeaseUntil: { type: Date },
    type: { type: String, enum: ['placement', 'progress', 'final'], default: 'placement', index: true },
    status: {
      type: String,
      enum: ['in_progress', 'completed', 'assigned', 'submitted', 'graded'],
      default: 'in_progress',
      index: true,
    },
    currentLevel: {
      type: String,
      enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
      default: 'B1',
    },
    maxQuestions: { type: Number, default: 6 },
    askedQuestionIds: { type: [String], default: [] },
    answers: {
      type: [
        {
          questionId: { type: String, required: true },
          level: { type: String, enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'], required: true },
          skill: {
            type: String,
            enum: ['listening', 'speaking', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation'],
            required: true,
          },
          selectedIndex: { type: Number, required: true },
          correct: { type: Boolean, required: true },
          answeredAt: { type: Date, required: true },
        },
      ],
      default: [],
    },
    courseTitle: { type: String },
    title: { type: String },
    instructions: { type: String },
    targetCefr: { type: String, enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] },
    passingScore: { type: Number, default: 70 },
    dueAt: { type: Date },
    examQuestions: {
      type: [
        {
          id: { type: String, required: true },
          prompt: { type: String, required: true },
          options: { type: [String], default: undefined },
          correctAnswer: { type: String },
          maxPoints: { type: Number, default: 20 },
        },
      ],
      default: [],
    },
    submittedAnswers: {
      type: [
        {
          questionId: { type: String, required: true },
          answer: { type: String, required: true },
        },
      ],
      default: [],
    },
    studentNotes: { type: String },
    speakingAudioUrl: { type: String },
    autoSuggestedScore: { type: Number },
    submittedAt: { type: Date },
    passed: { type: Boolean },
    teacherEvaluation: { type: String },
    gradedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    gradedAt: { type: Date },
    deliveryReceipts: {
      type: [
        {
          channel: { type: String, enum: ['in_app', 'email', 'sms'], required: true },
          target: { type: String, required: true },
          delivered: { type: Boolean, required: true },
          sentAt: { type: Date, required: true },
          messageId: { type: String },
          provider: { type: String },
          status: { type: String, enum: ['simulated', 'accepted', 'failed'] },
        },
      ],
      default: [],
    },
    overallScore: { type: Number },
    cefrResult: { type: String, enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] },
    skillScores: {
      listening: { type: Number },
      speaking: { type: Number },
      reading: { type: Number },
      writing: { type: Number },
      vocabulary: { type: Number },
      grammar: { type: Number },
      pronunciation: { type: Number },
    },
    completedAt: { type: Date },
  },
  { timestamps: true },
);

assessmentSchema.index({ previousExamId: 1 }, {
  unique: true, partialFilterExpression: { previousExamId: { $type: 'objectId' } },
});
export const Assessment = mongoose.model<IAssessment>('Assessment', assessmentSchema);
