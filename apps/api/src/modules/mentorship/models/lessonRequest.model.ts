import mongoose, { Schema } from 'mongoose';

const schema = new Schema({
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  enrollmentId: { type: Schema.Types.ObjectId, ref: 'Enrollment', required: true },
  sourceSessionId: { type: Schema.Types.ObjectId, ref: 'Session' },
  sessionId: { type: Schema.Types.ObjectId, ref: 'Session' },
  action: { type: String, enum: ['start', 'continue', 'change', 'pause', 'reschedule'], required: true },
  status: { type: String, enum: ['pending', 'accepted', 'rejected', 'cancelled', 'expired'], default: 'pending' },
  startAt: { type: Date, required: true },
  durationMinutes: { type: Number, required: true },
  note: { type: String, default: '' },
  decisionNote: String,
  decidedAt: Date,
  decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
// A completed lesson has at most one effective successor, even with concurrent clicks.
schema.index({ sourceSessionId: 1 }, { unique: true,
  partialFilterExpression: { sourceSessionId: { $type: 'objectId' }, status: { $in: ['pending', 'accepted'] } } });
schema.index({ enrollmentId: 1, action: 1 }, { unique: true,
  partialFilterExpression: { action: 'start', status: { $in: ['pending', 'accepted'] } } });
export const LessonRequest = mongoose.model('LessonRequest', schema);
