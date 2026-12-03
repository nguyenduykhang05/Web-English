import type { Request, Response, NextFunction } from 'express';
import { LessonDecisionSchema, LessonRequestSchema } from '@webenglish/shared';
import { cancelLessonRequest, decideLessonRequest, listLessonRequests, requestLesson } from '../services/mentorship.service.js';
export async function list(req: Request, res: Response, next: NextFunction) {
  try { res.json({ data: await listLessonRequests(req.user!) }); } catch (e) { next(e); }
}
export async function create(req: Request, res: Response, next: NextFunction) {
  try { res.status(201).json({ data: await requestLesson(LessonRequestSchema.parse(req.body), req.user!) }); } catch (e) { next(e); }
}
export async function decide(req: Request, res: Response, next: NextFunction) {
  try { const body = LessonDecisionSchema.parse(req.body); res.json({ data: await decideLessonRequest(req.params.id, body.accepted, body.note ?? '', req.user!) }); } catch (e) { next(e); }
}
export async function cancel(req: Request, res: Response, next: NextFunction) {
  try { res.json({ data: await cancelLessonRequest(req.params.id, req.user!) }); } catch (e) { next(e); }
}
