import type { Request, Response, NextFunction } from 'express';
import { TeacherApplicationSchema, LessonDecisionSchema } from '@webenglish/shared';
import { listTeacherApplications, submitTeacherApplication, decideTeacherApplication } from '../services/teacherApplication.service.js';
import { AppError } from '../../../middleware/errorHandler.js';
export async function listApplications(req: Request, res: Response, next: NextFunction) {
  try { res.json({ data: await listTeacherApplications(req.user!) }); } catch (e) { next(e); }
}
export async function submitApplication(req: Request, res: Response, next: NextFunction) {
  try { res.status(201).json({ data: await submitTeacherApplication(TeacherApplicationSchema.parse(req.body), req.user!) }); } catch (e) { next(e); }
}
export async function reviewApplication(req: Request, res: Response, next: NextFunction) {
  try { const b = LessonDecisionSchema.parse(req.body); if (!b.accepted && !b.note?.trim()) throw new AppError(400, 'REASON_REQUIRED', 'Cần nhập lý do từ chối');
    res.json({ data: await decideTeacherApplication(req.params.id, b.accepted, b.note ?? '', req.user!) }); } catch (e) { next(e); }
}
