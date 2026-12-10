import type { NextFunction, Request, Response } from 'express';
import {
  AnswerPlacementStepSchema,
  CreateCourseExamSchema,
  CreatePathTemplateSchema,
  GenerateLearningPathSchema,
  GradeCourseExamSchema,
  MilestoneDecisionSchema,
  SubmitCourseExamSchema,
  SyncGuestPlacementSchema,
  UpdateLearningPathPlanSchema,
  UpdateMilestoneProgressSchema,
  CreatePlacementTestSchema,
  UpdatePlacementTestSchema,
  ConfirmPlacementSubmissionSchema,
  AssignPlacementSubmissionSchema,
  GradePlacementSubmissionSchema,
  RetakeCourseExamSchema,
} from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import {
  createCourseExam,
  listCourseExamsForActor,
  submitCourseExam,
} from '../services/courseExam.service.js';
import { gradeCourseExam, retakeCourseExam } from '../services/courseGrading.service.js';
import { assertCourseExamAccess, dispatchCourseResult, exportCourseResult } from '../services/courseResult.service.js';
import { gradePlacementSubmission } from '../services/placementGrading.service.js';
import { getLearningJourney } from '../services/learningJourney.service.js';
import {
  createPathTemplate,
  decideMilestoneProposal,
  generatePersonalizedPath,
  getActiveLearningPath,
  listPathTemplates,
  updateMilestoneProgress,
  updatePersonalizedPathPlan,
} from '../services/learningPath.service.js';
import {
  answerPlacementStep,
  startPlacementTest,
  syncGuestPlacement,
} from '../services/placement.service.js';
import {
  assignPlacementSubmission,
  confirmPlacementSubmission,
  createPlacementTest,
  deletePlacementTest,
  getPlacementTestById,
  getStudentActivePlacementSubmission,
  listAllPlacementTestsForAdmin,
  listPlacementSubmissions,
  listPlacementTests,
  updatePlacementTest,
} from '../services/placementAdmin.service.js';

export async function listTemplatesController(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const data = await listPathTemplates();
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function getLearningJourneyController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    res.json({ data: await getLearningJourney(req.user.id) });
  } catch (error) { next(error); }
}

export async function createTemplateController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = CreatePathTemplateSchema.parse(req.body);
    const data = await createPathTemplate(body, { id: req.user.id, ip: req.ip });
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function startPlacementController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const data = await startPlacementTest(req.user.id);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function answerPlacementController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = AnswerPlacementStepSchema.parse(req.body);
    const data = await answerPlacementStep(req.params.assessmentId, req.user.id, body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function syncGuestPlacementController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = SyncGuestPlacementSchema.parse(req.body);
    const data = await syncGuestPlacement(req.user.id, body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function generatePathController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = GenerateLearningPathSchema.parse(req.body ?? {});
    const data = await generatePersonalizedPath(body, {
      id: req.user.id,
      role: req.user.role,
      ip: req.ip,
    });
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function getLearningPathController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const targetId =
      !req.params.studentId || req.params.studentId === 'me'
        ? req.user.id
        : req.params.studentId;
    const data = await getActiveLearningPath(targetId, {
      id: req.user.id,
      role: req.user.role,
    });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function decideMilestoneController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = MilestoneDecisionSchema.parse(req.body);
    const data = await decideMilestoneProposal(
      req.params.pathId,
      req.params.milestoneId,
      body,
      { id: req.user.id, role: req.user.role, ip: req.ip },
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function updateMilestoneProgressController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = UpdateMilestoneProgressSchema.parse(req.body);
    const data = await updateMilestoneProgress(
      req.params.pathId,
      req.params.milestoneId,
      body,
      { id: req.user.id, role: req.user.role, ip: req.ip },
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function updatePathPlanController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = UpdateLearningPathPlanSchema.parse(req.body);
    const data = await updatePersonalizedPathPlan(req.params.pathId, body, {
      id: req.user.id,
      role: req.user.role,
      ip: req.ip,
    });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function listCourseExamsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const data = await listCourseExamsForActor(
      { id: req.user.id, role: req.user.role },
      { studentId, status },
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createCourseExamController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = CreateCourseExamSchema.parse(req.body);
    const data = await createCourseExam(body, {
      id: req.user.id,
      role: req.user.role,
      ip: req.ip,
    });
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function submitCourseExamController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = SubmitCourseExamSchema.parse(req.body);
    const data = await submitCourseExam(req.params.examId, body, {
      id: req.user.id,
      role: req.user.role,
    });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function gradeCourseExamController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = GradeCourseExamSchema.parse(req.body);
    const data = await gradeCourseExam(req.params.examId, body, {
      id: req.user.id,
      role: req.user.role,
      ip: req.ip,
    });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function listPlacementTestsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const goal = typeof req.query.goal === 'string' ? req.query.goal : undefined;
    const data = await listPlacementTests(goal);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function retakeCourseExamController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const input = RetakeCourseExamSchema.parse(req.body);
    const data = await retakeCourseExam(req.params.examId, input, req.user);
    res.status(201).json({ data });
  } catch (error) { next(error); }
}

export async function exportCourseResultController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const csv = await exportCourseResult(req.params.examId, req.user);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="course-result.csv"');
    res.send(csv);
  } catch (error) { next(error); }
}

export async function retryCourseResultController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const exam = await assertCourseExamAccess(req.params.examId, req.user);
    if (exam.status !== 'graded') throw new AppError(409, 'NOT_GRADED', 'Result is not published yet');
    await dispatchCourseResult(req.params.examId);
    res.json({ data: { success: true } });
  } catch (error) { next(error); }
}

export async function listAdminPlacementTestsController(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const data = await listAllPlacementTestsForAdmin();
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function getPlacementTestByIdController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const data = await getPlacementTestById(req.params.id);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createPlacementTestController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = CreatePlacementTestSchema.parse(req.body);
    const data = await createPlacementTest(body, req.user.id);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function updatePlacementTestController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = UpdatePlacementTestSchema.parse(req.body);
    const data = await updatePlacementTest(req.params.id, body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function deletePlacementTestController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const data = await deletePlacementTest(req.params.id);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function confirmPlacementSubmissionController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = ConfirmPlacementSubmissionSchema.parse(req.body);
    const data = await confirmPlacementSubmission(body, {
      id: req.user.id,
      fullName: req.user.fullName,
      email: req.user.email,
    });
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function listPlacementSubmissionsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const data = await listPlacementSubmissions(
      { id: req.user.id, role: req.user.role },
      { status },
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function getMyActivePlacementSubmissionController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const data = await getStudentActivePlacementSubmission(req.user.id);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function assignPlacementSubmissionController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = AssignPlacementSubmissionSchema.parse(req.body);
    const data = await assignPlacementSubmission(req.params.id, body, {
      id: req.user.id,
      fullName: req.user.fullName,
    });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function gradePlacementSubmissionController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = GradePlacementSubmissionSchema.parse(req.body);
    const data = await gradePlacementSubmission(req.params.id, body, {
      id: req.user.id,
      fullName: req.user.fullName,
      role: req.user.role,
    });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}
