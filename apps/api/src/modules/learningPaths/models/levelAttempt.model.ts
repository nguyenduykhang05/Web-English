import mongoose, { Schema } from 'mongoose';
const schema = new Schema({
  studentId: { type: Schema.Types.ObjectId, required: true },
  mode: { type: String, enum: ['general', 'targeted'], required: true }, target: String,
  initial: { type: Boolean, required: true },
  status: { type: String, enum: ['active', 'submitted', 'expired'], default: 'active' },
  questions: { type: [{ id: String, target: String, level: String, skill: String, prompt: String,
    options: [String], correct: Number }], required: true },
  expiresAt: { type: Date, required: true }, submittedAt: Date,
  answers: { type: Map, of: Number }, result: { type: Object },
}, { timestamps: true });
schema.index({ studentId: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });
schema.index({ studentId: 1, submittedAt: -1 });
export const LevelAttempt = mongoose.model('LevelAttempt', schema);
