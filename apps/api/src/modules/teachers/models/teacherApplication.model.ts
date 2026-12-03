import mongoose, { Schema } from 'mongoose';
const schema = new Schema({
  teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  profile: { type: Object, required: true }, note: String,
  decidedBy: { type: Schema.Types.ObjectId, ref: 'User' }, decidedAt: Date,
}, { timestamps: true });
schema.index({ teacherId: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
schema.index({ teacherId: 1, createdAt: -1 });
export const TeacherApplication = mongoose.model('TeacherApplication', schema);
