import type { NextFunction, Request, Response } from 'express';
import {
  AbandonGrammarPracticeSchema,
  CheckGrammarAnswerSchema,
  GrammarSlugParamSchema,
  StartSkipExamSchema,
  SubmitGrammarPracticeSchema,
  SubmitSkipExamSchema,
} from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import {
  checkSingleGrammarAnswer,
  getGrammarHistory,
  getGrammarNodeDetail,
  getGrammarRoadmap,
  getGrammarSkipExamDetail,
  recordAbandonedGrammarPractice,
  startGrammarSkipExam,
  submitGrammarNodePractice,
  submitGrammarSkipExam,
} from '../services/grammar.service.js';

function resolveTargetStudentId(req: Request): string {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
  if (
    (req.user.role === 'teacher' || req.user.role === 'admin') &&
    typeof req.query.studentId === 'string' &&
    req.query.studentId.trim().length > 0
  ) {
    return req.query.studentId.trim();
  }
  return req.user.id;
}

export async function getGrammarRoadmapController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const studentId = resolveTargetStudentId(req);
    const data = await getGrammarRoadmap(studentId);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function getGrammarNodeDetailController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const studentId = resolveTargetStudentId(req);
    const { slug } = GrammarSlugParamSchema.parse(req.params);
    const data = await getGrammarNodeDetail(studentId, slug);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function submitGrammarNodePracticeController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const { slug } = GrammarSlugParamSchema.parse(req.params);
    const body = SubmitGrammarPracticeSchema.parse(req.body);
    const data = await submitGrammarNodePractice(req.user.id, slug, body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function startGrammarSkipExamController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = StartSkipExamSchema.parse(req.body);
    const data = await startGrammarSkipExam(req.user.id, body.targetLevel);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function submitGrammarSkipExamController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = SubmitSkipExamSchema.parse(req.body);
    const data = await submitGrammarSkipExam(req.params.attemptId, req.user.id, body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function getGrammarSkipExamDetailController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const data = await getGrammarSkipExamDetail(req.params.attemptId, {
      id: req.user.id,
      role: req.user.role,
    });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function checkSingleGrammarAnswerController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const { slug } = GrammarSlugParamSchema.parse(req.params);
    const body = CheckGrammarAnswerSchema.parse(req.body);
    const data = await checkSingleGrammarAnswer(req.user.id, slug, body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function recordAbandonedGrammarPracticeController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const { slug } = GrammarSlugParamSchema.parse(req.params);
    const body = AbandonGrammarPracticeSchema.parse(req.body);
    const data = await recordAbandonedGrammarPractice(req.user.id, slug, body);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function getGrammarHistoryController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const studentId = resolveTargetStudentId(req);
    const data = await getGrammarHistory(studentId);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}
