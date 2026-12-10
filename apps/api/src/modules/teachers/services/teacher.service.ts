import type {
  CefrLevel,
  GoalType,
  UpsertTeacherProfileInput,
  UserRole,
} from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import {
  getTeacherOccupancyMap,
  releaseExpiredEnrollmentHolds,
} from '../../enrollments/services/exclusivity.helper.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { getBookingPolicies } from '../../settings/services/policy.service.js';
import { User } from '../../users/models/user.model.js';
import { TeacherProfile } from '../models/teacherProfile.model.js';
import { Session } from '../../sessions/models/session.model.js';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function listTeachers(
  query: {
    specialty?: GoalType;
    cefr?: CefrLevel;
    q?: string;
    page?: number;
    limit?: number;
  },
  viewer?: { id: string; role: UserRole },
) {
  await releaseExpiredEnrollmentHolds();

  const page = Math.max(1, Number(query.page ?? 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit ?? 20)));

  const userFilter: Record<string, unknown> = { role: 'teacher', status: 'active' };
  if (query.q && query.q.trim()) {
    const pattern = new RegExp(escapeRegex(query.q.trim()), 'i');
    userFilter.$or = [{ fullName: pattern }, { email: pattern }];
  }

  const [users, policies] = await Promise.all([
    User.find(userFilter).select('email fullName avatarUrl timezone').lean(),
    getBookingPolicies(),
  ]);
  const userIds = users.map((u) => u._id);
  const userMap = new Map(users.map((u) => [String(u._id), u]));

  const filter: Record<string, unknown> = { userId: { $in: userIds } };
  if (viewer?.role !== 'admin') filter.$or = [{ reviewStatus: 'approved' }, { reviewStatus: { $exists: false } }];
  if (query.specialty) filter.specialties = query.specialty;
  if (query.cefr) filter.cefrLevels = query.cefr;

  const [profiles, total] = await Promise.all([
    TeacherProfile.find(filter)
      .sort({ ratingAvg: -1, qualityScore: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    TeacherProfile.countDocuments(filter),
  ]);

  const profileIds = profiles.map((p) => String(p.userId));
  const completed = await Session.aggregate<{ _id: unknown; count: number }>([
    { $match: { teacherId: { $in: profiles.map((profile) => profile.userId) }, status: 'completed' } },
    { $group: { _id: '$teacherId', count: { $sum: 1 } } },
  ]);
  const completedByTeacher = new Map(completed.map((item) => [String(item._id), item.count]));
  const profileMaxMap = new Map(profiles.map((p) => [String(p.userId), p.maxStudents]));
  const occupancyMap = await getTeacherOccupancyMap({
    teacherIds: profileIds,
    viewerStudentId: viewer?.role === 'student' ? viewer.id : undefined,
    defaultMaxStudents: policies.defaultMaxStudentsPerTeacher,
    profileMaxMap,
  });

  return {
    items: profiles.map((p) => {
      const uid = String(p.userId);
      const u = userMap.get(uid);
      const occ = occupancyMap.get(uid);
      return {
        id: String(p._id),
        userId: uid,
        fullName: u?.fullName ?? '',
        ...(viewer?.role === 'admin' ? { email: u?.email, reviewStatus: p.reviewStatus, reviewRequired: p.reviewRequired } : {}),
        avatarUrl: u?.avatarUrl,
        bio: p.bio,
        certifications: p.certifications,
        specialties: p.specialties,
        cefrLevels: p.cefrLevels,
        languages: p.languages,
        introVideoUrl: p.introVideoUrl,
        timezone: p.timezone,
        weeklyAvailability: p.weeklyAvailability,
        ratingAvg: p.reviewsCount > 0 ? p.ratingAvg : 0,
        reviewsCount: p.reviewsCount,
        completedSessions: completedByTeacher.get(uid) ?? 0,
        maxStudents: occ?.maxStudents ?? p.maxStudents,
        activeStudentsCount: occ?.activeStudentsCount ?? 0,
        isAvailableForPairing: occ?.isAvailableForPairing ?? true,
        isPairedWithViewer: occ?.isPairedWithViewer ?? false,
        occupancyStatus: occ?.occupancyStatus ?? 'available',
        ...(viewer?.role === 'admin' ? { payPerSessionVnd: p.payPerSessionVnd } : {}),
      };
    }),
    meta: { page, limit, total },
  };
}

export async function getTeacherProfile(
  teacherUserId: string,
  viewer?: { id: string; role: UserRole },
) {
  await releaseExpiredEnrollmentHolds();

  const [user, policies] = await Promise.all([
    User.findById(teacherUserId).select('email fullName avatarUrl timezone role status').lean(),
    getBookingPolicies(),
  ]);
  if (!user || user.role !== 'teacher') {
    throw new AppError(404, 'NOT_FOUND', 'Teacher not found');
  }

  let profile = await TeacherProfile.findOne({ userId: teacherUserId }).lean();
  if (!profile) {
    await TeacherProfile.create({
      userId: teacherUserId,
      timezone: user.timezone,
      maxStudents: policies.defaultMaxStudentsPerTeacher,
    });
    profile = await TeacherProfile.findOne({ userId: teacherUserId }).lean();
  }
  if (!profile) {
    throw new AppError(500, 'INTERNAL_ERROR', 'Failed to initialize teacher profile');
  }

  const occupancyMap = await getTeacherOccupancyMap({
    teacherIds: [teacherUserId],
    viewerStudentId: viewer?.role === 'student' ? viewer.id : undefined,
    defaultMaxStudents: policies.defaultMaxStudentsPerTeacher,
    profileMaxMap: new Map([[teacherUserId, profile.maxStudents]]),
  });
  const occ = occupancyMap.get(teacherUserId);

  const canSeeComp = viewer?.role === 'admin' || viewer?.id === teacherUserId;
  return {
    id: String(profile._id),
    userId: teacherUserId,
    fullName: user.fullName,
    avatarUrl: user.avatarUrl,
    bio: profile.bio,
    reviewStatus: profile.reviewStatus ?? 'approved',
    education: profile.education,
    experienceYears: profile.experienceYears,
    certifications: profile.certifications,
    specialties: profile.specialties,
    cefrLevels: profile.cefrLevels,
    languages: profile.languages,
    introVideoUrl: profile.introVideoUrl,
    timezone: profile.timezone,
    weeklyAvailability: profile.weeklyAvailability,
    exceptions: profile.exceptions,
    ratingAvg: profile.ratingAvg,
    reviewsCount: profile.reviewsCount,
    maxStudents: occ?.maxStudents ?? profile.maxStudents,
    activeStudentsCount: occ?.activeStudentsCount ?? 0,
    isAvailableForPairing: occ?.isAvailableForPairing ?? true,
    isPairedWithViewer: occ?.isPairedWithViewer ?? false,
    occupancyStatus: occ?.occupancyStatus ?? 'available',
    ...(canSeeComp
      ? {
          payPerSessionVnd: profile.payPerSessionVnd,
          qualityScore: profile.qualityScore,
        }
      : {}),
  };
}

export async function upsertTeacherProfile(
  teacherUserId: string,
  input: UpsertTeacherProfileInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  if (actor.role !== 'admin' && actor.id !== teacherUserId) {
    throw new AppError(403, 'FORBIDDEN', 'Cannot edit another teacher profile');
  }

  if (actor.role !== 'admin' && (input.payPerSessionVnd !== undefined || input.maxStudents !== undefined)) {
    throw new AppError(403, 'FORBIDDEN', 'Only admins can update pay rate or student cap');
  }

  const user = await User.findById(teacherUserId).select('role timezone').lean();
  if (!user || user.role !== 'teacher') {
    throw new AppError(404, 'NOT_FOUND', 'Teacher account not found');
  }

  const existing = await TeacherProfile.findOne({ userId: teacherUserId });
  const target =
    existing ??
    (await TeacherProfile.create({
      userId: teacherUserId,
      timezone: user.timezone,
      maxStudents: (await getBookingPolicies()).defaultMaxStudentsPerTeacher,
    }));
  if (actor.role === 'teacher' && target.reviewRequired &&
      [input.bio, input.certifications, input.specialties, input.cefrLevels].some((value) => value !== undefined)) {
    throw new AppError(409, 'PROFILE_REVIEW_REQUIRED', 'Hãy gửi thay đổi chuyên môn qua mục hồ sơ xét duyệt. Lịch rảnh vẫn có thể cập nhật bình thường.');
  }

  if (input.bio !== undefined) target.bio = input.bio;
  if (input.certifications !== undefined) target.certifications = input.certifications;
  if (input.specialties !== undefined) target.specialties = input.specialties;
  if (input.cefrLevels !== undefined) target.cefrLevels = input.cefrLevels;
  if (input.languages !== undefined) target.languages = input.languages;
  if (input.introVideoUrl !== undefined) target.introVideoUrl = input.introVideoUrl;
  if (input.payPerSessionVnd !== undefined) target.payPerSessionVnd = input.payPerSessionVnd;
  if (input.maxStudents !== undefined) target.maxStudents = input.maxStudents;
  if (input.timezone !== undefined) target.timezone = input.timezone;
  if (input.weeklyAvailability !== undefined) target.weeklyAvailability = input.weeklyAvailability;
  if (input.exceptions !== undefined) target.exceptions = input.exceptions;

  await target.save();

  await AuditLog.create({
    actorId: actor.id,
    action: 'teacher.profile_updated',
    entity: 'TeacherProfile',
    entityId: teacherUserId,
    after: {
      timezone: target.timezone,
      weeklyRuleCount: target.weeklyAvailability.length,
    },
    ip: actor.ip,
  });

  return getTeacherProfile(teacherUserId, { id: actor.id, role: actor.role });
}
