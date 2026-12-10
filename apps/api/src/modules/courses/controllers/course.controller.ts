import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  CreateCouponSchema,
  CreateCoursePackageSchema,
  CreateCourseSchema,
  GoalTypeEnum,
  UpdateCourseSchema,
  UpdateCoursePackageSchema,
} from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import {
  createCoupon,
  createCourse,
  createCoursePackage,
  listCourses,
  updateCourse,
  updateCoursePackage,
} from '../services/course.service.js';

const SyllabusUnitSchema = z.object({
  unitNumber: z.number().int().min(1).max(100),
  title: z.string().trim().min(1).max(160),
  skillFocus: z
    .enum(['listening', 'speaking', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation'])
    .optional(),
  summary: z.string().trim().max(400).optional(),
  materialUrl: z
    .string()
    .trim()
    .refine(
      (val) => val === '' || /^https?:\/\//i.test(val),
      'Link tài liệu phải bắt đầu bằng http:// hoặc https://',
    )
    .optional(),
  homeworkHint: z.string().trim().max(300).optional(),
});

const CreateCourseWithUnitsSchema = CreateCourseSchema.extend({
  syllabusUnits: z.array(SyllabusUnitSchema).max(60).optional(),
});

const UpdateCourseWithUnitsSchema = UpdateCourseSchema.extend({
  syllabusUnits: z.array(SyllabusUnitSchema).max(60).optional(),
});

const ListCoursesQuerySchema = z.object({
  goalType: GoalTypeEnum.optional(),
  includeUnpublished: z.coerce.boolean().optional(),
});

export async function updatePackageController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = UpdateCoursePackageSchema.parse(req.body);
    res.json({ data: await updateCoursePackage(req.params.id, body, { id: req.user.id, ip: req.ip }) });
  } catch (error) { next(error); }
}

export async function listCoursesController(req: Request, res: Response, next: NextFunction) {
  try {
    const query = ListCoursesQuerySchema.parse(req.query);
    const includeUnpublished = req.user?.role === 'admin' ? Boolean(query.includeUnpublished) : false;
    const data = await listCourses({ goalType: query.goalType, includeUnpublished });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createCourseController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = CreateCourseWithUnitsSchema.parse(req.body);
    const data = await createCourse(body, { id: req.user.id, ip: req.ip });
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function updateCourseController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = UpdateCourseWithUnitsSchema.parse(req.body);
    const data = await updateCourse(req.params.id, body, { id: req.user.id, ip: req.ip });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createPackageController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = CreateCoursePackageSchema.parse(req.body);
    const data = await createCoursePackage(body, { id: req.user.id, ip: req.ip });
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createCouponController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
    const body = CreateCouponSchema.parse(req.body);
    const data = await createCoupon(body, { id: req.user.id, ip: req.ip });
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}
