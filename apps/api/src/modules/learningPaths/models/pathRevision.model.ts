import mongoose, { Schema } from 'mongoose';
const schema = new Schema({
  studentId: { type: Schema.Types.ObjectId, required: true, index: true },
  pathId: { type: Schema.Types.ObjectId, required: true },
  sourceKey: { type: String, required: true, unique: true },
  reason: { type: String, required: true },
  estimatedRemaining: { type: Number, required: true },
  basisFingerprint: String,
  evidenceSummary: Schema.Types.Mixed,
  milestones: { type: [{ id: String, plannedSessions: Number }], default: [] },
  status: { type: String, enum: ['proposed', 'accepted', 'rejected', 'superseded'], default: 'proposed' },
  decidedBy: { type: Schema.Types.ObjectId, ref: 'User' }, decidedAt: Date, note: String,
}, { timestamps: true });
export const PathRevision = mongoose.model('PathRevision', schema);
