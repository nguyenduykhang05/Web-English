import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { UpsertSettingBodySchema } from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import {
  runNoShowSweeperJob,
  runOverdueReportsSweeperJob,
  runRenewalRemindersJob,
  runSessionRemindersJob,
  runWeeklyProgressDigestJob,
} from '../../../jobs/sessionJobs.js';
import { AuditLog } from '../models/auditLog.model.js';
import {
  listAllSettings,
  listAuditLogs,
  upsertSetting,
  upsertSettingsBatch,
} from '../services/setting.service.js';

const RunAutomationJobSchema = z.object({
  job: z.enum([
    'session_reminders',
    'renewal_reminders',
    'weekly_digest',
    'overdue_reports',
    'no_show_sweeper',
  ]),
});

const AuditLogQuerySchema = z.object({
  action: z.string().trim().max(120).optional(),
  entity: z.string().trim().max(120).optional(),
  actorId: z.string().trim().max(64).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export async function putSettingsBatchController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = z.object({ updates: z.array(UpsertSettingBodySchema).min(1).max(30).refine(items => new Set(items.map(item => item.key)).size === items.length, 'Không được lặp khóa cài đặt.') }).parse(req.body);
    res.json({ data: await upsertSettingsBatch(body.updates, { id: req.user.id, ip: req.ip }) });
  } catch (error) { next(error); }
}

export async function getSettingsController(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const data = await listAllSettings();
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function putSettingController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    }
    const body = UpsertSettingBodySchema.parse(req.body);
    const data = await upsertSetting(body.key, body.value, {
      id: req.user.id,
      ip: req.ip,
    });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function getAuditLogsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const query = AuditLogQuerySchema.parse(req.query);
    const data = await listAuditLogs(query);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function runAutomationJobController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    }
    const { job } = RunAutomationJobSchema.parse(req.body);
    let summary: Record<string, unknown>;
    if (job === 'session_reminders') {
      summary = await runSessionRemindersJob();
    } else if (job === 'renewal_reminders') {
      summary = await runRenewalRemindersJob();
    } else if (job === 'weekly_digest') {
      summary = await runWeeklyProgressDigestJob();
    } else if (job === 'overdue_reports') {
      summary = await runOverdueReportsSweeperJob();
    } else {
      summary = await runNoShowSweeperJob();
    }

    await AuditLog.create({
      actorId: req.user.id,
      action: `automation.manual_run.${job}`,
      entity: 'AutomationJob',
      entityId: job,
      after: summary,
      ip: req.ip,
    });

    res.json({
      data: {
        job,
        ranAt: new Date().toISOString(),
        summary,
      },
    });
  } catch (err) {
    next(err);
  }
}
