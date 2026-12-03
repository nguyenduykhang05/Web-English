import type { Request, Response, NextFunction } from 'express';
import { LevelTestStartSchema, LevelTestSubmitSchema, PathAdjustmentDecisionSchema } from '@webenglish/shared';
import { levelAssessmentOverview, startLevelAssessment, submitLevelAssessment } from '../services/levelAssessment.service.js';
import { decidePathRevision, listPathRevisions } from '../services/pathRevision.service.js';
import { DiagnosticQuestion } from '../models/diagnosticQuestion.model.js';
import { DiagnosticQuestionSchema, ensureDiagnosticBank, saveDiagnosticQuestion } from '../services/diagnosticBank.service.js';
import { buildMonitoring, loadLearningContext } from '../services/learningEvidence.service.js';
import { assertCanAccessStudentPath } from '../services/learningPath.service.js';
import { proposePathRecalculation } from '../services/pathRevision.service.js';
export async function monitoring(req: Request, res: Response, next: NextFunction) {
  try { await assertCanAccessStudentPath(req.params.studentId, req.user!);
    res.json({ data: buildMonitoring(await loadLearningContext(req.params.studentId)) }); } catch (error) { next(error); }
}
export async function recalculate(req: Request, res: Response, next: NextFunction) {
  try { await assertCanAccessStudentPath(req.params.studentId, req.user!);
    res.json({ data: await proposePathRecalculation(req.params.studentId, 'manual-review', 'Rà soát theo dữ liệu học tập mới nhất') }); } catch (error) { next(error); }
}
export async function listBank(_req: Request, res: Response, next: NextFunction) {
  try { await ensureDiagnosticBank(); res.json({ data: await DiagnosticQuestion.find().sort({ target: 1, id: 1 }).lean() }); } catch (e) { next(e); }
}
export async function saveBank(req: Request, res: Response, next: NextFunction) {
  try { res.json({ data: await saveDiagnosticQuestion(req.params.id, DiagnosticQuestionSchema.parse(req.body)) }); } catch (e) { next(e); }
}
export async function overview(req: Request, res: Response, next: NextFunction) {
  try { res.json({ data: await levelAssessmentOverview(req.user!.id) }); } catch (e) { next(e); }
}
export async function start(req: Request, res: Response, next: NextFunction) {
  try { const b = LevelTestStartSchema.parse(req.body); res.json({ data: await startLevelAssessment(req.user!.id, b.mode, b.target) }); } catch (e) { next(e); }
}
export async function submit(req: Request, res: Response, next: NextFunction) {
  try { const b = LevelTestSubmitSchema.parse(req.body); res.json({ data: await submitLevelAssessment(req.params.id, req.user!.id, b.answers) }); } catch (e) { next(e); }
}
export async function revisions(req: Request, res: Response, next: NextFunction) {
  try { res.json({ data: await listPathRevisions(req.params.studentId, req.user!) }); } catch (e) { next(e); }
}
export async function decideRevision(req: Request, res: Response, next: NextFunction) {
  try { const b = PathAdjustmentDecisionSchema.parse(req.body); res.json({ data: await decidePathRevision(req.params.id, b.accepted, b.note ?? '', req.user!) }); } catch (e) { next(e); }
}
