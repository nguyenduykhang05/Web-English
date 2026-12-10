import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import {
  checkSingleGrammarAnswerController,
  getGrammarHistoryController,
  getGrammarNodeDetailController,
  getGrammarRoadmapController,
  getGrammarSkipExamDetailController,
  recordAbandonedGrammarPracticeController,
  startGrammarSkipExamController,
  submitGrammarNodePracticeController,
  submitGrammarSkipExamController,
} from './controllers/grammar.controller.js';

const router = Router();

/**
 * @openapi
 * /grammar/roadmap:
 *   get:
 *     tags: [Grammar]
 *     summary: Bản đồ lộ trình Ngữ pháp CEFR A1-C2 (36 nút, trạng thái sao và tiến độ vượt cấp)
 *     responses:
 *       200:
 *         description: Lộ trình ngữ pháp đầy đủ của học viên
 */
router.get('/roadmap', requireAuth, getGrammarRoadmapController);

/**
 * @openapi
 * /grammar/nodes/{slug}:
 *   get:
 *     tags: [Grammar]
 *     summary: Chi tiết lý thuyết và câu hỏi luyện tập theo 3 mức độ sao của một chủ điểm ngữ pháp
 *     responses:
 *       200:
 *         description: Chi tiết nút ngữ pháp (ẩn đáp án trước khi nộp)
 */
router.get('/nodes/:slug', requireAuth, getGrammarNodeDetailController);

/**
 * @openapi
 * /grammar/nodes/{slug}/practice:
 *   post:
 *     tags: [Grammar]
 *     summary: Nộp bài luyện tập theo mức sao (1, 2 hoặc 3) và cập nhật mở khóa nút/cấp độ
 *     responses:
 *       200:
 *         description: Kết quả chấm điểm, số sao đạt được và mở khóa mới
 */
router.post('/nodes/:slug/practice', requireAuth, requireRole('student'), submitGrammarNodePracticeController);
router.post('/nodes/:slug/check-answer', requireAuth, requireRole('student'), checkSingleGrammarAnswerController);
router.post('/nodes/:slug/abandon', requireAuth, requireRole('student'), recordAbandonedGrammarPracticeController);
router.get('/history', requireAuth, getGrammarHistoryController);

/**
 * @openapi
 * /grammar/skip-exams/start:
 *   post:
 *     tags: [Grammar]
 *     summary: Bắt đầu bài thi vượt cấp (12 câu từ cấp liền trước, 15 phút, ngưỡng đạt 80%)
 *     responses:
 *       201:
 *         description: Đề thi vượt cấp đã tạo hoặc đang tiếp tục
 */
router.post('/skip-exams/start', requireAuth, requireRole('student'), startGrammarSkipExamController);

/**
 * @openapi
 * /grammar/skip-exams/{attemptId}/submit:
 *   post:
 *     tags: [Grammar]
 *     summary: Nộp bài thi vượt cấp và mở khóa cấp mục tiêu nếu đạt từ 80%
 *     responses:
 *       200:
 *         description: Kết quả chi tiết theo từng nút ngữ pháp
 */
router.post('/skip-exams/:attemptId/submit', requireAuth, requireRole('student'), submitGrammarSkipExamController);

/**
 * @openapi
 * /grammar/skip-exams/{attemptId}:
 *   get:
 *     tags: [Grammar]
 *     summary: Xem bài thi vượt cấp đang làm hoặc kết quả đã nộp
 *     responses:
 *       200:
 *         description: Chi tiết lượt thi vượt cấp
 */
router.get('/skip-exams/:attemptId', requireAuth, getGrammarSkipExamDetailController);

export default router;
