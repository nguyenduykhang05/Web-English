import mongoose, { Schema, type Document } from 'mongoose';

export interface IPlacementQuestion {
  id: string;
  order: number;
  prompt: string;
  questionType: 'multiple_choice' | 'fill_in_blank' | 'short_answer' | 'audio_response';
  options?: string[];
  correctAnswer?: string;
  points?: number;
}

export interface IPlacementSection {
  id: string;
  partNumber: number;
  title: string;
  instructions: string;
  audioUrl?: string;
  readingPassage?: string;
  wordBank?: string[];
  questions: IPlacementQuestion[];
}

export interface IPlacementTest extends Document {
  title: string;
  description: string;
  targetGoal: string; // 'all' | 'toeic' | 'ielts' | 'communication' | 'business' | 'interview' | 'other'
  paperLink: string; // Link to Google Docs / Google Drive / PDF
  googleFormLink: string; // Link to Google Form for filling answers
  instructions: string;
  durationMinutes: number;
  isActive: boolean;
  sections?: IPlacementSection[];
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const placementTestSchema = new Schema<IPlacementTest>(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    targetGoal: { type: String, default: 'all', trim: true, index: true },
    paperLink: { type: String, default: '', trim: true },
    googleFormLink: { type: String, default: '', trim: true },
    instructions: { type: String, default: '', trim: true },
    durationMinutes: { type: Number, default: 30, min: 5, max: 180 },
    isActive: { type: Boolean, default: true, index: true },
    sections: {
      type: [
        {
          id: { type: String, required: true },
          partNumber: { type: Number, required: true },
          title: { type: String, required: true },
          instructions: { type: String, default: '' },
          audioUrl: { type: String },
          readingPassage: { type: String },
          wordBank: { type: [String], default: [] },
          questions: [
            {
              id: { type: String, required: true },
              order: { type: Number, required: true },
              prompt: { type: String, required: true },
              questionType: {
                type: String,
                enum: ['multiple_choice', 'fill_in_blank', 'short_answer', 'audio_response'],
                default: 'fill_in_blank',
              },
              options: { type: [String], default: [] },
              correctAnswer: { type: String },
              points: { type: Number, default: 10 },
            },
          ],
        },
      ],
      default: [],
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

placementTestSchema.index({ isActive: 1, targetGoal: 1 });

export const PlacementTest = mongoose.model<IPlacementTest>(
  'PlacementTest',
  placementTestSchema,
);
