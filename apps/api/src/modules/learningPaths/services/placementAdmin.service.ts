import { withTransaction } from '../../../config/db.js';
import { TeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import mongoose from 'mongoose';
import type {
  AssignPlacementSubmissionInput,
  CefrLevel,
  ConfirmPlacementSubmissionInput,
  CreatePlacementTestInput,
  UpdatePlacementTestInput,
  UserRole,
} from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import { emitToUser } from '../../../realtime/bus.js';
import { notifyUser } from '../../notifications/services/notification.service.js';
import { Session } from '../../sessions/models/session.model.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { User } from '../../users/models/user.model.js';
import { PlacementSubmission } from '../models/placementSubmission.model.js';
import { PlacementTest, type IPlacementSection } from '../models/placementTest.model.js';

export function calculateAutoIeltsScore(
  sections?: IPlacementSection[],
  answers: Record<string, string> = {},
) {
  if (!sections || sections.length === 0) {
    return {
      totalQuestions: 0,
      correctCount: 0,
      band: 1.0,
      cefr: 'A1' as CefrLevel,
      skillScores: {} as Partial<Record<'listening' | 'reading', number>>,
    };
  }

  let totalQuestions = 0;
  let correctCount = 0;
  const skillCounts: Record<string, { total: number; correct: number }> = {
    listening: { total: 0, correct: 0 },
    reading: { total: 0, correct: 0 },
  };

  for (const section of sections) {
    const isListening =
      (section.title + ' ' + (section.audioUrl || '')).toLowerCase().includes('listen') ||
      Boolean(section.audioUrl);
    const skillKey = isListening ? 'listening' : 'reading';

    for (const q of section.questions) {
      if (!q.correctAnswer?.trim() || !['multiple_choice', 'fill_in_blank'].includes(q.questionType)) continue;
      totalQuestions++;
      skillCounts[skillKey].total++;

      const studentAns = (answers[q.id] || '').trim().toLowerCase();
      const correctAns = (q.correctAnswer || '').trim().toLowerCase();

      let isCorrect = false;
      if (studentAns && correctAns) {
        if (studentAns === correctAns) {
          isCorrect = true;
        } else if (/^[a-f]$/.test(correctAns) && studentAns.startsWith(`${correctAns}. `)) {
          isCorrect = true;
        } else if (/^[a-f]$/.test(studentAns) && correctAns.startsWith(`${studentAns}. `)) {
          isCorrect = true;
        }
      }

      if (isCorrect) {
        correctCount++;
        skillCounts[skillKey].correct++;
      }
    }
  }

  const normalized = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 40) : 0;
  let band = 1.0;
  if (normalized >= 39) band = 9.0;
  else if (normalized >= 37) band = 8.5;
  else if (normalized >= 35) band = 8.0;
  else if (normalized >= 33) band = 7.5;
  else if (normalized >= 30) band = 7.0;
  else if (normalized >= 27) band = 6.5;
  else if (normalized >= 23) band = 6.0;
  else if (normalized >= 19) band = 5.5;
  else if (normalized >= 15) band = 5.0;
  else if (normalized >= 13) band = 4.5;
  else if (normalized >= 10) band = 4.0;
  else if (normalized >= 8) band = 3.5;
  else if (normalized >= 6) band = 3.0;
  else if (normalized >= 4) band = 2.5;
  else if (normalized >= 1) band = 2.0;

  let cefr: CefrLevel = 'A1';
  if (band >= 8.5) cefr = 'C2';
  else if (band >= 7.0) cefr = 'C1';
  else if (band >= 5.5) cefr = 'B2';
  else if (band >= 4.0) cefr = 'B1';
  else if (band >= 3.0) cefr = 'A2';

  const baseRate = totalQuestions > 0 ? correctCount / totalQuestions : 0;
  const listRate =
    skillCounts.listening.total > 0
      ? skillCounts.listening.correct / skillCounts.listening.total
      : baseRate;
  const readRate =
    skillCounts.reading.total > 0
      ? skillCounts.reading.correct / skillCounts.reading.total
      : baseRate;

  const toScore = (rate: number) => Math.min(100, Math.max(15, Math.round(15 + rate * 80)));

  const skillScores: Partial<Record<'listening' | 'reading', number>> = {};
  if (skillCounts.listening.total) skillScores.listening = toScore(listRate);
  if (skillCounts.reading.total) skillScores.reading = toScore(readRate);

  return { totalQuestions, correctCount, band, cefr, skillScores };
}

export async function listPlacementTests(targetGoal?: string) {
  const query: Record<string, unknown> = { isActive: true };
  if (targetGoal && targetGoal !== 'all') {
    query.$or = [{ targetGoal }, { targetGoal: 'all' }];
  }
  return PlacementTest.find(query).select('-sections.questions.correctAnswer').sort({ createdAt: -1 }).lean();
}

export async function listAllPlacementTestsForAdmin() {
  return PlacementTest.find().sort({ createdAt: -1 }).lean();
}

export async function getPlacementTestById(id: string) {
  const test = await PlacementTest.findOne({ _id: id, isActive: true }).select('-sections.questions.correctAnswer').lean();
  if (!test) throw new AppError(404, 'NOT_FOUND', 'Placement test not found');
  return test;
}

export async function createPlacementTest(
  input: CreatePlacementTestInput,
  adminId: string,
) {
  const created = await PlacementTest.create({
    ...input,
    createdBy: new mongoose.Types.ObjectId(adminId),
  });
  return created;
}

export async function updatePlacementTest(
  id: string,
  input: UpdatePlacementTestInput,
) {
  const updated = await PlacementTest.findByIdAndUpdate(
    id,
    { $set: input },
    { new: true },
  );
  if (!updated) {
    throw new AppError(404, 'NOT_FOUND', 'Placement test not found');
  }
  return updated;
}

export async function deletePlacementTest(id: string) {
  const deleted = await PlacementTest.findByIdAndDelete(id);
  if (!deleted) {
    throw new AppError(404, 'NOT_FOUND', 'Placement test not found');
  }
  return { success: true };
}

export async function confirmPlacementSubmission(
  input: ConfirmPlacementSubmissionInput,
  studentUser: { id: string; fullName: string; email: string; phone?: string },
) {
  const test = await PlacementTest.findById(input.testId);
  if (!test) {
    throw new AppError(404, 'NOT_FOUND', 'Placement test not found');
  }

  if (!test.isActive) throw new AppError(404, 'NOT_FOUND', 'Placement test is inactive');
  if (await PlacementSubmission.exists({ studentId: studentUser.id, testId: test._id, status: 'graded' })) {
    throw new AppError(409, 'ALREADY_GRADED', 'This placement has already been graded');
  }
  const existingSubmission = await PlacementSubmission.findOne({
    studentId: studentUser.id,
    testId: test._id,
    status: { $in: ['submitted', 'assigned'] },
  });

  const autoScore = calculateAutoIeltsScore(test.sections, input.answers);

  let submission;
  if (existingSubmission) {
    throw new AppError(409, 'ALREADY_SUBMITTED', 'Placement has already been submitted; contact the academic team to request another attempt');
  } else {
    submission = await PlacementSubmission.create({
      testId: test._id,
      testTitle: test.title,
      studentId: new mongoose.Types.ObjectId(studentUser.id),
      studentName: studentUser.fullName,
      studentEmail: studentUser.email,
      studentPhone: studentUser.phone,
      targetGoal: input.targetGoal ?? test.targetGoal ?? 'other',
      paperLink: test.paperLink,
      googleFormLink: test.googleFormLink,
      answers: input.answers ?? {},
      antiCheatFlags: input.antiCheatFlags ?? {},
      submissionNote: input.submissionNote,
      googleFormResponseEmail: input.googleFormResponseEmail,
      status: 'submitted',
      overallScore: autoScore.band,
      cefrLevel: autoScore.cefr,
      skillScores: autoScore.skillScores,
      questionSnapshot: test.sections,
      submittedAt: new Date(),
    });
  }

  await StudentProfile.updateOne(
    { userId: studentUser.id },
    {
      $set: {
        placementStatus: 'submitted',
      },
    },
  );

  // Notify student
  await notifyUser({
    userId: studentUser.id,
    type: 'system',
    title: 'Đã hoàn thành bài kiểm tra đầu vào IELTS',
    body: `Đã nhận bài làm. Phần câu hỏi khách quan có ${autoScore.correctCount}/${autoScore.totalQuestions} câu đúng. Giáo viên sẽ đánh giá các kỹ năng và xác nhận trình độ trước khi lập lộ trình.`,
    sendEmail: true,
  });

  // Notify all Admins
  const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
  for (const admin of admins) {
    await notifyUser({
      userId: String(admin._id),
      type: 'system',
      title: `Bài kiểm tra đầu vào cần đánh giá: ${studentUser.fullName}`,
      body: `Học viên ${studentUser.fullName} đã nộp bài "${test.title}". Phần khách quan đúng ${autoScore.correctCount}/${autoScore.totalQuestions} câu; cần giáo viên xác nhận năng lực và tư vấn lộ trình.`,
    });
  }

  emitToUser(studentUser.id, 'placement:submitted', { submissionId: String(submission._id) });

  const saved = await PlacementSubmission.findById(submission._id).lean();
  const autoScorePercent =
    autoScore.totalQuestions > 0
      ? Math.round((autoScore.correctCount / autoScore.totalQuestions) * 100)
      : 0;
  const strengths: string[] = [];
  const weaknesses: string[] = [];
  if (autoScorePercent >= 70) {
    strengths.push(`Nền tảng đọc hiểu & ngữ pháp tốt (${autoScore.correctCount}/${autoScore.totalQuestions} câu đúng)`);
  } else if (autoScorePercent >= 45) {
    strengths.push('Nắm được các cấu trúc câu cơ bản thông dụng');
    weaknesses.push('Cần củng cố ngữ pháp nâng cao và vốn từ vựng theo chủ đề');
  } else {
    strengths.push('Đã hoàn thành đủ bài kiểm tra đánh giá đầu vào');
    weaknesses.push('Cần xây dựng lại nền tảng ngữ pháp & từ vựng từ gốc');
  }
  weaknesses.push('Kỹ năng Nói & Phát âm cần đánh giá trực tiếp trong buổi học thử 1-1');

  const recommendedSessions = autoScorePercent >= 70 ? 12 : autoScorePercent >= 45 ? 18 : 24;
  return {
    ...(saved ?? {}),
    instantDiagnostic: {
      autoScorePercent,
      correctCount: autoScore.correctCount,
      totalQuestions: autoScore.totalQuestions,
      estimatedCefr: autoScore.cefr,
      estimatedBand: autoScore.band,
      strengths,
      weaknesses,
      recommendedTrack: input.targetGoal ?? test.targetGoal ?? 'ielts',
      recommendedSessions,
      aiNote: `Kết quả sơ bộ đạt ${autoScorePercent}% (${autoScore.correctCount}/${autoScore.totalQuestions} câu đúng, ước tính CEFR ${autoScore.cefr}). Bạn nên đặt 1 buổi học thử 1-1 để giảng viên kiểm tra thêm Nói & Phát âm và chốt lộ trình ${recommendedSessions} buổi.`,
    },
  };
}

export async function listPlacementSubmissions(
  actor: { id: string; role: UserRole },
  filter?: { status?: string },
) {
  const query: Record<string, unknown> = {};
  if (filter?.status) {
    query.status = filter.status;
  }

  if (actor.role === 'student') {
    query.studentId = actor.id;
  } else if (actor.role === 'teacher') {
    // Teacher sees submissions where they are assigned, OR submissions of students who have booked a session with this teacher
    const bookedStudentIds = await Session.find({ teacherId: actor.id }).distinct('studentId');
    query.$or = [
      { assignedTeacherId: actor.id },
      { studentId: { $in: bookedStudentIds } },
    ];
  }
  // Admin sees all

  const submissions = await PlacementSubmission.find(query).select(actor.role === 'student' ? '-questionSnapshot' : '+questionSnapshot').sort({ submittedAt: -1 }).lean();
  if (actor.role === 'student') return submissions;
  const tests = await PlacementTest.find({ _id: { $in: submissions.map((item) => item.testId) } })
    .select('sections').lean();
  const testMap = new Map(tests.map((test) => [String(test._id), test]));
  return submissions.map((submission) => {
    const test = testMap.get(String(submission.testId));
    const { questionSnapshot, ...publicSubmission } = submission;
    const sections = questionSnapshot ?? test?.sections;
    const autoScore = calculateAutoIeltsScore(sections, submission.answers);
    const gradingQuestions = sections?.flatMap((section) =>
      section.questions.map((question) => ({
        id: question.id,
        prompt: question.prompt,
        correctAnswer: question.correctAnswer,
        points: question.points,
      }))) ?? [];

    const isGraded = submission.status === 'graded';
    return {
      ...publicSubmission,
      overallScore: isGraded ? (submission.overallScore ?? autoScore.band) : autoScore.band,
      cefrLevel: isGraded ? (submission.cefrLevel ?? autoScore.cefr) : autoScore.cefr,
      autoBand: autoScore.band,
      autoCefr: autoScore.cefr,
      correctCount: autoScore.correctCount,
      totalQuestions: autoScore.totalQuestions,
      skillScores: isGraded ? submission.skillScores : autoScore.skillScores,
      gradingQuestions,
    };
  });
}

export async function getStudentActivePlacementSubmission(studentId: string) {
  const sub = await PlacementSubmission.findOne({ studentId }).select('+questionSnapshot').sort({ submittedAt: -1 }).lean();
  if (!sub) return null;
  const test = await PlacementTest.findById(sub.testId).select('sections').lean();
  const { questionSnapshot, ...publicSubmission } = sub;
  const autoScore = calculateAutoIeltsScore(questionSnapshot ?? test?.sections, sub.answers);
  const isGraded = sub.status === 'graded';
  return {
    ...publicSubmission,
    overallScore: isGraded ? (sub.overallScore ?? autoScore.band) : autoScore.band,
    cefrLevel: isGraded ? (sub.cefrLevel ?? autoScore.cefr) : autoScore.cefr,
    autoBand: autoScore.band,
    autoCefr: autoScore.cefr,
    correctCount: autoScore.correctCount,
    totalQuestions: autoScore.totalQuestions,
  };
}

export async function assignPlacementSubmission(
  id: string,
  input: AssignPlacementSubmissionInput,
  adminUser: { id: string; fullName: string },
) {
  const { submission, teacher } = await withTransaction(async session => {
  const submission = await PlacementSubmission.findById(id).session(session);
  if (!submission) {
    throw new AppError(404, 'NOT_FOUND', 'Placement submission not found');
  }

  if (submission.status === 'graded') throw new AppError(409, 'ALREADY_GRADED', 'Cannot reassign a graded placement');
  const teacher = await User.findOne({ _id: input.teacherId, role: 'teacher', status: 'active' }).session(session);
  if (!teacher) {
    throw new AppError(404, 'NOT_FOUND', 'Teacher not found');
  }

  const profile = await TeacherProfile.findOne({ userId: teacher._id }).session(session).lean();
  if (profile?.reviewRequired && profile.reviewStatus !== 'approved') throw new AppError(409, 'TEACHER_NOT_APPROVED', 'Giáo viên cần được duyệt chuyên môn trước khi phân công chấm.');

  submission.assignedTeacherId = new mongoose.Types.ObjectId(teacher.id);
  submission.assignedTeacherName = teacher.fullName;
  submission.assignedBy = new mongoose.Types.ObjectId(adminUser.id);
  submission.assignedAt = new Date();
  submission.status = 'assigned';
  await submission.save({ session });

  await StudentProfile.updateOne(
    { userId: submission.studentId },
    { $set: { placementStatus: 'assigned' } },
    { session: session ?? undefined },
  );

  await new AuditLog({ actorId: adminUser.id, action: 'placement.assigned', entity: 'PlacementSubmission', entityId: id, after: { teacherId: input.teacherId } }).save({ session });
  return { submission, teacher };
  });
  // Notify Teacher
  await notifyUser({
    userId: String(teacher._id),
    type: 'system',
    title: `Phân công chấm bài đầu vào: ${submission.studentName}`,
    body: `Admin ${adminUser.fullName} đã phân công bạn chấm bài kiểm tra đầu vào của học viên ${submission.studentName}.`,
    sendEmail: true,
  });

  emitToUser(String(teacher._id), 'placement:assigned', { submissionId: String(submission._id) });
  emitToUser(String(submission.studentId), 'placement:assigned', {
    submissionId: String(submission._id),
    teacherName: teacher.fullName,
  });

  return submission;
}

