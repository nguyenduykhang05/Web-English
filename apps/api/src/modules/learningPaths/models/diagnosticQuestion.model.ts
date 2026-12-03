import mongoose, { Schema } from 'mongoose';
const schema = new Schema({
  id: { type: String, required: true, unique: true }, target: { type: String, required: true, index: true },
  level: { type: String, required: true }, skill: { type: String, required: true },
  prompt: { type: String, required: true }, options: { type: [String], required: true },
  correct: { type: Number, required: true }, active: { type: Boolean, default: true },
}, { timestamps: true });
export const DiagnosticQuestion = mongoose.model('DiagnosticQuestion', schema);
