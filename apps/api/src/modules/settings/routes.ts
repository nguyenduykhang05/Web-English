import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import {
  getAuditLogsController,
  getSettingsController,
  putSettingController,
  putSettingsBatchController,
  runAutomationJobController,
} from './controllers/setting.controller.js';

const router = Router();

router.get('/', requireAuth, requireRole('admin'), getSettingsController);
router.put('/', requireAuth, requireRole('admin'), putSettingController);
router.put('/batch', requireAuth, requireRole('admin'), putSettingsBatchController);
router.get('/audit-logs', requireAuth, requireRole('admin'), getAuditLogsController);
router.post('/automation/run', requireAuth, requireRole('admin'), runAutomationJobController);

export default router;
