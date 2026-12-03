import type {
  CreateCourseExamInput,
  SubmitCourseExamInput,
  UserRole,
} from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { notifyUser } from '../../notifications/services/notification.service.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { getSmsProvider } from '../../sms/sms.provider.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { User } from '../../users/models/user.model.js';
import { Assessment, type IAssessment } from '../models/assessment.model.js';
import { assertCanAccessStudentPath } from './learningPath.service.js';
import { LearningPath } from '../models/learningPath.model.js';
import { loadLearningContext, measuredSkills } from './learningEvidence.service.js';

interface UserContactStub {
  _id: unknown;
  fullName: string;
  email: string;
  phone?: string;
}

export function sanitizeCourseExamForViewer(
  exam: IAssessment | Record<string, unknown>,
  viewerRole: UserRole,
  contacts?: Map<string, UserContactStub>,
) {
  const plain =
    'toObject' in exam && typeof exam.toObject === 'function'
      ? (exam.toObject() as Record<string, unknown>)
      : { ...exam };

  const status = String(plain.status ?? 'assigned');
  const hideAnswers = viewerRole === 'student' && status !== 'graded';
  const rawQuestions = Array.isArray(plain.examQuestions) ? plain.examQuestions : [];
  const questions = rawQuestions.map((q) => {
    const item = q as Record<string, unknown>;
    if (!hideAnswers) return item;
    return {
      id: item.id,
      prompt: item.prompt,
      options: item.options,
      maxPoints: item.maxPoints,
    };
  });

  const studentUser = contacts?.get(String(plain.studentId));
  const teacherUser = plain.teacherId ? contacts?.get(String(plain.teacherId)) : undefined;

  return {
    id: String(plain._id),
    studentId: String(plain.studentId),
    studentName: studentUser?.fullName,
    studentEmail: viewerRole === 'student' || viewerRole === 'teacher' || viewerRole === 'admin' ? studentUser?.email : undefined,
    studentPhone: studentUser?.phone,
    teacherId: plain.teacherId ? String(plain.teacherId) : undefined,
    teacherName: teacherUser?.fullName,
    enrollmentId: plain.enrollmentId ? String(plain.enrollmentId) : undefined,
    type: plain.type,
    status: plain.status,
    previousExamId: plain.previousExamId ? String(plain.previousExamId) : undefined,
    attemptNumber: plain.attemptNumber ?? 1,
    baselineSkillScores: plain.baselineSkillScores,
    baselineMeasuredSkills: plain.baselineMeasuredSkills ?? [],
    assessedSkillScores: plain.assessedSkillScores,
    nextSteps: plain.nextSteps,
    courseTitle: plain.courseTitle ?? '',
    title: plain.title ?? 'Bài kiểm tra cuối khóa',
    instructions: plain.instructions ?? '',
    targetCefr: plain.targetCefr ?? 'B2',
    passingScore: plain.passingScore ?? 70,
    dueAt: plain.dueAt,
    examQuestions: questions,
    submittedAnswers: plain.submittedAnswers ?? [],
    studentNotes: plain.studentNotes,
    speakingAudioUrl: plain.speakingAudioUrl,
    autoSuggestedScore: plain.autoSuggestedScore,
    submittedAt: plain.submittedAt,
    overallScore: plain.overallScore,
    passed: plain.passed,
    cefrResult: plain.cefrResult,
    skillScores: plain.skillScores,
    teacherEvaluation: plain.teacherEvaluation,
    gradedAt: plain.gradedAt,
    deliveryReceipts: plain.deliveryReceipts ?? [],
    createdAt: plain.createdAt,
  };
}

export async function createCourseExam(
  input: CreateCourseExamInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  if (actor.role === 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Only teachers or admins can assign course final exams');
  }

  await assertCanAccessStudentPath(input.studentId, actor);

  if (input.enrollmentId) {
    const enr = await Enrollment.findById(input.enrollmentId).lean();
    if (!enr || String(enr.studentId) !== input.studentId) {
      throw new AppError(400, 'INVALID_ENROLLMENT', 'Enrollment does not belong to target student');
    }
    if (actor.role === 'teacher' && enr.teacherId && String(enr.teacherId) !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Cannot assign exam against another teacher enrollment');
    }
  }

  const profile = await StudentProfile.findOne({ userId: input.studentId }).select('skillScores').lean();
  const path = await LearningPath.findOne({ studentId: input.studentId }).sort({ createdAt: -1, _id: -1 }).lean();
  const stage = input.milestoneId ? path?.milestones.find((m) => m.id === input.milestoneId)
    : path?.milestones.find((m) => m.status !== 'completed' && m.status !== 'rejected');
  if (input.milestoneId && (!stage || stage.status === 'proposed' || stage.status === 'rejected'))
    throw new AppError(400, 'INVALID_MILESTONE', 'Bài đánh giá phải gắn với chặng đã được duyệt của lộ trình hiện tại.');
  const created = await Assessment.create({
    baselineSkillScores: profile?.skillScores,
    baselineMeasuredSkills: measuredSkills(await loadLearningContext(input.studentId)),
    studentId: input.studentId,
    learningPathId: stage && stage.status !== 'proposed' ? path?._id : undefined,
    milestoneId: stage && stage.status !== 'proposed' ? stage.id : undefined,
    teacherId: actor.id,
    enrollmentId: input.enrollmentId,
    type: 'final',
    status: 'assigned',
    currentLevel: input.targetCefr,
    maxQuestions: input.questions.length || 1,
    askedQuestionIds: [],
    answers: [],
    courseTitle: input.courseTitle,
    title: input.title,
    instructions: input.instructions,
    targetCefr: input.targetCefr,
    passingScore: input.passingScore,
    dueAt: input.dueAt ? new Date(input.dueAt) : undefined,
    examQuestions: input.questions,
  });

  await AuditLog.create({
    actorId: actor.id,
    action: 'assessment.final_assigned',
    entity: 'Assessment',
    entityId: String(created._id),
    after: {
      studentId: input.studentId,
      courseTitle: input.courseTitle,
      title: input.title,
      passingScore: input.passingScore,
    },
    ip: actor.ip,
  });

  const [studentUser, teacherUser] = await Promise.all([
    User.findById(input.studentId).select('fullName email phone').lean(),
    User.findById(actor.id).select('fullName email phone').lean(),
  ]);

  await notifyUser({
    userId: input.studentId,
    type: 'system',
    title: `Bài kiểm tra cuối khóa mới: ${input.title}`,
    body: `Giảng viên đã giao bài test kết thúc khóa "${input.courseTitle}" (điểm đạt tối thiểu: ${input.passingScore}/100). Hãy vào mục Đầu vào & Lộ trình hoặc Bài tập để hoàn thành.`,
    dedupeKey: `final_assigned:${String(created._id)}`,
    referenceType: 'Assessment',
    referenceId: String(created._id),
    sendEmail: true,
  });

  if (studentUser?.phone) {
    await getSmsProvider().sendSms({
      to: studentUser.phone,
      body: `[WebEnglish 1-1] Giang vien da giao bai kiem tra cuoi khoa "${input.title}". Vui long dang nhap he thong de lam va nop bai.`,
      channel: 'sms',
    });
  }

  const contacts = new Map<string, UserContactStub>();
  if (studentUser) contacts.set(String(studentUser._id), studentUser);
  if (teacherUser) contacts.set(String(teacherUser._id), teacherUser);

  return sanitizeCourseExamForViewer(created, actor.role, contacts);
}

export async function listCourseExamsForActor(
  actor: { id: string; role: UserRole },
  query: { studentId?: string; status?: string },
) {
  if (query.studentId) {
    await assertCanAccessStudentPath(query.studentId, actor);
  }

  const filter: Record<string, unknown> = { type: 'final' };
  if (actor.role === 'student') {
    filter.studentId = actor.id;
  } else if (actor.role === 'teacher') {
    filter.teacherId = actor.id;
    if (query.studentId) filter.studentId = query.studentId;
  } else if (query.studentId) {
    filter.studentId = query.studentId;
  }
  if (query.status) filter.status = query.status;

  const docs = await Assessment.find(filter).sort({ createdAt: -1 }).limit(50).lean();

  const userIds = Array.from(
    new Set(
      docs
        .flatMap((d) => [String(d.studentId), d.teacherId ? String(d.teacherId) : ''])
        .filter(Boolean),
    ),
  );
  const users = await User.find({ _id: { $in: userIds } })
    .select('fullName email phone')
    .lean();
  const contacts = new Map<string, UserContactStub>(users.map((u) => [String(u._id), u]));

  return docs.map((d) => sanitizeCourseExamForViewer(d, actor.role, contacts));
}

export async function submitCourseExam(
  examId: string,
  input: SubmitCourseExamInput,
  actor: { id: string; role: UserRole },
) {
  if (actor.role !== 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Only students can submit course final exams');
  }

  const exam = await Assessment.findById(examId);
  if (!exam || exam.type !== 'final') {
    throw new AppError(404, 'NOT_FOUND', 'Course final exam not found');
  }
  if (String(exam.studentId) !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'Cannot submit another student course exam');
  }
  if (exam.status === 'graded') {
    throw new AppError(409, 'ALREADY_GRADED', 'Course exam has already been graded');
  }

  let totalPts = 0;
  let earnedPts = 0;
  for (const q of exam.examQuestions ?? []) {
    if (!q.correctAnswer) continue;
    totalPts += q.maxPoints;
    const ans = input.answers.find((a) => a.questionId === q.id);
    if (ans && ans.answer.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase()) {
      earnedPts += q.maxPoints;
    }
  }
  const autoSuggestedScore =
    totalPts > 0 ? Math.round((earnedPts / totalPts) * 100) : undefined;

  if (exam.status !== 'assigned') throw new AppError(409, 'ALREADY_SUBMITTED', 'Course exam has already been submitted');
  if (exam.dueAt && exam.dueAt < new Date()) throw new AppError(409, 'EXAM_EXPIRED', 'Contact the teacher to extend the deadline');
  const answerIds = input.answers.map((answer) => answer.questionId);
  if (new Set(answerIds).size !== answerIds.length || answerIds.some((id) => !exam.examQuestions?.some((q) => q.id === id))) {
    throw new AppError(400, 'INVALID_ANSWERS', 'Each answer must reference a unique question from this exam');
  }
  exam.submittedAnswers = input.answers;
  exam.studentNotes = input.studentNotes;
  exam.speakingAudioUrl = input.speakingAudioUrl;
  exam.autoSuggestedScore = autoSuggestedScore;
  exam.status = 'submitted';
  exam.submittedAt = new Date();
  const saved = await Assessment.findOneAndUpdate({ _id: exam._id, status: 'assigned' }, { $set: {
    submittedAnswers: exam.submittedAnswers, studentNotes: exam.studentNotes,
    speakingAudioUrl: exam.speakingAudioUrl, autoSuggestedScore: exam.autoSuggestedScore,
    status: 'submitted', submittedAt: exam.submittedAt,
  } }, { new: true });
  if (!saved) throw new AppError(409, 'ALREADY_SUBMITTED', 'Course exam has already been submitted or graded');

  if (exam.teacherId) {
    await notifyUser({
      userId: String(exam.teacherId),
      type: 'system',
      title: `Học viên đã nộp bài test cuối khóa: ${exam.title ?? ''}`,
      body: 'Vui lòng chấm điểm, xét Pass/Fail và trả kết quả về Email/SĐT cho học viên.',
      dedupeKey: `final_submitted:${String(exam._id)}`,
      referenceType: 'Assessment',
      referenceId: String(exam._id),
      sendEmail: true,
    });
  }

  return sanitizeCourseExamForViewer(saved, actor.role);
}

