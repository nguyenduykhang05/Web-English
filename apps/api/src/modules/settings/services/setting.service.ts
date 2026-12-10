import { AuditLog } from '../models/auditLog.model.js';
import { Setting } from '../models/setting.model.js';
import { z } from 'zod';
import { withTransaction } from '../../../config/db.js';
import { User } from '../../users/models/user.model.js';

const integer = (min: number, max: number) => z.number().int().min(min).max(max);
const settingRules: Record<string, z.ZodType<unknown>> = {
  'payments.bankAccount': z.object({
    bankName: z.string().trim().min(2).max(120),
    bankBin: z
      .string()
      .trim()
      .regex(/^\d{6}$/),
    accountNumber: z
      .string()
      .trim()
      .regex(/^\d{6,30}$/),
    accountHolder: z.string().trim().min(2).max(160),
  }),
  'policies.cancelFreeHours': z.object({ hours: integer(1, 72) }),
  'policies.rescheduleFreeHours': z.object({ hours: integer(1, 72) }),
  'policies.noShowMinutes': z.object({ minutes: integer(1, 30) }),
  'policies.reportDueHours': z.object({ hours: integer(6, 72) }),
  'policies.reminderOffsetsMinutes': z.object({
    offsets: z
      .array(integer(1, 10080))
      .min(1)
      .max(12)
      .refine((items) => new Set(items).size === items.length, 'Không được lặp mốc nhắc lịch.'),
  }),
  'policies.lowRatingAlertThreshold': z.object({ rating: z.number().min(1).max(5) }),
  'policies.skillEmaAlpha': z.object({ alpha: z.number().min(0.05).max(1) }),
  'policies.defaultMaxStudentsPerTeacher': z.object({ count: integer(1, 50) }),
  'policies.enrollmentHoldMinutes': z.object({ minutes: integer(5, 1440) }),
  'policies.learning': z
    .object({
      defaultSessions: integer(4, 60).optional(),
      sessionsPerWeek: integer(1, 7).optional(),
      remedialSessions: integer(1, 20).optional(),
      masteryThreshold: integer(50, 95).optional(),
      minEvidenceForCompletion: integer(2, 10).optional(),
      evidenceMaxAgeDays: integer(14, 365).optional(),
      sessionsPerCefrStep: integer(2, 30).optional(),
      trendWindow: integer(3, 15).optional(),
      maxEstimatedSessions: integer(12, 200).optional(),
      minHomeworkForAdjustment: integer(2, 10).optional(),
    })
    .passthrough(),
};

export async function upsertSettingsBatch(
  updates: { key: string; value: Record<string, unknown> }[],
  actor: { id: string; ip?: string },
) {
  if (new Set(updates.map((update) => update.key)).size !== updates.length)
    throw new Error('Duplicate settings in one update');
  const normalized = updates.map((update) => ({
    ...update,
    value: (settingRules[update.key]?.parse(update.value) ?? update.value) as Record<
      string,
      unknown
    >,
  }));
  return withTransaction(async (session) => {
    const results = [];
    for (const update of normalized) {
      const before = await Setting.findOne({ key: update.key }).session(session).lean();
      await Setting.findOneAndUpdate(
        { key: update.key },
        { $set: { value: update.value } },
        { upsert: true, session: session ?? undefined },
      );
      await AuditLog.create(
        [
          {
            actorId: actor.id,
            action: 'setting.updated',
            entity: 'Setting',
            entityId: update.key,
            before: before?.value,
            after: update.value,
            ip: actor.ip,
          },
        ],
        { session: session ?? undefined },
      );
      results.push(update);
    }
    return results;
  });
}

export async function listAllSettings(): Promise<Record<string, Record<string, unknown>>> {
  const items = await Setting.find().lean();
  return Object.fromEntries(items.map((item) => [item.key, item.value]));
}

export async function getSettingsByKeys(
  keys: string[],
): Promise<Record<string, Record<string, unknown>>> {
  const items = await Setting.find({ key: { $in: keys } }).lean();
  return Object.fromEntries(items.map((item) => [item.key, item.value]));
}

export async function upsertSetting(
  key: string,
  value: Record<string, unknown>,
  actor: { id: string; ip?: string },
) {
  value = (settingRules[key]?.parse(value) ?? value) as Record<string, unknown>;
  const previous = await Setting.findOne({ key }).lean();
  const updated = await Setting.findOneAndUpdate(
    { key },
    { value },
    { new: true, upsert: true },
  ).lean();

  await AuditLog.create({
    actorId: actor.id,
    action: 'setting.updated',
    entity: 'Setting',
    entityId: key,
    before: previous?.value,
    after: value,
    ip: actor.ip,
  });

  return {
    key: updated.key,
    value: updated.value,
  };
}

export async function listAuditLogs(query: {
  action?: string;
  entity?: string;
  actorId?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, Number(query.page ?? 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit ?? 20)));
  const filter: Record<string, unknown> = {};
  if (query.action) filter.action = query.action;
  if (query.entity) filter.entity = query.entity;
  if (query.actorId) filter.actorId = query.actorId;

  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);

  const actors = await User.find({
    _id: { $in: items.flatMap((entry) => (entry.actorId ? [entry.actorId] : [])) },
  })
    .select('fullName')
    .lean();
  const names = new Map(actors.map((actor) => [String(actor._id), actor.fullName]));
  return {
    items: items.map((entry) => ({
      id: String(entry._id),
      actorId: entry.actorId ? String(entry.actorId) : undefined,
      actorName: entry.actorId ? names.get(String(entry.actorId)) : undefined,
      createdAt: (entry as typeof entry & { createdAt?: Date }).createdAt,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      before: entry.before,
      after: entry.after,
      ip: entry.ip,
    })),
    meta: { page, limit, total },
  };
}
