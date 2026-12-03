import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import { withTransaction } from '../../../config/db.js';
import type {
  CreateSessionReportInput,
  CreateSessionReviewInput,
  UserRole,
} from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { notifyUser } from '../../notifications/services/notification.service.js';
import { createQualityAlertIdempotent } from '../../quality/services/quality.service.js';
import { Session } from '../../sessions/models/session.model.js';
import { assertSessionAccess } from '../../sessions/services/session.service.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { getBookingPolicies } from '../../settings/services/policy.service.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { TeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { ProgressSnapshot } from '../models/progressSnapshot.model.js';
import { SessionReport } from '../models/sessionReport.model.js';
import { SessionReview } from '../models/sessionReview.model.js';
import { applyStudentSkillUpdate } from './skillMastery.helper.js';
import { proposePathRecalculation } from '../../learningPaths/services/pathRevision.service.js';
import { LearningPath } from '../../learningPaths/models/learningPath.model.js';
import { loadLearningContext, measuredSkills } from '../../learningPaths/services/learningEvidence.service.js';

export async function submitOrUpdateSessionReport(
  sessionId: string,
  input: CreateSessionReportInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  const session = await Session.findById(sessionId).lean();
  if (!session) {
    throw new AppError(404, 'NOT_FOUND', 'Session not found');
  }
  if (actor.role === 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Students cannot write teacher session reports');
  }
  if (actor.role === 'teacher' && String(session.teacherId) !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'You are not the assigned teacher for this session');
  }
  if (session.status !== 'completed') {
    throw new AppError(409, 'INVALID_STATE', 'Reports can only be submitted after session completion');
  }
  const expected = new Set((session.learningGoals ?? []).map((g) => g.code));
  const outcomes = input.goalOutcomes ?? [];
  if (expected.size && (outcomes.length !== expected.size || new Set(outcomes.map((g) => g.code)).size !== expected.size
      || outcomes.some((g) => !expected.has(g.code)))) {
    throw new AppError(400, 'GOAL_EVALUATION_REQUIRED', 'Hãy đánh giá đủ từng mục tiêu đã đăng ký của buổi học');
  }

  const policies = await getBookingPolicies();
  const now = new Date();
  const baseEndedAt = session.endedAt ?? session.endAt;
  const dueAt = new Date(baseEndedAt.getTime() + policies.reportDueHours * 3_600_000);

  const { report, progressUpdate, wasExisting, vocabItems } = await withTransaction(async (dbSession) => {
    const existing = await SessionReport.findOne({ sessionId }).session(dbSession);
    const previousRatings = existing?.skillRatings ? JSON.stringify(existing.skillRatings) : undefined;
    const priorRatings = existing?.skillRatings ? JSON.parse(JSON.stringify(existing.skillRatings)) as typeof existing.skillRatings : undefined;
    const previousOutcomes = existing?.goalOutcomes?.map((g) => ({ code: g.code, status: g.status })) ?? [];
    if (existing) {
      const hoursSinceSubmitted = (now.getTime() - existing.submittedAt.getTime()) / 3_600_000;
      if (actor.role !== 'admin' && hoursSinceSubmitted > policies.reportEditWindowHours) {
        throw new AppError(
          403,
          'REPORT_EDIT_EXPIRED',
          `Reports can only be edited within ${policies.reportEditWindowHours} hours after submission`,
        );
      }
    }

    const vocabItems =
      input.vocabItems && input.vocabItems.length > 0
        ? input.vocabItems
        : session.quickNotes.map((q) => ({
            term: q.term,
            correction: q.correction,
            contextNote: q.contextNote,
          }));

    let report;
    if (existing) {
      existing.summary = input.summary;
      existing.strengths = input.strengths;
      existing.weaknesses = input.weaknesses;
      existing.nextFocus = input.nextFocus;
      existing.homeworkSuggestion = input.homeworkSuggestion;
      if (input.skillRatings) existing.skillRatings = input.skillRatings;
      if (input.engagementRating !== undefined) existing.engagementRating = input.engagementRating;
      existing.vocabItems = vocabItems;
      existing.lastEditedAt = now;
      existing.goalOutcomes = outcomes;
      report = await existing.save({ session: dbSession });
    } else {
      report = await new SessionReport({
        sessionId,
        teacherId: session.teacherId,
        studentId: session.studentId,
        summary: input.summary,
        strengths: input.strengths,
        weaknesses: input.weaknesses,
        nextFocus: input.nextFocus,
        homeworkSuggestion: input.homeworkSuggestion,
        skillRatings: input.skillRatings,
        engagementRating: input.engagementRating,
        vocabItems,
        submittedAt: now,
        dueAt,
        submittedOnTime: now <= dueAt,
        goalOutcomes: outcomes,
      }).save({ session: dbSession });
    }

    let progressUpdate: Awaited<ReturnType<typeof applyStudentSkillUpdate>> | undefined;
    for (const goal of (session.learningGoals ?? []).filter((item) => item.code.startsWith('stage:'))) {
        const stageId = goal.code.slice('stage:'.length);
        const path = await LearningPath.findOne({ studentId: session.studentId, 'milestones.id': stageId }).session(dbSession);
        const stage = path?.milestones.find((item) => item.id === stageId);
        if (path && stage && (stage.status === 'pending' || stage.status === 'in_progress')) {
          const observations = await SessionReport.find({ studentId: session.studentId,
            goalOutcomes: { $elemMatch: { code: goal.code, status: { $ne: 'not_observed' } } } }).session(dbSession).lean();
          const attended = await Session.find({ _id: { $in: observations.map((r) => r.sessionId) }, status: 'completed' }).select('_id').session(dbSession).lean();
          const validIds = new Set(attended.map((s) => String(s._id)));
          const counted = observations.filter((r) => validIds.has(String(r.sessionId)));
          if (stage.legacyCompletedSessions === undefined) {
            const others = counted.filter((r) => String(r._id) !== String(report._id)).length;
            const wasObserved = existing && previousOutcomes.some((g) => g.code === goal.code && g.status !== 'not_observed') ? 1 : 0;
            stage.legacyCompletedSessions = Math.max(0, stage.completedSessions - others - wasObserved);
          }
          const total = stage.legacyCompletedSessions + counted.length;
          if (stage.completedSessions !== total) {
            stage.completedSessions = total; stage.status = total > 0 ? 'in_progress' : 'pending';
            path.revision = (path.revision ?? 0) + 1;
            await path.save({ session: dbSession });
          }
        }
    }
    if (input.skillRatings && Object.keys(input.skillRatings).length > 0) {
      // Re-saving an unchanged report must not repeatedly blend the same scores.
      const unchanged = existing && previousRatings === JSON.stringify(input.skillRatings);
      if (!unchanged) {
        progressUpdate = await applyStudentSkillUpdate({
          studentId: String(session.studentId),
          sessionId,
          ratings: input.skillRatings,
          alpha: policies.skillEmaAlpha,
          source: 'report',
          priorRatings,
          observedAt: session.endAt,
          mode: 'ema',
          session: dbSession,
        });
      }
    }
    return { report, progressUpdate, wasExisting: Boolean(existing), vocabItems };
  });
  if (outcomes.length || progressUpdate) {
    const observed = outcomes.filter((g) => g.status !== 'not_observed');
    const progress = observed.length ? observed.reduce((sum, g) => sum + (g.status === 'achieved' ? 100 : g.status === 'partial' ? 50 : 0), 0) / observed.length : undefined;
    const evidenceKey = createHash('sha256').update(JSON.stringify({ ratings: input.skillRatings, outcomes })).digest('hex').slice(0, 16);
    await proposePathRecalculation(String(session.studentId), `report:${sessionId}:${evidenceKey}`,
      `Đánh giá buổi học: ${input.summary}`, progress);
  }

  await AuditLog.create({
    actorId: actor.id,
    action: wasExisting ? 'session_report.updated' : 'session_report.submitted',
    entity: 'SessionReport',
    entityId: String(report._id),
    after: {
      sessionId,
      submittedOnTime: report.submittedOnTime,
      vocabCount: vocabItems.length,
    },
    ip: actor.ip,
  });

  if (!wasExisting) {
    await notifyUser({
      userId: String(session.studentId),
      type: 'system',
      title: 'Giáo viên đã gửi báo cáo buổi học',
      body: `Báo cáo chi tiết & ${vocabItems.length} ghi chú từ vựng đã sẵn sàng để bạn xem lại.`,
      dedupeKey: `report:${sessionId}`,
      referenceType: 'Session',
      referenceId: sessionId,
      sendEmail: true,
    });
  }

  return {
    id: String(report._id),
    sessionId: String(report.sessionId),
    summary: report.summary,
    strengths: report.strengths,
    weaknesses: report.weaknesses,
    nextFocus: report.nextFocus,
    homeworkSuggestion: report.homeworkSuggestion,
    skillRatings: report.skillRatings,
    engagementRating: report.engagementRating,
    vocabItems: report.vocabItems,
    goalOutcomes: report.goalOutcomes,
    submittedAt: report.submittedAt,
    dueAt: report.dueAt,
    submittedOnTime: report.submittedOnTime,
    progressUpdate,
  };
}

export async function getSessionReport(
  sessionId: string,
  actor: { id: string; role: UserRole },
) {
  const session = await Session.findById(sessionId).select('studentId teacherId').lean();
  if (!session) throw new AppError(404, 'NOT_FOUND', 'Session not found');
  assertSessionAccess(session, actor);

  const [report, review] = await Promise.all([
    SessionReport.findOne({ sessionId }).lean(),
    SessionReview.findOne({ sessionId }).lean(),
  ]);

  return { report, review };
}

export async function submitSessionReview(
  sessionId: string,
  input: CreateSessionReviewInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  if (actor.role !== 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Only the student of the session can submit a review');
  }

  const session = await Session.findById(sessionId).lean();
  if (!session) throw new AppError(404, 'NOT_FOUND', 'Session not found');
  if (String(session.studentId) !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied to review another student session');
  }
  if (session.status !== 'completed') {
    throw new AppError(409, 'INVALID_STATE', 'Reviews are accepted only for completed sessions');
  }

  const existing = await SessionReview.exists({ sessionId });
  if (existing) {
    throw new AppError(409, 'ALREADY_REVIEWED', 'You have already reviewed this session');
  }

  const policies = await getBookingPolicies();
  const now = new Date();
  const endedAt = session.endedAt ?? session.endAt;
  const daysElapsed = (now.getTime() - endedAt.getTime()) / 86_400_000;
  if (daysElapsed > policies.reviewWindowDays) {
    throw new AppError(
      400,
      'REVIEW_WINDOW_EXPIRED',
      `Session reviews must be submitted within ${policies.reviewWindowDays} days`,
    );
  }

  const review = await SessionReview.create({
    sessionId,
    studentId: session.studentId,
    teacherId: session.teacherId,
    rating: input.rating,
    comment: input.comment,
    tags: input.tags,
    submittedAt: now,
  });

  // Recompute teacher aggregate rating directly from reviews collection
  const agg = await SessionReview.aggregate<{ avg: number; count: number }>([
    { $match: { teacherId: new mongoose.Types.ObjectId(String(session.teacherId)) } },
    { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  const ratingAvg = agg[0] ? Number(agg[0].avg.toFixed(2)) : input.rating;
  const reviewsCount = agg[0]?.count ?? 1;

  await TeacherProfile.updateOne(
    { userId: session.teacherId },
    { $set: { ratingAvg, reviewsCount } },
  );

  if (input.rating <= policies.lowRatingAlertThreshold) {
    await createQualityAlertIdempotent({
      type: 'low_rating',
      severity: 'high',
      title: `Đánh giá thấp (${input.rating}/5 sao)`,
      detail: `Học viên đánh giá ${input.rating}/5 cho buổi học ${sessionId}. Ghi chú: ${input.comment ?? 'Không có'}`,
      teacherId: String(session.teacherId),
      studentId: String(session.studentId),
      sessionId,
      dedupeKey: `alert:low_rating:${sessionId}`,
    });
  }

  await AuditLog.create({
    actorId: actor.id,
    action: 'session_review.submitted',
    entity: 'SessionReview',
    entityId: String(review._id),
    after: { sessionId, rating: input.rating, teacherRatingAvg: ratingAvg },
    ip: actor.ip,
  });

  return {
    id: String(review._id),
    rating: review.rating,
    comment: review.comment,
    tags: review.tags,
    teacherRatingAvg: ratingAvg,
    teacherReviewsCount: reviewsCount,
  };
}

export async function listStudentProgress(
  studentId: string,
  actor: { id: string; role: UserRole },
) {
  if (actor.role === 'student' && actor.id !== studentId) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied to another student progress');
  }
  if (actor.role === 'teacher') {
    const [hasEnrollment, hasSession] = await Promise.all([
      Enrollment.exists({ studentId, teacherId: actor.id }),
      Session.exists({ studentId, teacherId: actor.id }),
    ]);
    if (!hasEnrollment && !hasSession) {
      throw new AppError(403, 'FORBIDDEN', 'Teacher is not assigned to this student');
    }
  }

  const [profile, snapshots, recentReports] = await Promise.all([
    StudentProfile.findOne({ userId: studentId }).select('currentCefr placementStatus skillScores weaknesses').lean(),
    ProgressSnapshot.find({ studentId }).sort({ capturedAt: -1 }).limit(30).lean(),
    SessionReport.find({ studentId }).sort({ submittedAt: -1 }).limit(10).lean(),
  ]);

  const context = await loadLearningContext(studentId);
  const observed = measuredSkills(context);
  const hasLevel = context.evidence.some((item) => item.eligible && item.level);
  return {
    studentId,
    currentCefr: hasLevel ? profile?.currentCefr ?? null : null,
    placementStatus: profile?.placementStatus ?? (profile?.currentCefr ? 'graded' : 'not_started'),
    measuredSkills: observed,
    skillScores: Object.fromEntries(['listening', 'speaking', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation']
      .map((skill) => [skill, observed.includes(skill as typeof observed[number]) ? profile?.skillScores[skill as typeof observed[number]] ?? 0 : 0])),
    weaknesses: profile?.weaknesses ?? [],
    snapshots: snapshots.filter((snapshot) => snapshot.rawRatings && snapshot.masteryEligible !== false).reverse().map((s) => ({
      id: String(s._id),
      source: s.source,
      cefrLevel: s.assessedCefr ?? null,
      overallScore: s.overallScore,
      skillScores: s.skillScores,
      capturedAt: s.capturedAt,
    })),
    recentReports: recentReports.map((r) => ({
      id: String(r._id),
      sessionId: String(r.sessionId),
      summary: r.summary,
      vocabItems: r.vocabItems,
      submittedAt: r.submittedAt,
    })),
  };
}
