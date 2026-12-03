import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
import { SessionReport } from '../../reports/models/sessionReport.model.js';
import { ProgressSnapshot } from '../../reports/models/progressSnapshot.model.js';
import { LearningPath } from '../models/learningPath.model.js';
import { PathRevision } from '../models/pathRevision.model.js';
import { LevelAttempt } from '../models/levelAttempt.model.js';
import { applyStudentSkillUpdate } from '../../reports/services/skillMastery.helper.js';
import { proposePathRecalculation } from '../services/pathRevision.service.js';
import { Setting } from '../../settings/models/setting.model.js';
import { runSeed } from '../../../seed/run.js';
import { estimateRemaining, loadLearningContext } from '../services/learningEvidence.service.js';

describe('Evidence-backed learning roadmap integrity', () => {
  const app = createApp(); let replica: MongoMemoryReplSet;
  let studentId: string, teacherId: string, studentToken: string, teacherToken: string;
  let pathId: string;
  const headers = () => ({ Authorization: `Bearer ${teacherToken}` });
  const studentHeaders = () => ({ Authorization: `Bearer ${studentToken}` });
  const scores = { speaking: 50, listening: 50, reading: 50, writing: 50, vocabulary: 50, grammar: 50, pronunciation: 50 };
  beforeAll(async () => {
    replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replica.getUri()); await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  }, 120000);
  afterAll(async () => { await mongoose.disconnect(); await replica.stop(); });
  beforeEach(async () => {
    await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
    const [student, teacher] = await User.create([
      { email: 'evidence-learner@test.local', passwordHash: 'unused', fullName: 'Learner', role: 'student', status: 'active' },
      { email: 'evidence-coach@test.local', passwordHash: 'unused', fullName: 'Coach', role: 'teacher', status: 'active' },
    ]);
    studentId = String(student._id); teacherId = String(teacher._id);
    studentToken = jwt.sign({ role: 'student' }, env.JWT_ACCESS_SECRET, { subject: studentId });
    teacherToken = jwt.sign({ role: 'teacher' }, env.JWT_ACCESS_SECRET, { subject: teacherId });
    await StudentProfile.create({ userId: studentId, currentCefr: 'B1', goal: { goalType: 'communication', targetScore: 'B2' }, skillScores: scores });
    await Enrollment.create({ studentId, teacherId, courseId: new mongoose.Types.ObjectId(), packageId: new mongoose.Types.ObjectId(),
      status: 'active', purchasedSessions: 4, durationMinutes: 60, validityDays: 90 });
    const path = await LearningPath.create({ studentId, title: 'Personal goal', goalType: 'communication', targetCefr: 'B2',
      milestones: [{ id: 'speaking-stage', title: 'Speak with evidence', skillFocus: 'speaking', cefrTarget: 'B2',
        plannedSessions: 2, completedSessions: 0, legacyCompletedSessions: 0, status: 'in_progress' },
      { id: 'listening-stage', title: 'Listen with evidence', skillFocus: 'listening', cefrTarget: 'B2',
        plannedSessions: 3, completedSessions: 0, legacyCompletedSessions: 0, status: 'pending' }] });
    pathId = String(path._id);
  });
  async function lesson(stageId = 'speaking-stage') {
    const id = new mongoose.Types.ObjectId();
    return Session.create({ _id: id, studentId, teacherId, title: 'Observed lesson', startAt: new Date(Date.now() - 7200000),
      endAt: new Date(Date.now() - 3600000), durationMinutes: 60, status: 'completed', isActive: false,
      roomCode: `evidence-${id}`, joinUrl: 'https://example.test', learningGoals: [{ code: `stage:${stageId}`, label: 'Lesson goal' }] });
  }
  function report(id: string, score: number, status = 'achieved', stageId = 'speaking-stage') {
    return request(app).put(`/api/v1/reports/sessions/${id}`).set(headers()).send({ summary: 'Observed performance in the assigned lesson.',
      skillRatings: { speaking: score }, goalOutcomes: [{ code: `stage:${stageId}`, status, evidence: 'Answered follow-up questions and used the planned expressions.' }] });
  }
  function finish(id = 'speaking-stage', count = 2) {
    return request(app).patch(`/api/v1/learning-paths/${pathId}/milestones/${id}/progress`).set(headers()).send({ completedSessions: count, status: 'completed' });
  }
  it('does not invent an initial roadmap from default skill scores', async () => {
    await LearningPath.deleteMany({}); await StudentProfile.updateOne({ userId: studentId }, { $unset: { currentCefr: '' } });
    const response = await request(app).post('/api/v1/learning-paths/generate').set(studentHeaders()).send({});
    expect(response.status).toBe(409); expect(response.body.error.code).toBe('ASSESSMENT_REQUIRED');
    expect(await LearningPath.countDocuments()).toBe(0);
  });
  it('uses ability and all goal skills rather than the number of purchased sessions', async () => {
    await applyStudentSkillUpdate({ studentId, ratings: scores, alpha: 1, mode: 'replace', source: 'assessment',
      evidenceKey: 'verified-placement', evidenceType: 'placement', cefrOverride: 'B1', cefrAuthority: 'teacher' });
    await LearningPath.deleteMany({}); await StudentProfile.updateOne({ userId: studentId }, { $set: { goal: { goalType: 'ielts', targetScore: '7.0' } } });
    const create = () => request(app).post('/api/v1/learning-paths/generate').set(studentHeaders()).send({});
    const first = await create(); expect(first.status, JSON.stringify(first.body)).toBe(201);
    const firstBudget = first.body.data.milestones.reduce((n: number, m: { plannedSessions: number }) => n + m.plannedSessions, 0);
    expect(first.body.data.milestones.map((m: { skillFocus: string }) => m.skillFocus)).toEqual(expect.arrayContaining(['speaking', 'listening', 'reading', 'writing']));
    await LearningPath.deleteMany({}); await Enrollment.updateMany({}, { $set: { purchasedSessions: 40 } });
    const second = await create(); const nextBudget = second.body.data.milestones.reduce((n: number, m: { plannedSessions: number }) => n + m.plannedSessions, 0);
    expect(nextBudget).toBe(firstBudget); expect(nextBudget).not.toBe(40);
  });
  it('does not present a stored default CEFR or default scores as assessed ability', async () => {
    const dashboard = await request(app).get('/api/v1/dashboards/student').set(studentHeaders());
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.currentCefr).toBeNull();
    expect(dashboard.body.data.measuredSkills).toEqual([]);
    expect(Object.values(dashboard.body.data.skillScores)).toEqual(Array(7).fill(0));
    const progress = await request(app).get('/api/v1/reports/students/me/progress').set(studentHeaders());
    expect(progress.status).toBe(200);
    expect(progress.body.data.currentCefr).toBeNull();
    expect(progress.body.data.measuredSkills).toEqual([]);
    const profile = await request(app).get('/api/v1/students/me').set(studentHeaders());
    expect(profile.body.data.currentCefr).toBeNull();
    expect(profile.body.data.measuredSkills).toEqual([]);
  });
  it('refuses to insert demo fixtures into the application database', async () => {
    await expect(runSeed('mongodb://127.0.0.1:27017/webenglish')).rejects.toThrow('Demo fixtures cannot be loaded');
    expect(await User.countDocuments()).toBe(2);
  });
  it('requires stored assessment evidence even when a profile already contains a CEFR value', async () => {
    await LearningPath.deleteMany({});
    const response = await request(app).post('/api/v1/learning-paths/generate').set(studentHeaders()).send({});
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('ASSESSMENT_REQUIRED');
    expect(await LearningPath.countDocuments()).toBe(0);
  });
  it('records the first measured score without blending it with a fabricated baseline', async () => {
    await report(String((await lesson())._id), 72);
    const profile = await StudentProfile.findOne({ userId: studentId });
    expect(profile!.skillScores.speaking).toBe(72);
    expect((await ProgressSnapshot.findOne({ studentId }))!.skillScores.listening).toBe(0);
    const progress = await request(app).get('/api/v1/reports/students/me/progress').set(studentHeaders());
    expect(progress.body.data.measuredSkills).toEqual(['speaking']);
    expect(progress.body.data.skillScores.speaking).toBe(72);
    expect(progress.body.data.skillScores.listening).toBe(0);
  });
  it('does not forecast time to the goal from a single assessment', async () => {
    await applyStudentSkillUpdate({ studentId, ratings: scores, alpha: 1, source: 'assessment',
      evidenceKey: 'entry-observation', evidenceType: 'placement', cefrOverride: 'B1', cefrAuthority: 'teacher' });
    const response = await request(app).get(`/api/v1/learning-paths/monitoring/${studentId}`).set(studentHeaders());
    expect(response.status).toBe(200);
    expect(response.body.data.estimate.forecastSessions).toBeNull();
    expect(response.body.data.estimate.basis).toBe('planning_policy');
  });
  it('does not assign a new teacher a fictional five-star rating or perfect reliability', async () => {
    const response = await request(app).get(`/api/v1/quality/teachers/${teacherId}`).set(headers());
    expect(response.status).toBe(200);
    expect(response.body.data.ratingAvg).toBeNull();
    expect(response.body.data.onTimeReportRate).toBeNull();
    expect(response.body.data.teacherReliabilityRate).toBeNull();
  });
  it('allocates an initial teaching plan without assuming gains from each future lesson', async () => {
    await applyStudentSkillUpdate({ studentId, ratings: { speaking: 10, listening: 10 }, alpha: 1,
      source: 'assessment', evidenceKey: 'entry-for-planning', evidenceType: 'placement', cefrOverride: 'B1', cefrAuthority: 'teacher' });
    const context = await loadLearningContext(studentId);
    const estimate = estimateRemaining(context, 'B2', ['speaking', 'listening']);
    expect(estimate.sessions).toBe(context.policy.sessionsPerCefrStep);
    expect(estimate.forecastSessions).toBeNull();
    expect(estimate.basis).toBe('planning_policy');
  });
  it('withholds a progress forecast when one required skill is declining despite gains in another', async () => {
    const context = await loadLearningContext(studentId);
    context.evidence = [
      { id: 'latest', type: 'session_report', date: new Date(), ratings: { speaking: 90, listening: 50 }, eligible: true },
      { id: 'middle', type: 'session_report', date: new Date(Date.now() - 86400000), ratings: { speaking: 70, listening: 55 }, eligible: true },
      { id: 'first', type: 'session_report', date: new Date(Date.now() - 172800000), ratings: { speaking: 50, listening: 60 }, eligible: true },
    ];
    const estimate = estimateRemaining(context, 'B2', ['speaking', 'listening']);
    expect(estimate.gainPerLesson).toBeGreaterThan(0);
    expect(estimate.forecastSessions).toBeNull();
  });
  it('rejects invented counts and refuses completion based only on scheduled quantity', async () => {
    expect((await finish()).status).toBe(400);
    const response = await finish('speaking-stage', 0);
    expect(response.status).toBe(409); expect(response.body.error.code).toBe('MASTERY_NOT_VERIFIED');
  });
  it('requires recent skill scores and a goal outcome, then lets the teacher confirm mastery', async () => {
    const first = await lesson(); const second = await lesson();
    expect((await report(String(first._id), 82)).status).toBe(200);
    expect((await finish('speaking-stage', 1)).status).toBe(409);
    expect((await report(String(second._id), 86)).status).toBe(200);
    expect((await LearningPath.findById(pathId))!.milestones[0].status).toBe('in_progress');
    const monitor = await request(app).get(`/api/v1/learning-paths/monitoring/${studentId}`).set(headers());
    expect(monitor.body.data.stages[0].ready).toBe(true);
    expect((await finish()).status).toBe(200);
  });
  it('does not promote a stage when recent performance is weak or the goal is only partially met', async () => {
    const first = await lesson(); const second = await lesson();
    await report(String(first._id), 85); await report(String(second._id), 60, 'partial');
    expect((await finish()).status).toBe(409);
    const response = await request(app).get(`/api/v1/learning-paths/monitoring/${studentId}`).set(headers());
    expect(response.body.data.stages[0].blockers.length).toBeGreaterThan(0);
  });
  it('can use a passed teacher-graded exam bound to the current stage as corroborating evidence', async () => {
    const l = await lesson(); await report(String(l._id), 85);
    const exam = await request(app).post('/api/v1/learning-paths/final-exams').set(headers()).send({ studentId,
      title: 'Stage speaking assessment', courseTitle: 'Personal speaking course', instructions: 'Conduct an oral evaluation with the teacher.',
      targetCefr: 'B2', milestoneId: 'speaking-stage', questions: [] });
    expect(exam.status, JSON.stringify(exam.body)).toBe(201);
    const graded = await request(app).post(`/api/v1/learning-paths/final-exams/${exam.body.data.id}/grade`).set(headers()).send({
      overallScore: 85, cefrResult: 'B2', teacherEvaluation: 'The learner demonstrated the stage speaking criteria.', skillScores: { speaking: 85 } });
    expect(graded.status, JSON.stringify(graded.body)).toBe(200);
    expect((await finish('speaking-stage', 1)).status).toBe(200);
  });
  it('cannot skip an unfinished prerequisite even with two high scoring reports', async () => {
    const first = await lesson('listening-stage'); const second = await lesson('listening-stage');
    for (const l of [first, second]) await request(app).put(`/api/v1/reports/sessions/${l._id}`).set(headers()).send({ summary: 'Valid evidence of listening performance.',
      skillRatings: { listening: 90 }, goalOutcomes: [{ code: 'stage:listening-stage', status: 'achieved', evidence: 'Correctly summarized the recorded dialogue.' }] });
    expect((await finish('listening-stage', 2)).status).toBe(409);
  });
  it('corrects a past report without double-counting its EMA or lesson attendance', async () => {
    const first = await lesson(); const second = await lesson();
    await report(String(first._id), 80); await report(String(second._id), 70);
    const correction = await report(String(first._id), 60);
    expect(correction.status, JSON.stringify(correction.body)).toBe(200);
    expect((await StudentProfile.findOne({ userId: studentId }))!.skillScores.speaking).toBe(63);
    expect((await StudentProfile.findOne({ userId: studentId }))!.currentCefr).toBe('B1');
    expect(await ProgressSnapshot.countDocuments()).toBe(2);
    expect((await LearningPath.findById(pathId))!.milestones[0].completedSessions).toBe(2);
    await report(String(first._id), 60); expect(await ProgressSnapshot.countDocuments()).toBe(2);
  });
  it('does not let a perfect easy or uncalibrated quiz certify a new CEFR level', async () => {
    const created = await request(app).post('/api/v1/curriculum/homework').set(headers()).send({ studentId, title: 'Easy question',
      homeworkType: 'multiple_choice', skillFocus: 'grammar', difficultyCefr: 'A1', prompt: 'Choose the correct answer.',
      questions: [{ id: 'one', type: 'multiple_choice', prompt: 'I ___ happy.', options: ['am', 'is'], correctAnswer: 'am', maxPoints: 10 }] });
    const response = await request(app).post(`/api/v1/curriculum/homework/${created.body.data.id}/submit`).set(studentHeaders()).send({ answers: [{ questionId: 'one', answer: 'am' }] });
    expect(response.status).toBe(200); const profile = await StudentProfile.findOne({ userId: studentId });
    expect(profile!.currentCefr).toBe('B1'); expect(profile!.skillScores.grammar).toBe(0);
  });
  it('does not let a targeted lower-level test downgrade a stronger verified learner', async () => {
    await applyStudentSkillUpdate({ studentId, ratings: { grammar: 80 }, alpha: 1, mode: 'replace', source: 'assessment',
      evidenceKey: 'verified-entry', evidenceType: 'placement', cefrOverride: 'C1', cefrAuthority: 'teacher' });
    await LevelAttempt.create({ studentId, initial: true, mode: 'general', status: 'submitted', expiresAt: new Date(), submittedAt: new Date(), questions: [], result: { level: 'C1' } });
    const start = await request(app).post('/api/v1/learning-paths/level-tests/start').set(studentHeaders()).send({ mode: 'targeted', target: 'A1' });
    const attempt = await LevelAttempt.findById(start.body.data.id);
    const response = await request(app).post(`/api/v1/learning-paths/level-tests/${attempt!._id}/submit`).set(studentHeaders()).send({ answers: Object.fromEntries(attempt!.questions.map((q) => [q.id, q.correct])) });
    expect(response.status).toBe(200); expect((await StudentProfile.findOne({ userId: studentId }))!.currentCefr).toBe('C1');
    expect((await StudentProfile.findOne({ userId: studentId }))!.skillScores.grammar).toBe(80);
  });
  it('blocks a stale proposal after evidence changes instead of overwriting the newer result', async () => {
    const proposal = await proposePathRecalculation(studentId, 'review', 'Review based on entry data.');
    await applyStudentSkillUpdate({ studentId, ratings: { speaking: 85 }, alpha: 0.3, source: 'manual', evidenceKey: 'newer-observation' });
    const response = await request(app).post(`/api/v1/learning-paths/revisions/${proposal!._id}/decision`).set(headers()).send({ accepted: true });
    expect(response.status).toBe(409); expect(response.body.error.code).toBe('EVIDENCE_CHANGED');
  });
  it('warns about missing reviews and unmeasured skills while preserving approved completed stages', async () => {
    await lesson(); const response = await request(app).get(`/api/v1/learning-paths/monitoring/${studentId}`).set(studentHeaders());
    expect(response.body.data.missingReportCount).toBe(1); expect(response.body.data.estimate.unmeasuredSkills).toContain('speaking');
    expect(response.body.data.evidence).toHaveLength(0);
  });
  it('does not use expired skill observations to confirm mastery', async () => {
    for (let i = 0; i < 2; i++) {
      const l = await lesson(); await report(String(l._id), 90);
      await Session.updateOne({ _id: l._id }, { $set: { endAt: new Date(Date.now() - 100 * 86400000) } });
    }
    expect((await finish()).status).toBe(409);
  });
  it('applies configured mastery criteria rather than a UI-only threshold', async () => {
    await Setting.create({ key: 'policies.learning', value: { masteryThreshold: 90, minEvidenceForCompletion: 3 } });
    for (let i = 0; i < 2; i++) { const l = await lesson(); await report(String(l._id), 85); }
    expect((await finish()).status).toBe(409);
    const response = await request(app).get(`/api/v1/learning-paths/monitoring/${studentId}`).set(headers());
    expect(response.body.data.policy).toEqual({ masteryThreshold: 90, minEvidenceForCompletion: 3 });
  });
  it('adds a proposed follow-up after a lower reassessment without resetting completed stages', async () => {
    const path = await LearningPath.findById(pathId);
    for (const stage of path!.milestones) { stage.status = 'completed'; stage.completedSessions = stage.plannedSessions; }
    await path!.save();
    await applyStudentSkillUpdate({ studentId, ratings: { reading: 30 }, alpha: 1, mode: 'replace', source: 'assessment',
      cefrOverride: 'A2', cefrAuthority: 'diagnostic', evidenceType: 'diagnostic', evidenceKey: 'new-level-test' });
    const proposed = await proposePathRecalculation(studentId, 'level-test:new-level-test', 'The reassessment is below the existing goal.');
    expect(proposed?.status).toBe('proposed');
    const after = await LearningPath.findById(pathId);
    expect(after!.milestones[0].status).toBe('completed'); expect(after!.milestones[0].completedSessions).toBe(2);
    expect(after!.milestones[1].completedSessions).toBe(3); expect(after!.milestones[2].status).toBe('proposed');
    expect(await LearningPath.countDocuments()).toBe(1);
  });
  it('does not fabricate a desired target when a diagnosed learner has not chosen one', async () => {
    await LearningPath.deleteMany({}); await StudentProfile.updateOne({ userId: studentId }, { $set: { goal: { goalType: 'communication' } } });
    const response = await request(app).post('/api/v1/learning-paths/generate').set(studentHeaders()).send({});
    expect(response.status).toBe(409); expect(response.body.error.code).toBe('GOAL_REQUIRED');
  });
  it('keeps the official profile unchanged when an unreviewed managed placement is submitted', async () => {
    const { PlacementTest } = await import('../models/placementTest.model.js');
    const test = await PlacementTest.create({ title: 'Managed placement with a private answer', targetGoal: 'communication',
      sections: [{ id: 'reading', partNumber: 1, title: 'Reading', questions: [{ id: 'q', order: 1, prompt: 'Write the complete answer.', questionType: 'fill_in_blank', correctAnswer: 'private-apple', points: 10 }] }] });
    const response = await request(app).post('/api/v1/learning-paths/placement-submissions/confirm').set(studentHeaders()).send({ testId: String(test._id), answers: { q: 'private-apple' } });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    expect(JSON.stringify(response.body)).not.toContain('correctAnswer'); expect(JSON.stringify(response.body)).not.toContain('questionSnapshot');
    await PlacementTest.updateOne({ _id: test._id }, { $set: { 'sections.0.questions.0.correctAnswer': 'changed-answer' } });
    const historical = await request(app).get('/api/v1/learning-paths/placement-submissions/my-active').set(studentHeaders());
    expect(historical.body.data.correctCount).toBe(1); expect(JSON.stringify(historical.body)).not.toContain('correctAnswer');
    const profile = await StudentProfile.findOne({ userId: studentId });
    expect(profile!.currentCefr).toBe('B1'); expect(profile!.skillScores.speaking).toBe(50);
    expect(await ProgressSnapshot.countDocuments()).toBe(0);
  });
  it('reuses a legacy report snapshot during correction and marks its reconstructed baseline for review', async () => {
    const l = await lesson();
    await SessionReport.create({ sessionId: l._id, teacherId, studentId, summary: 'Earlier report before evidence metadata.', skillRatings: { speaking: 80 },
      submittedAt: new Date(), dueAt: new Date(), submittedOnTime: true, goalOutcomes: [{ code: 'stage:speaking-stage', status: 'achieved', evidence: 'Earlier observed dialogue.' }] });
    await ProgressSnapshot.create({ studentId, sessionId: l._id, source: 'report', cefrLevel: 'B1', overallScore: 51,
      skillScores: { ...scores, speaking: 59 }, capturedAt: new Date() });
    await StudentProfile.updateOne({ userId: studentId }, { $set: { 'skillScores.speaking': 59 } });
    expect((await report(String(l._id), 60)).status).toBe(200);
    expect(await ProgressSnapshot.countDocuments()).toBe(1);
    expect((await ProgressSnapshot.findOne())!.baselineEstimated).toBe(true);
    expect((await StudentProfile.findOne({ userId: studentId }))!.skillScores.speaking).toBe(60);
  });
});
