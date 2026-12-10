import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../../app.js';
import { env } from '../../../config/env.js';
import { User } from '../../users/models/user.model.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { Session } from '../../sessions/models/session.model.js';
import { SessionLedger } from '../../ledger/models/sessionLedger.model.js';
import { ProgressSnapshot } from '../../reports/models/progressSnapshot.model.js';
import { Setting } from '../../settings/models/setting.model.js';
import { Notification } from '../../notifications/models/notification.model.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { mockMailProvider } from '../../mail/mail.provider.js';
import { mockSmsProvider } from '../../sms/sms.provider.js';
import { Assessment } from '../models/assessment.model.js';
import { PlacementTest } from '../models/placementTest.model.js';
import { PlacementSubmission } from '../models/placementSubmission.model.js';
import { LearningPath } from '../models/learningPath.model.js';
import { buildPersonalizedMilestones, nextCefr } from '../services/personalization.helper.js';

const scores = { listening: 65, speaking: 40, reading: 55, writing: 25, vocabulary: 55, grammar: 60, pronunciation: 60 };
interface Actor { id: string; token: string }

describe('Customer learning journey and official assessment integrity', () => {
  const app = createApp();
  let replica: MongoMemoryReplSet;
  let student: Actor;
  let teacher: Actor;
  let outsider: Actor;
  let admin: Actor;

  async function actor(role: 'student' | 'teacher' | 'admin', name: string): Promise<Actor> {
    const user = await User.create({ fullName: name, email: `${name}@test.local`, passwordHash: 'test-fixture',
      role, status: 'active', emailVerifiedAt: new Date(), phone: '+84912345678' });
    return { id: String(user._id), token: jwt.sign({ role }, env.JWT_ACCESS_SECRET, { subject: String(user._id), expiresIn: '15m' }) };
  }
  const auth = (user: Actor) => `Bearer ${user.token}`;
  beforeAll(async () => {
    replica = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(replica.getUri());
    await Promise.all([Assessment.init(), LearningPath.init(), Notification.init(), PlacementTest.init(), PlacementSubmission.init()]);
  });
  afterAll(async () => { await mongoose.disconnect(); await replica.stop(); });
  beforeEach(async () => {
    vi.restoreAllMocks();
    mockMailProvider.clearOutbox(); mockSmsProvider.clearOutbox();
    for (const model of [User, StudentProfile, Enrollment, Session, SessionLedger, ProgressSnapshot, Setting,
      Notification, AuditLog, Assessment, PlacementTest, PlacementSubmission, LearningPath]) {
      await model.collection.deleteMany({});
    }
    [student, teacher, outsider, admin] = await Promise.all([
      actor('student', 'learner'), actor('teacher', 'coach'), actor('teacher', 'outsider'), actor('admin', 'admin'),
    ]);
    await StudentProfile.create({ userId: student.id, currentCefr: 'B1', skillScores: scores, goal: { goalType: 'ielts', targetScore: 'B2' } });
    await Enrollment.create({ studentId: student.id, teacherId: teacher.id, courseId: new mongoose.Types.ObjectId(),
      packageId: new mongoose.Types.ObjectId(), status: 'active', purchasedSessions: 12, durationMinutes: 45, validityDays: 90 });
  });

  async function placement() {
    const test = await PlacementTest.create({ title: 'Verified placement', targetGoal: 'ielts', sections: [{
      id: 'section', partNumber: 1, title: 'Writing', questions: [{ id: 'q1', order: 1,
        prompt: 'Write your response', correctAnswer: 'private-answer' }],
    }] });
    const submission = await PlacementSubmission.create({ testId: test._id, testTitle: test.title,
      studentId: student.id, studentName: 'Learner', studentEmail: 'learner@test.local',
      status: 'assigned', assignedTeacherId: teacher.id, targetGoal: 'ielts' });
    return { test, submission };
  }
  async function exam() {
    const response = await request(app).post('/api/v1/learning-paths/final-exams')
      .set('Authorization', auth(teacher)).send({ studentId: student.id, courseTitle: 'English Core',
        title: 'Final assessment', instructions: 'Complete the writing task and oral assessment.',
        passingScore: 70, questions: [{ id: 'q1', prompt: 'Describe your learning progress', maxPoints: 100 }] });
    expect(response.status).toBe(201);
    return response.body.data.id as string;
  }
  async function submit(examId: string) {
    const response = await request(app).post(`/api/v1/learning-paths/final-exams/${examId}/submit`)
      .set('Authorization', auth(student)).send({ answers: [{ questionId: 'q1', answer: 'My response' }] });
    expect(response.status).toBe(200);
  }
  const grade = { overallScore: 80, cefrResult: 'B2', teacherEvaluation: 'Progress verified against the course objectives.',
    skillScores: { speaking: 70 }, nextSteps: 'Continue speaking practice twice a week.' };

  it('allocates the exact session budget, respects weaknesses and never downgrades C2', () => {
    for (const totalSessions of [4, 7, 12, 24, 60]) {
      const milestones = buildPersonalizedMilestones({ scores, goal: 'ielts', currentCefr: 'B1', targetCefr: 'B2', totalSessions });
      expect(milestones.reduce((sum, item) => sum + item.plannedSessions, 0)).toBe(totalSessions);
      expect(milestones.every((item) => item.status === 'proposed' && item.plannedSessions > 0)).toBe(true);
      expect(milestones[0].skillFocus).toBe('writing');
    }
    expect(nextCefr('C2')).toBe('C2');
  });

  it('hides placement answers and blocks an unassigned teacher from grading', async () => {
    const { test, submission } = await placement();
    for (const url of ['/api/v1/learning-paths/placement-tests', `/api/v1/learning-paths/placement-tests/${test.id}`]) {
      const response = await request(app).get(url);
      expect(response.status).toBe(200);
      expect(JSON.stringify(response.body)).not.toContain('private-answer');
      expect(JSON.stringify(response.body)).not.toContain('correctAnswer');
    }
    const response = await request(app).post(`/api/v1/learning-paths/placement-submissions/${submission.id}/grade`)
      .set('Authorization', auth(outsider)).send({ overallScore: 50, cefrLevel: 'B1', skillScores: scores, teacherFeedback: 'Detailed feedback' });
    expect(response.status).toBe(403);
    expect(await LearningPath.countDocuments()).toBe(0);
  });

  it('grades placement atomically once and leaves the personalized path awaiting teacher approval', async () => {
    const { submission } = await placement();
    const send = () => request(app).post(`/api/v1/learning-paths/placement-submissions/${submission.id}/grade`)
      .set('Authorization', auth(teacher)).send({ overallScore: 50, cefrLevel: 'B1', skillScores: scores,
        teacherFeedback: 'Improve writing and speaking before moving forward.', recommendedSessionsCount: 24, sessionsPerWeek: 3 });
    const responses = await Promise.all([send(), send()]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await ProgressSnapshot.countDocuments({ studentId: student.id })).toBe(1);
    const path = await LearningPath.findOne({ studentId: student.id });
    expect(path?.milestones.every((milestone) => milestone.status === 'proposed')).toBe(true);
    expect(path?.milestones.reduce((sum, milestone) => sum + milestone.plannedSessions, 0)).toBe(24);
    const journey = await request(app).get('/api/v1/learning-paths/journey/me').set('Authorization', auth(student));
    expect(journey.body.data.stage).toBe(1);
    const selfApprove = await request(app).post(`/api/v1/learning-paths/${path!.id}/milestones/${path!.milestones[0].id}/decision`)
      .set('Authorization', auth(student)).send({ decision: 'accepted' });
    expect(selfApprove.status).toBe(403);
  });

  it.each([false, true])('approves an existing same-goal path in place and preserves completed work (has progress: %s)', async (hasProgress) => {
    const { submission } = await placement();
    const milestones = buildPersonalizedMilestones({ scores, goal: 'ielts', currentCefr: 'B1', targetCefr: 'B2', totalSessions: 12 });
    const completedId = milestones[0].id;
    if (hasProgress) {
      milestones[0].status = 'completed';
      milestones[0].completedSessions = 2;
    }
    const existing = await LearningPath.create({ studentId: student.id, goalType: 'ielts', targetCefr: 'B2', title: 'IELTS development plan', milestones });
    const response = await request(app).post(`/api/v1/learning-paths/placement-submissions/${submission.id}/grade`)
      .set('Authorization', auth(teacher)).send({ overallScore: 50, cefrLevel: 'B1', skillScores: scores,
        teacherFeedback: 'Prioritize clear paragraphs and supporting examples.', targetCefr: 'B2', recommendedSessionsCount: 12, approveLearningPath: true });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(await LearningPath.countDocuments()).toBe(1);
    const reviewed = await LearningPath.findById(existing._id).lean();
    expect(reviewed?.milestones.map(item => item.id)).toEqual(milestones.map(item => item.id));
    expect(reviewed?.milestones.some(item => item.status === 'proposed')).toBe(false);
    expect(reviewed?.milestones.some(item => item.status === 'in_progress')).toBe(true);
    expect(String(reviewed?.assignedTeacherId)).toBe(teacher.id);
    expect(String(reviewed?.placementSubmissionId)).toBe(submission.id);
    if (hasProgress) expect(reviewed?.milestones.find(item => item.id === completedId)).toMatchObject({ status: 'completed', completedSessions: 2 });
    else {
      expect(reviewed?.basis).toMatchObject({ entryCefr: 'B1', estimatedSessions: 12 });
      expect(reviewed?.milestones[0].title).toMatch(/^Chặng 1:/);
    }
  });

  it('edits a teacher plan while preserving learning history and the evidence gate for completion', async () => {
    const milestones = buildPersonalizedMilestones({ scores, goal: 'ielts', currentCefr: 'B1', targetCefr: 'B2', totalSessions: 12 });
    milestones[0].status = 'completed';
    milestones[0].completedSessions = 1;
    const path = await LearningPath.create({ studentId: student.id, goalType: 'ielts', targetCefr: 'B2', title: 'Reviewed IELTS plan', milestones });
    const update = (items: typeof milestones, user = teacher) => request(app)
      .put(`/api/v1/learning-paths/${path.id}/plan`).set('Authorization', auth(user)).send({ milestones: items, notifyStudent: false });
    expect((await update(milestones, outsider)).status).toBe(403);
    expect((await update(milestones, student)).status).toBe(403);
    expect((await update(milestones.slice(1))).body.error.code).toBe('LEARNING_HISTORY_REQUIRED');
    const forged = milestones.map((item, index) => index === 1 ? { ...item, status: 'completed' as const } : item);
    expect((await update(forged)).body.error.code).toBe('EVIDENCE_REQUIRED');
    expect((await update([milestones[0], milestones[0]])).body.error.code).toBe('DUPLICATE_MILESTONE');
    const adjusted = milestones.map((item, index) => index === 1 ? { ...item, plannedSessions: item.plannedSessions + 1 } : item);
    const response = await update(adjusted);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    const saved = await LearningPath.findById(path._id).lean();
    expect(saved?.milestones[0]).toMatchObject({ id: milestones[0].id, status: 'completed', completedSessions: 1 });
    expect(saved?.milestones[1].plannedSessions).toBe(adjusted[1].plannedSessions);
    expect(await AuditLog.countDocuments({ action: 'learning_path.plan_updated' })).toBe(1);
    expect(await ProgressSnapshot.countDocuments()).toBe(0);
  });

  it('stores browser diagnostics without overwriting the official profile or snapshots', async () => {
    const response = await request(app).post('/api/v1/learning-paths/placement/sync-guest').set('Authorization', auth(student))
      .send({ cefrResult: 'C2', overallScore: 100, skillScores: { speaking: 100 } });
    expect(response.status).toBe(200);
    expect(response.body.data.requiresTeacherReview).toBe(true);
    expect((await StudentProfile.findOne({ userId: student.id }))?.skillScores.speaking).toBe(40);
    expect(await ProgressSnapshot.countDocuments()).toBe(0);
  });

  it('lets students update learning goals but prevents self-awarding official skill scores', async () => {
    const denied = await request(app).patch('/api/v1/students/me').set('Authorization', auth(student))
      .send({ currentCefr: 'C2', skillScores: { speaking: 100 } });
    expect(denied.status).toBe(403);
    const allowed = await request(app).patch('/api/v1/students/me').set('Authorization', auth(student))
      .send({ goal: { goalType: 'business', targetScore: 'Present confidently at work' } });
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.goal.goalType).toBe('business');
    expect(allowed.body.data.skillScores.speaking).toBe(0);
  });

  it('rejects premature or inconsistent grading and updates only actually assessed skills once', async () => {
    const id = await exam();
    const premature = await request(app).post(`/api/v1/learning-paths/final-exams/${id}/grade`).set('Authorization', auth(teacher)).send(grade);
    expect(premature.status).toBe(409);
    await submit(id);
    const inconsistent = await request(app).post(`/api/v1/learning-paths/final-exams/${id}/grade`).set('Authorization', auth(teacher))
      .send({ ...grade, passed: false });
    expect(inconsistent.status).toBe(400);
    const send = () => request(app).post(`/api/v1/learning-paths/final-exams/${id}/grade`).set('Authorization', auth(teacher)).send(grade);
    const responses = await Promise.all([send(), send()]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const profile = await StudentProfile.findOne({ userId: student.id });
    expect(profile?.skillScores.speaking).toBe(70);
    expect(profile?.skillScores.reading).toBe(0);
    expect(await ProgressSnapshot.countDocuments()).toBe(1);
    const result = await request(app).get(`/api/v1/learning-paths/final-exams/${id}/result.csv`).set('Authorization', auth(student));
    expect(result.status).toBe(200);
    expect(result.text).toContain('PASS');
    expect(result.text).toContain('"Ch\u01b0a c\u00f3","70",""');
    const blocked = await request(app).get(`/api/v1/learning-paths/final-exams/${id}/result.csv`).set('Authorization', auth(outsider));
    expect(blocked.status).toBe(403);
  });

  it('publishes an explicitly assessed writing result without inventing an overall exam CEFR level', async () => {
    const id = await exam();
    await Assessment.updateOne({ _id: id }, { $unset: { targetCefr: '' } });
    await LearningPath.create({ studentId: student.id, title: 'Writing development plan', goalType: 'ielts', targetCefr: 'B2', milestones: [] });
    await submit(id);
    const graded = await request(app).post(`/api/v1/learning-paths/final-exams/${id}/grade`).set('Authorization', auth(teacher)).send({
      overallScore: 65, teacherEvaluation: 'The response communicates the main idea, but the learner needs more accurate tense control.',
      skillScores: { writing: 65 }, nextSteps: 'Rewrite the response using past tense and supporting examples.',
      notifyEmail: false, notifySms: false,
    });
    expect(graded.status).toBe(200);
    expect(graded.body.data.status).toBe('graded');
    expect(graded.body.data.cefrResult).toBeUndefined();
    const stored = await Assessment.findById(id).lean();
    expect(stored?.assessedSkillScores).toEqual({ writing: 65 });
    expect(stored?.cefrResult).toBeUndefined();
    const notification = await Notification.findOne({ dedupeKey: `final_graded:${id}` }).lean();
    expect(notification?.body).toContain('Chưa đánh giá CEFR tổng thể');
    expect(notification?.body).not.toContain('undefined');
    const path = await LearningPath.findOne({ studentId: student.id }).lean();
    expect(path?.milestones[0]).toMatchObject({ cefrTarget: 'B2', skillFocus: 'writing', status: 'proposed' });
  });

  it('accepts only one concurrent exam submission and rejects answers for another exam', async () => {
    const id = await exam();
    const invalid = await request(app).post(`/api/v1/learning-paths/final-exams/${id}/submit`)
      .set('Authorization', auth(student)).send({ answers: [{ questionId: 'other-exam-question', answer: 'Injected response' }] });
    expect(invalid.status).toBe(400);
    const send = () => request(app).post(`/api/v1/learning-paths/final-exams/${id}/submit`)
      .set('Authorization', auth(student)).send({ answers: [{ questionId: 'q1', answer: 'My response' }] });
    const responses = await Promise.all([send(), send()]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  });

  it('proposes remedial learning without adding credits and creates only one retake per failed attempt', async () => {
    await LearningPath.create({ studentId: student.id, title: 'Core track', goalType: 'ielts', targetCefr: 'B2', milestones: [] });
    const id = await exam(); await submit(id);
    await Setting.create({ key: 'policies.learning', value: { remedialSessions: 3 } });
    const response = await request(app).post(`/api/v1/learning-paths/final-exams/${id}/grade`).set('Authorization', auth(teacher))
      .send({ ...grade, overallScore: 50, skillScores: { writing: 40 }, nextSteps: 'Complete the writing consolidation plan before retrying.' });
    expect(response.status).toBe(200);
    expect(response.body.data.passed).toBe(false);
    const path = await LearningPath.findOne({ studentId: student.id });
    expect(path?.milestones[0]).toMatchObject({ status: 'proposed', skillFocus: 'writing', plannedSessions: 3 });
    expect(await SessionLedger.countDocuments()).toBe(0);
    const payload = { title: 'New writing retake', instructions: 'Complete this new writing assessment.',
      questions: [{ id: 'q2', prompt: 'Write about a different topic', maxPoints: 100 }] };
    const send = () => request(app).post(`/api/v1/learning-paths/final-exams/${id}/retake`).set('Authorization', auth(teacher)).send(payload);
    const responses = await Promise.all([send(), send()]);
    expect(responses.every((item) => item.status === 201)).toBe(true);
    expect(responses[0].body.data.id).toBe(responses[1].body.data.id);
    expect(responses[0].body.data.attemptNumber).toBe(2);
    expect(await Assessment.countDocuments({ previousExamId: id })).toBe(1);
    expect((await Assessment.findById(id))?.status).toBe('graded');
    const blocked = await request(app).post(`/api/v1/learning-paths/final-exams/${id}/retake`).set('Authorization', auth(student)).send(payload);
    expect(blocked.status).toBe(403);
  });

  it('keeps a grade when email fails and retries only failed channels without changing scores', async () => {
    const id = await exam(); await submit(id);
    mockMailProvider.clearOutbox(); mockSmsProvider.clearOutbox();
    vi.spyOn(mockMailProvider, 'sendMail').mockResolvedValueOnce({ delivered: false, provider: 'mock' });
    const response = await request(app).post(`/api/v1/learning-paths/final-exams/${id}/grade`).set('Authorization', auth(teacher)).send(grade);
    expect(response.status).toBe(200);
    expect(response.body.data.deliveryReceipts.some((receipt: { status: string }) => receipt.status === 'failed')).toBe(true);
    const smsCount = mockSmsProvider.getOutbox().length;
    const retried = await request(app).post(`/api/v1/learning-paths/final-exams/${id}/retry-delivery`).set('Authorization', auth(teacher));
    expect(retried.status).toBe(200);
    expect(mockMailProvider.getOutbox()).toHaveLength(1);
    expect(mockSmsProvider.getOutbox()).toHaveLength(smsCount);
    expect(await ProgressSnapshot.countDocuments()).toBe(1);
    expect((await Assessment.findById(id))?.deliveryReceipts?.every((receipt) => receipt.status !== 'failed')).toBe(true);
    const blocked = await request(app).post(`/api/v1/learning-paths/final-exams/${id}/retry-delivery`).set('Authorization', auth(outsider));
    expect(blocked.status).toBe(403);
    expect((await request(app).post(`/api/v1/learning-paths/final-exams/${id}/retry-delivery`).set('Authorization', auth(admin))).status).toBe(200);
  });

  it('keeps active learners on stage 3 while sessions or balance remain and scopes final exams to the current enrollment', async () => {
    await StudentProfile.updateOne({ userId: student.id }, { placementStatus: 'graded' });
    const milestones = buildPersonalizedMilestones({ scores, goal: 'ielts', currentCefr: 'B1', targetCefr: 'B2', totalSessions: 12 });
    milestones[0].status = 'in_progress';
    await LearningPath.create({ studentId: student.id, goalType: 'ielts', targetCefr: 'B2', title: 'Active path', milestones });

    const firstEnrollment = await Enrollment.findOne({ studentId: student.id });
    expect(firstEnrollment).toBeTruthy();

    const upcomingSession = await Session.create({
      studentId: student.id,
      teacherId: teacher.id,
      enrollmentId: firstEnrollment!._id,
      title: 'Speaking Practice 1-1',
      startAt: new Date(Date.now() + 3_600_000),
      endAt: new Date(Date.now() + 7_200_000),
      durationMinutes: 45,
      status: 'scheduled',
      isActive: true,
      roomCode: 'room-journey-1',
      joinUrl: 'https://meet.jit.si/room-journey-1',
    });

    const examId = await exam();

    // 1. Active enrollment + upcoming session + assigned final exam -> stays on stage 3 (Học & luyện tập)
    let res = await request(app).get('/api/v1/learning-paths/journey/me').set('Authorization', auth(student));
    expect(res.status).toBe(200);
    expect(res.body.data.stage).toBe(3);

    // Also stays on stage 3 when no upcoming session exists but positive balance remains
    await Session.updateOne({ _id: upcomingSession._id }, { status: 'completed', isActive: false });
    const credit = await SessionLedger.create({
      studentId: student.id,
      enrollmentId: firstEnrollment!._id,
      type: 'purchase',
      delta: 2,
      reason: 'Remaining package credits',
    });
    res = await request(app).get('/api/v1/learning-paths/journey/me').set('Authorization', auth(student));
    expect(res.status).toBe(200);
    expect(res.body.data.stage).toBe(3);

    // 2. Once no upcoming sessions remain and balance <= 0 -> moves to stage 4 (Đánh giá cuối khóa)
    await SessionLedger.deleteOne({ _id: credit._id });
    res = await request(app).get('/api/v1/learning-paths/journey/me').set('Authorization', auth(student));
    expect(res.status).toBe(200);
    expect(res.body.data.stage).toBe(4);

    // 3. Submit -> stage 4 (Chờ giáo viên đánh giá cuối khóa); grade PASS -> stage 5
    await submit(examId);
    res = await request(app).get('/api/v1/learning-paths/journey/me').set('Authorization', auth(student));
    expect(res.status).toBe(200);
    expect(res.body.data.stage).toBe(4);
    expect(res.body.data.title).toBe('Chờ giáo viên đánh giá cuối khóa');

    const gradeRes = await request(app).post(`/api/v1/learning-paths/final-exams/${examId}/grade`)
      .set('Authorization', auth(teacher)).send({ ...grade, notifyEmail: false, notifySms: false });
    expect(gradeRes.status).toBe(200);
    res = await request(app).get('/api/v1/learning-paths/journey/me').set('Authorization', auth(student));
    expect(res.status).toBe(200);
    expect(res.body.data.stage).toBe(5);

    // 4. Newer active enrollment with positive balance ignores older enrollment's final exam -> stage 3
    await Enrollment.updateOne({ _id: firstEnrollment!._id }, { status: 'completed' });
    const newerEnrollment = await Enrollment.create({
      studentId: student.id,
      teacherId: teacher.id,
      courseId: new mongoose.Types.ObjectId(),
      packageId: new mongoose.Types.ObjectId(),
      status: 'active',
      purchasedSessions: 12,
      durationMinutes: 45,
      validityDays: 90,
      createdAt: new Date(Date.now() + 10_000),
    });
    await SessionLedger.create({
      studentId: student.id,
      enrollmentId: newerEnrollment._id,
      type: 'purchase',
      delta: 12,
      reason: 'New package purchase',
    });
    res = await request(app).get('/api/v1/learning-paths/journey/me').set('Authorization', auth(student));
    expect(res.status).toBe(200);
    expect(res.body.data.stage).toBe(3);

    // 5. Updating goal while enrolled creates a proposed path, but active learners stay on stage 3 instead of regressing to stage 1
    await LearningPath.create({
      studentId: student.id,
      title: 'Updated IELTS target plan',
      goalType: 'ielts',
      targetCefr: 'C1',
      createdAt: new Date(Date.now() + 20_000),
      milestones: buildPersonalizedMilestones({
        scores,
        goal: 'ielts',
        currentCefr: 'B1',
        targetCefr: 'C1',
        totalSessions: 12,
      }),
    });
    res = await request(app).get('/api/v1/learning-paths/journey/me').set('Authorization', auth(student));
    expect(res.status).toBe(200);
    expect(res.body.data.stage).toBe(3);
  });
});
