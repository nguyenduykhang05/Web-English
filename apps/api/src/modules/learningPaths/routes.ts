import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import {
  answerPlacementController,
  assignPlacementSubmissionController,
  confirmPlacementSubmissionController,
  createCourseExamController,
  createPlacementTestController,
  createTemplateController,
  decideMilestoneController,
  deletePlacementTestController,
  generatePathController,
  getLearningPathController,
  getMyActivePlacementSubmissionController,
  getPlacementTestByIdController,
  gradeCourseExamController,
  gradePlacementSubmissionController,
  listAdminPlacementTestsController,
  listCourseExamsController,
  listPlacementSubmissionsController,
  listPlacementTestsController,
  listTemplatesController,
  startPlacementController,
  submitCourseExamController,
  syncGuestPlacementController,
  updateMilestoneProgressController,
  updatePathPlanController,
  updatePlacementTestController,
  retakeCourseExamController,
  exportCourseResultController,
  retryCourseResultController,
  getLearningJourneyController,
} from './controllers/learningPath.controller.js';

const router = Router();
import * as continuity from './controllers/continuity.controller.js';
router.get('/level-bank', requireAuth, requireRole('admin'), continuity.listBank);
router.post('/level-bank', requireAuth, requireRole('admin'), continuity.saveBank);
router.put('/level-bank/:id', requireAuth, requireRole('admin'), continuity.saveBank);
router.get('/level-tests', requireAuth, requireRole('student'), continuity.overview);
router.post('/level-tests/start', requireAuth, requireRole('student'), continuity.start);
router.post('/level-tests/:id/submit', requireAuth, requireRole('student'), continuity.submit);
router.get('/revisions/:studentId', requireAuth, continuity.revisions);
router.get('/monitoring/:studentId', requireAuth, continuity.monitoring);
router.post('/revisions/:studentId/recalculate', requireAuth, continuity.recalculate);
router.post('/revisions/:id/decision', requireAuth, requireRole('teacher', 'admin'), continuity.decideRevision);
router.get('/journey/me', requireAuth, requireRole('student'), getLearningJourneyController);

router.get('/templates', requireAuth, listTemplatesController);
router.post('/templates', requireAuth, requireRole('admin'), createTemplateController);
router.post('/placement/start', requireAuth, requireRole('student'), startPlacementController);
router.post(
  '/placement/:assessmentId/answer',
  requireAuth,
  requireRole('student'),
  answerPlacementController,
);
router.post('/placement/sync-guest', requireAuth, requireRole('student'), syncGuestPlacementController);
router.get('/me', requireAuth, requireRole('student'), getLearningPathController);
router.get('/student/:studentId', requireAuth, getLearningPathController);
router.post('/generate', requireAuth, generatePathController);
router.post(
  '/:pathId/milestones/:milestoneId/decision',
  requireAuth,
  decideMilestoneController,
);
router.patch(
  '/:pathId/milestones/:milestoneId/progress',
  requireAuth,
  requireRole('teacher', 'admin'),
  updateMilestoneProgressController,
);
router.put(
  '/:pathId/plan',
  requireAuth,
  requireRole('teacher', 'admin'),
  updatePathPlanController,
);
router.get('/final-exams', requireAuth, listCourseExamsController);
router.post('/final-exams', requireAuth, requireRole('teacher', 'admin'), createCourseExamController);
router.post('/final-exams/:examId/submit', requireAuth, requireRole('student'), submitCourseExamController);
router.post('/final-exams/:examId/grade', requireAuth, requireRole('teacher', 'admin'), gradeCourseExamController);
router.post('/final-exams/:examId/retake', requireAuth, requireRole('teacher', 'admin'), retakeCourseExamController);
router.get('/final-exams/:examId/result.csv', requireAuth, exportCourseResultController);
router.post('/final-exams/:examId/retry-delivery', requireAuth, requireRole('teacher', 'admin'), retryCourseResultController);

// Placement Tests & Submissions (Admin Google Form & Grading flow)
router.get('/placement-tests', listPlacementTestsController);
router.get('/placement-tests/admin', requireAuth, requireRole('admin'), listAdminPlacementTestsController);
router.get('/placement-tests/:id', getPlacementTestByIdController);
router.post('/placement-tests', requireAuth, requireRole('admin'), createPlacementTestController);
router.put('/placement-tests/:id', requireAuth, requireRole('admin'), updatePlacementTestController);
router.delete('/placement-tests/:id', requireAuth, requireRole('admin'), deletePlacementTestController);

router.get('/placement-submissions', requireAuth, listPlacementSubmissionsController);
router.get('/placement-submissions/my-active', requireAuth, requireRole('student'), getMyActivePlacementSubmissionController);
router.post('/placement-submissions/confirm', requireAuth, requireRole('student'), confirmPlacementSubmissionController);
router.post('/placement-submissions/:id/assign', requireAuth, requireRole('admin'), assignPlacementSubmissionController);
router.post('/placement-submissions/:id/grade', requireAuth, requireRole('teacher', 'admin'), gradePlacementSubmissionController);

export default router;
