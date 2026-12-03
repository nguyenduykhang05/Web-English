import { z } from 'zod';
import { CefrEnum } from '../enums.js';

export const LessonRequestSchema = z.object({
  enrollmentId: z.string().min(1),
  sourceSessionId: z.string().min(1).optional(),
  action: z.enum(['start', 'continue', 'change', 'pause', 'reschedule']),
  startAt: z.string().datetime().optional(),
  durationMinutes: z.number().int().min(60).max(120).optional(),
  note: z.string().trim().max(1000).optional(),
});
export const LessonDecisionSchema = z.object({
  accepted: z.boolean(), note: z.string().trim().max(1000).optional(),
});
export const LevelTestStartSchema = z.object({
  mode: z.enum(['general', 'targeted']).default('general'),
  target: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'IELTS 5.5', 'IELTS 6.5', 'IELTS 7.5']).optional(),
});
export const LevelTestSubmitSchema = z.object({
  answers: z.record(z.number().int().min(0).max(5)),
});
export const PathAdjustmentDecisionSchema = z.object({
  accepted: z.boolean(), note: z.string().trim().max(1000).optional(),
});
export const TeacherApplicationSchema = z.object({
  bio: z.string().trim().min(20).max(1500),
  certifications: z.array(z.string().trim().min(1).max(80)).min(1).max(15),
  specialties: z.array(z.enum(['ielts', 'toeic', 'communication', 'business', 'kids', 'interview', 'other'])).min(1).max(7),
  cefrLevels: z.array(CefrEnum).min(1).max(6),
  experienceYears: z.number().int().min(0).max(60),
  education: z.string().trim().min(2).max(1000),
});
export type LessonRequestInput = z.infer<typeof LessonRequestSchema>;
export type TeacherApplicationInput = z.infer<typeof TeacherApplicationSchema>;
