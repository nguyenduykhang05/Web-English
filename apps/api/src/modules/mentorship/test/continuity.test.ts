import { applyStudentSkillUpdate } from '../../reports/services/skillMastery.helper.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../../app.js';
import { env } from '../../../config/env.js';
import { User } from '../../users/models/user.model.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { TeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { SessionLedger } from '../../ledger/models/sessionLedger.model.js';
import { Session } from '../../sessions/models/session.model.js';
import { LearningPath } from '../../learningPaths/models/learningPath.model.js';
import { PathRevision } from '../../learningPaths/models/pathRevision.model.js';
import { LevelAttempt } from '../../learningPaths/models/levelAttempt.model.js';
import { ProgressSnapshot } from '../../reports/models/progressSnapshot.model.js';
import { DiagnosticQuestion } from '../../learningPaths/models/diagnosticQuestion.model.js';
import { TeacherApplication } from '../../teachers/models/teacherApplication.model.js';
import { Homework } from '../../curriculum/models/homework.model.js';
import { runEndedSessionsJob, runNoShowSweeperJob } from '../../../jobs/sessionJobs.js';
import { getEnrollmentBalance } from '../../ledger/services/ledger.service.js';
import { LessonRequest } from '../models/lessonRequest.model.js';
import { proposePathRecalculation } from '../../learningPaths/services/pathRevision.service.js';
import { PlacementSubmission } from '../../learningPaths/models/placementSubmission.model.js';

interface Actor { id: string; token: string }
describe('Transferred teaching workflows: approvals, credits and retained learning progress', () => {
  const app = createApp(); let replica: MongoMemoryReplSet;
  let student: Actor, teacher: Actor, outsider: Actor, admin: Actor; let enrollmentId: string;
  const auth = (actor: Actor) => `Bearer ${actor.token}`;
  const future = () => new Date(Date.now() + 3 * 86400000).toISOString();
  async function actor(role: 'student' | 'teacher' | 'admin', name: string) {
    const user = await User.create({ fullName: name, email: `${name}@test.local`, role, status: 'active',
      passwordHash: '$2b$08$fixture-not-used-for-login', emailVerifiedAt: new Date() });
    return { id: String(user._id), token: jwt.sign({ role }, env.JWT_ACCESS_SECRET, { subject: String(user._id), expiresIn: '15m' }) };
  }
  beforeAll(async () => {
    env.MAIL_PROVIDER = 'mock'; env.SMS_PROVIDER = 'mock';
    replica = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(replica.getUri());
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  });
  afterAll(async () => { await mongoose.disconnect(); await replica?.stop(); });
  beforeEach(async () => {
    await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
    [student, teacher, outsider, admin] = await Promise.all([actor('student', 'learner'), actor('teacher', 'coach'), actor('teacher', 'outsider'), actor('admin', 'manager')]);
    await StudentProfile.create({ userId: student.id, currentCefr: 'A2', goal: { goalType: 'communication', targetScore: 'B2' } });
    await TeacherProfile.create({ userId: teacher.id, maxStudents: 10, weeklyAvailability:
      Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, startTime: '00:00', endTime: '23:59' })) });
    const enrollment = await Enrollment.create({ studentId: student.id, teacherId: teacher.id,
      courseId: new mongoose.Types.ObjectId(), packageId: new mongoose.Types.ObjectId(), status: 'active', purchasedSessions: 8,
      durationMinutes: 60, validityDays: 90, expiresAt: new Date(Date.now() + 90 * 86400000) });
    enrollmentId = String(enrollment._id);
    await SessionLedger.create({ studentId: student.id, enrollmentId, type: 'purchase', delta: 8, reason: 'Test purchase' });
    await LearningPath.create({ studentId: student.id, title: 'Retained objective', goalType: 'communication', targetCefr: 'B2', milestones: [
      { id: 'done', title: 'Completed stage', cefrTarget: 'A2', skillFocus: 'grammar', plannedSessions: 2, completedSessions: 2, status: 'completed' },
      { id: 'working', title: 'Current stage', cefrTarget: 'B2', skillFocus: 'speaking', plannedSessions: 6, completedSessions: 2, status: 'in_progress' },
    ] });
  });
  async function startRequest() {
    const res = await request(app).post('/api/v1/lesson-requests').set('Authorization', auth(student))
      .send({ enrollmentId, action: 'start', startAt: future(), durationMinutes: 60 });
    expect(res.status, JSON.stringify(res.body)).toBe(201); return res.body.data._id as string;
  }
  async function accept(id: string) {
    return request(app).post(`/api/v1/lesson-requests/${id}/decision`).set('Authorization', auth(teacher)).send({ accepted: true });
  }
  it('creates no lesson or debit before approval, then accepts once under concurrent clicks', async () => {
    const id = await startRequest();
    expect(await Session.countDocuments()).toBe(0); expect(await getEnrollmentBalance(enrollmentId)).toBe(8);
    const forbidden = await request(app).post(`/api/v1/lesson-requests/${id}/decision`).set('Authorization', auth(outsider)).send({ accepted: true });
    expect(forbidden.status).toBe(403);
    const responses = await Promise.all([accept(id), accept(id)]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await Session.countDocuments()).toBe(1); expect(await getEnrollmentBalance(enrollmentId)).toBe(7);
    expect((await Session.findOne())?.learningGoals.length).toBeGreaterThan(0);
    const lists = await Promise.all([student, teacher].map((a) => request(app).get('/api/v1/sessions').set('Authorization', auth(a))));
    expect(lists.every((r) => r.body.data.items.length === 1)).toBe(true);
  });
  it('rechecks conflicts at approval and leaves a failed request retryable without debit', async () => {
    const id = await startRequest(); const pending = await LessonRequest.findById(id);
    await Session.create({ studentId: student.id, teacherId: teacher.id, title: 'Conflict', startAt: pending!.startAt,
      endAt: new Date(pending!.startAt.getTime() + 3600000), durationMinutes: 60, roomCode: 'conflict', joinUrl: 'https://example.test' });
    expect((await accept(id)).status).toBe(409);
    expect((await LessonRequest.findById(id))?.status).toBe('pending');
    expect(await getEnrollmentBalance(enrollmentId)).toBe(8);
  });
  it('continues a completed lesson once and skips the next week on pause', async () => {
    const started = Math.floor((Date.now() - 86400000) / 60000) * 60000;
    const source = await Session.create({ studentId: student.id, teacherId: teacher.id, enrollmentId, title: 'Ended lesson',
      status: 'completed', isActive: false, startAt: new Date(started), endAt: new Date(started + 3600000),
      durationMinutes: 60, roomCode: 'ended', joinUrl: 'https://example.test' });
    const body = { enrollmentId, sourceSessionId: String(source._id), action: 'pause' };
    const r = await request(app).post('/api/v1/lesson-requests').set('Authorization', auth(student)).send(body);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const next = await Session.findOne({ isActive: true });
    expect(next!.startAt.getTime() - source.startAt.getTime()).toBe(14 * 86400000);
    expect((await request(app).post('/api/v1/lesson-requests').set('Authorization', auth(student)).send(body)).status).toBe(409);
    expect(await getEnrollmentBalance(enrollmentId)).toBe(7);
  });
  it('cancels an unapproved request without affecting balance', async () => {
    const id = await startRequest();
    expect((await request(app).post(`/api/v1/lesson-requests/${id}/cancel`).set('Authorization', auth(student))).status).toBe(200);
    expect((await accept(id)).status).toBe(409); expect(await getEnrollmentBalance(enrollmentId)).toBe(8);
  });
  it('keeps the original booking until a change is approved and does not debit twice', async () => {
    const id = await startRequest(); expect((await accept(id)).status).toBe(200);
    const original = await Session.findOne();
    const requested = await request(app).post('/api/v1/lesson-requests').set('Authorization', auth(student)).send({
      enrollmentId, sourceSessionId: String(original!._id), action: 'reschedule', startAt: new Date(Date.now() + 5 * 86400000).toISOString(),
    });
    expect(requested.status, JSON.stringify(requested.body)).toBe(201);
    expect((await Session.findById(original!._id))?.status).toBe('scheduled');
    expect(await Session.countDocuments()).toBe(1);
    expect((await accept(requested.body.data._id)).status).toBe(200);
    expect((await Session.findById(original!._id))?.status).toBe('rescheduled');
    expect(await Session.countDocuments({ isActive: true })).toBe(1);
    expect(await getEnrollmentBalance(enrollmentId)).toBe(7);
  });
  it('enforces the 60–120 minute bound on partnership lessons', async () => {
    for (const durationMinutes of [30, 45, 121, 180]) {
      const r = await request(app).post('/api/v1/lesson-requests').set('Authorization', auth(student)).send({
        enrollmentId, action: 'start', startAt: future(), durationMinutes,
      });
      expect(r.status).toBe(400);
    }
    expect(await SessionLedger.countDocuments()).toBe(1);
  });
  it('can restart a cancelled first lesson after a previously approved reschedule', async () => {
    expect((await accept(await startRequest())).status).toBe(200);
    const original = await Session.findOne();
    const changed = await request(app).post('/api/v1/lesson-requests').set('Authorization', auth(student)).send({
      enrollmentId, action: 'reschedule', sourceSessionId: String(original!._id), startAt: new Date(Date.now() + 5 * 86400000).toISOString(),
    });
    expect((await accept(changed.body.data._id)).status).toBe(200);
    const replacement = await Session.findOne({ isActive: true });
    expect((await request(app).post(`/api/v1/sessions/${replacement!._id}/cancel`).set('Authorization', auth(student)).send({})).status).toBe(200);
    expect(await getEnrollmentBalance(enrollmentId)).toBe(8);
    expect((await LessonRequest.findOne({ action: 'start' }))?.sessionId?.toString()).toBe(String(replacement!._id));
    expect((await accept(await startRequest())).status).toBe(200);
    expect(await Session.countDocuments({ isActive: true })).toBe(1); expect(await getEnrollmentBalance(enrollmentId)).toBe(7);
  });
  it('auto-ends attended lessons once without a second ledger debit', async () => {
    const ended = new Date(Date.now() - 60000);
    await Session.create({ studentId: student.id, teacherId: teacher.id, enrollmentId, title: 'Attended', status: 'in_progress',
      startAt: new Date(ended.getTime() - 3600000), endAt: ended, durationMinutes: 60,
      teacherJoinedAt: new Date(ended.getTime() - 3500000), studentJoinedAt: new Date(ended.getTime() - 3400000), roomCode: 'attended', joinUrl: 'https://example.test' });
    expect((await runEndedSessionsJob()).processed).toBe(1); expect((await runEndedSessionsJob()).processed).toBe(0);
    expect((await Session.findOne())?.status).toBe('completed'); expect(await getEnrollmentBalance(enrollmentId)).toBe(8);
  });
  it('does not mark an absent student as having completed a lesson', async () => {
    await Session.create({ studentId: student.id, teacherId: teacher.id, title: 'Absent', startAt: new Date(Date.now() - 7200000),
      endAt: new Date(Date.now() - 3600000), durationMinutes: 60, teacherJoinedAt: new Date(Date.now() - 7100000), roomCode: 'absent', joinUrl: 'https://example.test' });
    expect((await runEndedSessionsJob()).processed).toBe(0); await runNoShowSweeperJob();
    expect((await Session.findOne())?.status).toBe('no_show_student');
  });
  it('locks 30 questions, hides keys, rejects partial answers and preserves completed stages', async () => {
    const started = await request(app).post('/api/v1/learning-paths/level-tests/start').set('Authorization', auth(student)).send({ mode: 'general' });
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    expect(started.body.data.questions).toHaveLength(30);
    expect(JSON.stringify(started.body.data)).not.toContain('"correct"');
    const id = started.body.data.id;
    expect((await request(app).post(`/api/v1/learning-paths/level-tests/${id}/submit`).set('Authorization', auth(student)).send({ answers: {} })).status).toBe(400);
    const locked = await LevelAttempt.findById(id);
    const answers = Object.fromEntries(locked!.questions.map((q) => [q.id, q.correct]));
    const submit = () => request(app).post(`/api/v1/learning-paths/level-tests/${id}/submit`).set('Authorization', auth(student)).send({ answers });
    expect((await submit()).status).toBe(200); expect((await submit()).status).toBe(409);
    const revision = await PathRevision.findOne(); expect(revision?.status).toBe('proposed');
    const reviewed = await request(app).post(`/api/v1/learning-paths/revisions/${revision!._id}/decision`).set('Authorization', auth(teacher)).send({ accepted: true });
    expect(reviewed.status, JSON.stringify(reviewed.body)).toBe(200);
    const path = await LearningPath.findOne(); expect(path!.milestones[0].completedSessions).toBe(2); expect(path!.milestones[0].status).toBe('completed');
    expect(path!.milestones[1].completedSessions).toBe(2);
    expect(await ProgressSnapshot.countDocuments()).toBe(1);
    const next = await request(app).post('/api/v1/learning-paths/level-tests/start').set('Authorization', auth(student)).send({ mode: 'targeted', target: 'IELTS 6.5' });
    expect(next.body.data.initial).toBe(false); expect(next.body.data.questions).toHaveLength(15);
  });
  it('keeps a question snapshot when admin edits the bank', async () => {
    const start = await request(app).post('/api/v1/learning-paths/level-tests/start').set('Authorization', auth(student)).send({});
    const attempt = await LevelAttempt.findById(start.body.data.id); const question = attempt!.questions[0];
    await DiagnosticQuestion.updateOne({ id: question.id }, { $set: { prompt: 'Changed later', correct: 0 } });
    expect((await LevelAttempt.findById(attempt!._id))!.questions[0].prompt).toBe(question.prompt);
  });
  it('creates the first proposed roadmap after a new learner completes the initial diagnostic', async () => {
    await LearningPath.deleteMany({ studentId: student.id });
    const start = await request(app).post('/api/v1/learning-paths/level-tests/start').set('Authorization', auth(student)).send({});
    const attempt = await LevelAttempt.findById(start.body.data.id);
    const answers = Object.fromEntries(attempt!.questions.map((q) => [q.id, q.correct]));
    const result = await request(app).post(`/api/v1/learning-paths/level-tests/${attempt!._id}/submit`).set('Authorization', auth(student)).send({ answers });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    const path = await LearningPath.findOne({ studentId: student.id });
    expect(path?.targetCefr).toBe('B2'); expect(path?.milestones.length).toBeGreaterThan(0);
    expect(path?.milestones.every((m) => m.status === 'proposed')).toBe(true);
  });
  it('does not repeat questions in consecutive general tests while unseen questions remain', async () => {
    const start = () => request(app).post('/api/v1/learning-paths/level-tests/start').set('Authorization', auth(student)).send({ mode: 'general' });
    const first = await start(); const attempt = await LevelAttempt.findById(first.body.data.id);
    const answers = Object.fromEntries(attempt!.questions.map((q) => [q.id, q.correct]));
    expect((await request(app).post(`/api/v1/learning-paths/level-tests/${attempt!._id}/submit`).set('Authorization', auth(student)).send({ answers })).status).toBe(200);
    const next = await start(); const used = new Set(attempt!.questions.map((q) => q.id));
    expect(next.body.data.questions.filter((q: { id: string }) => used.has(q.id))).toHaveLength(0);
  });
  it('creates a new roadmap when the score objective changes within the same CEFR band, then keeps it on a repeated save', async () => {
    await applyStudentSkillUpdate({ studentId: student.id, ratings: { speaking: 50 }, alpha: 1, mode: 'replace', source: 'manual', cefrOverride: 'B1', evidenceKey: 'verified-entry', cefrAuthority: 'teacher' });
    await StudentProfile.updateOne({ userId: student.id }, { $set: { goal: { goalType: 'ielts', targetScore: '6.0' } } });
    await LearningPath.updateOne({ studentId: student.id }, { $set: { goalType: 'ielts', targetCefr: 'B2' } });
    const save = () => request(app).patch('/api/v1/students/me').set('Authorization', auth(student)).send({ goal: { goalType: 'ielts', targetScore: '6.5' } });
    expect((await save()).status).toBe(200); expect(await LearningPath.countDocuments()).toBe(2);
    expect((await save()).status).toBe(200); expect(await LearningPath.countDocuments()).toBe(2);
    expect((await LearningPath.findOne().sort({ createdAt: 1 }))?.milestones[0].status).toBe('completed');
  });
  it('supersedes older pending estimates so they cannot overwrite a newer assessment', async () => {
    const first = await proposePathRecalculation(student.id, 'older-evidence', 'Earlier observation');
    await StudentProfile.updateOne({ userId: student.id }, { $set: { currentCefr: 'B2' } });
    const second = await proposePathRecalculation(student.id, 'newer-evidence', 'Latest observation');
    expect((await PathRevision.findById(first!._id))?.status).toBe('superseded');
    expect(second?.status).toBe('proposed');
    expect((await request(app).post(`/api/v1/learning-paths/revisions/${first!._id}/decision`).set('Authorization', auth(teacher)).send({ accepted: true })).status).toBe(409);
    expect((await request(app).post(`/api/v1/learning-paths/revisions/${second!._id}/decision`).set('Authorization', auth(teacher)).send({ accepted: true })).status).toBe(200);
  });
  it('preserves an existing objective and its completed stages when a formal reassessment changes the current level', async () => {
    const before = await LearningPath.findOne();
    const submission = await PlacementSubmission.create({ testId: new mongoose.Types.ObjectId(), testTitle: 'Formal reassessment',
      studentId: student.id, studentName: 'Learner', studentEmail: 'learner@test.local', targetGoal: 'communication', status: 'assigned', assignedTeacherId: teacher.id });
    const scores = { speaking: 80, listening: 80, reading: 80, writing: 80, vocabulary: 80, grammar: 80, pronunciation: 80 };
    const response = await request(app).post(`/api/v1/learning-paths/placement-submissions/${submission._id}/grade`).set('Authorization', auth(teacher))
      .send({ overallScore: 80, cefrLevel: 'C1', skillScores: scores, teacherFeedback: 'Progress demonstrated in the reassessment.' });
    expect(response.status, JSON.stringify(response.body)).toBe(200); expect(await LearningPath.countDocuments()).toBe(1);
    const after = await LearningPath.findOne(); expect(String(after!._id)).toBe(String(before!._id));
    expect(after!.targetCefr).toBe('B2'); expect(after!.milestones[0].status).toBe('completed');
  });
  it('auto-grades a complete quiz, protects answers and cannot double-update skills', async () => {
    const create = await request(app).post('/api/v1/curriculum/homework').set('Authorization', auth(teacher)).send({
      studentId: student.id, title: 'Objective quiz', homeworkType: 'multiple_choice', skillFocus: 'grammar', prompt: 'Choose the correct answer',
      questions: [{ id: 'q1', type: 'multiple_choice', prompt: 'I ___ happy.', options: ['am', 'is'], correctAnswer: 'am', maxPoints: 10 }], maxScore: 100 });
    expect(create.status, JSON.stringify(create.body)).toBe(201); const id = create.body.data.id;
    const list = await request(app).get('/api/v1/curriculum/homework').set('Authorization', auth(student));
    expect(list.body.data[0].questions[0].correctAnswer).toBeUndefined();
    const submit = () => request(app).post(`/api/v1/curriculum/homework/${id}/submit`).set('Authorization', auth(student)).send({ answers: [{ questionId: 'q1', answer: 'am' }] });
    const results = await Promise.all([submit(), submit()]); expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await Homework.findById(id))?.score).toBe(100); expect(await ProgressSnapshot.countDocuments()).toBe(1);
  });
  it('requires goal-by-goal evidence and proposes changes without resetting the path', async () => {
    const session = await Session.create({ studentId: student.id, teacherId: teacher.id, title: 'Evaluated', status: 'completed', isActive: false,
      startAt: new Date(Date.now() - 7200000), endAt: new Date(Date.now() - 3600000), durationMinutes: 60, roomCode: 'eval', joinUrl: 'https://example.test',
      learningGoals: [{ code: 'conversation', label: 'Thực hành hội thoại công việc' }] });
    const send = (body: object) => request(app).put(`/api/v1/reports/sessions/${session._id}`).set('Authorization', auth(teacher)).send(body);
    expect((await send({ summary: 'Valid lesson report' })).status).toBe(400);
    const body = { summary: 'Learner improved their introductions', skillRatings: { speaking: 70 }, engagementRating: 4,
      goalOutcomes: [{ code: 'conversation', status: 'partial', evidence: 'Introduced themselves but needed prompts.' }] };
    expect((await send(body)).status).toBe(200); expect((await send(body)).status).toBe(200);
    const saved = await request(app).get(`/api/v1/reports/sessions/${session._id}`).set('Authorization', auth(student));
    expect(saved.body.data.report.engagementRating).toBe(4);
    expect(await ProgressSnapshot.countDocuments()).toBe(1); expect(await PathRevision.countDocuments()).toBe(1);
  });
  it('moves only teacher applications to review history, applying credentials after approval', async () => {
    const profile = { bio: 'Experienced English teacher with practical learning methods.', education: 'Bachelor of English', experienceYears: 3,
      certifications: ['TESOL'], specialties: ['communication'], cefrLevels: ['A2', 'B1'] };
    expect((await request(app).post('/api/v1/teachers/applications').set('Authorization', auth(admin)).send(profile)).status).toBe(403);
    const response = await request(app).post('/api/v1/teachers/applications').set('Authorization', auth(teacher)).send(profile);
    expect(response.status).toBe(201); expect((await TeacherProfile.findOne({ userId: teacher.id }))?.bio).toBe('');
    const id = response.body.data._id;
    expect((await request(app).post(`/api/v1/teachers/applications/${id}/decision`).set('Authorization', auth(admin)).send({ accepted: true })).status).toBe(200);
    expect((await TeacherProfile.findOne({ userId: teacher.id }))?.bio).toBe(profile.bio);
    expect(await TeacherApplication.countDocuments({ status: 'pending' })).toBe(0);
    expect(await TeacherApplication.countDocuments({ status: 'approved' })).toBe(1);
  });
  it('counts a taught roadmap session once when its goal evaluation is submitted', async () => {
    const session = await Session.create({ studentId: student.id, teacherId: teacher.id, enrollmentId,
      title: 'Observed stage practice', status: 'completed', isActive: false,
      startAt: new Date(Date.now() - 7200000), endAt: new Date(Date.now() - 3600000), durationMinutes: 60,
      roomCode: 'stage-practice', joinUrl: 'https://example.test', learningGoals: [{ code: 'stage:working', label: 'Current stage' }] });
    const submit = () => request(app).put(`/api/v1/reports/sessions/${session._id}`).set('Authorization', auth(teacher))
      .send({ summary: 'The learner practiced the current roadmap objective.', goalOutcomes: [{ code: 'stage:working', status: 'partial', evidence: 'Introduced a topic using the planned vocabulary.' }] });
    expect((await submit()).status).toBe(200); expect((await submit()).status).toBe(200);
    const path = await LearningPath.findOne(); expect(path!.milestones[1].completedSessions).toBe(3);
    expect(path!.milestones[0].completedSessions).toBe(2); expect(await getEnrollmentBalance(enrollmentId)).toBe(8);
  });
});
