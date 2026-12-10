import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import {
  getSessionReportController,
  getStudentDigestController,
  getStudentProgressController,
  sendStudentDigestController,
  submitReportController,
  submitReviewController,
} from './controllers/report.controller.js';

const router = Router();

router.put(
  '/sessions/:sessionId',
  requireAuth,
  requireRole('teacher', 'admin'),
  submitReportController,
);
router.get('/sessions/:sessionId', requireAuth, getSessionReportController);
router.post(
  '/sessions/:sessionId/review',
  requireAuth,
  requireRole('student'),
  submitReviewController,
);
router.get('/students/:studentId/progress', requireAuth, getStudentProgressController);
router.get('/students/:studentId/digest', requireAuth, getStudentDigestController);
router.post('/students/:studentId/digest/send', requireAuth, sendStudentDigestController);

export default router;
