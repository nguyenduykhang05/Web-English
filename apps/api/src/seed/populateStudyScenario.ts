import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import type { SkillKey } from '@webenglish/shared';

// Explicitly invoked local data preparation; never part of application startup.
// A private clock reconstructs the scenario chronologically without changing
// the Windows clock, another process or any real external provider.
if (!process.argv.includes('--apply'))
  throw new Error('Pass --apply to populate the local study scenario.');
if (process.env.NODE_ENV === 'production')
  throw new Error('This scenario is only for local development.');
process.env.NODE_ENV = 'development';
process.env.MAIL_PROVIDER = 'mock';
process.env.SMS_PROVIDER = 'mock';
process.env.AI_PROVIDER = 'mock';
process.env.PAYMENT_PROVIDER = 'manual_bank_transfer';
process.env.API_RATE_LIMIT_MAX = '100000';

const NativeDate = Date;
const realNow = NativeDate.now.bind(NativeDate);
let scenarioClock: number | undefined;
globalThis.Date = new Proxy(NativeDate, {
  construct(target, args, newTarget) {
    return Reflect.construct(target, args.length ? args : [scenarioClock ?? realNow()], newTarget);
  },
  get(target, property, receiver) {
    return property === 'now'
      ? () => scenarioClock ?? realNow()
      : Reflect.get(target, property, receiver);
  },
});

try {
  const { env } = await import('../config/env.js');
  const address = new URL(env.MONGODB_URI);
  if (!['127.0.0.1', 'localhost'].includes(address.hostname) || address.pathname !== '/webenglish')
    throw new Error('This operation is restricted to the local webenglish database.');
  const { connectMongo } = await import('../config/db.js');
  await connectMongo(env.MONGODB_URI);
  const { createApp } = await import('../app.js');
  const { User } = await import('../modules/users/models/user.model.js');
  const { Setting } = await import('../modules/settings/models/setting.model.js');
  const { Session } = await import('../modules/sessions/models/session.model.js');
  const { Homework } = await import('../modules/curriculum/models/homework.model.js');
  const { LearningPath } = await import('../modules/learningPaths/models/learningPath.model.js');
  const { SessionLedger } = await import('../modules/ledger/models/sessionLedger.model.js');
  const { Enrollment } = await import('../modules/enrollments/models/enrollment.model.js');
  const { SessionReport } = await import('../modules/reports/models/sessionReport.model.js');
  const app = createApp();
  type Role = 'admin' | 'teacher' | 'student';
  const actors = {} as Record<Role, { id: string; role: Role }>;
  for (const role of ['admin', 'teacher', 'student'] as const) {
    const user = await User.findOne({ email: role + '@gmail.com', role, status: 'active' });
    assert(user, 'The existing local account is required: ' + role);
    actors[role] = { id: String(user._id), role };
  }
  const key = 'development.studyScenario.workplace.v1';
  type Manifest = {
    baseAt: string;
    ids: Record<string, string>;
    backupPath?: string;
    completedAt?: string;
  };
  const previous = await Setting.findOne({ key }).lean();
  const state: Manifest = (previous?.value as Manifest) ?? {
    baseAt: new NativeDate().toISOString(),
    ids: {},
  };
  async function checkpoint() {
    await Setting.updateOne({ key }, { $set: { value: state } }, { upsert: true });
  }
  if (!state.backupPath) {
    const backup: Record<string, unknown> = {};
    for (const name of [
      'users',
      'studentprofiles',
      'teacherprofiles',
      'learningpaths',
      'pathrevisions',
      'progresssnapshots',
      'levelattempts',
    ])
      backup[name] = await mongoose.connection.db!.collection(name).find({}).toArray();
    const folder = path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), 'WebEnglish', 'backups');
    await fs.mkdir(folder, { recursive: true });
    state.backupPath = path.join(folder, 'before-workplace-scenario-' + realNow() + '.json');
    await fs.writeFile(state.backupPath, JSON.stringify(backup, null, 2), {
      encoding: 'utf8',
      flag: 'wx',
    });
    await checkpoint();
  }
  async function api(
    role: Role,
    method: 'get' | 'post' | 'put' | 'patch',
    route: string,
    body?: object,
    status?: number,
  ) {
    const token = jwt.sign({ role }, env.JWT_ACCESS_SECRET, {
      subject: actors[role].id,
      expiresIn: '15m',
    });
    const operation = request(app)
      [method]('/api/v1' + route)
      .set('Authorization', 'Bearer ' + token);
    const response = await (body ? operation.send(body) : operation);
    const message = method.toUpperCase() + ' ' + route + ': ' + JSON.stringify(response.body);
    if (status !== undefined || method === 'get')
      assert.equal(response.status, status ?? 200, message);
    else assert(response.status >= 200 && response.status < 300, message);
    return response.body.data;
  }
  async function remember(name: string, create: () => Promise<string>) {
    if (!state.ids[name]) {
      state.ids[name] = await create();
      await checkpoint();
    }
    return state.ids[name];
  }
  const base = new NativeDate(state.baseAt);
  // The first two lessons are an intensive induction day; subsequent lessons
  // follow the learner's Tuesday/Thursday/Saturday availability.
  const localDay = new NativeDate(base.getTime() + 7 * 3600000).toISOString().slice(0, 10);
  const at = (hour: number, days = 0) =>
    new NativeDate(
      new NativeDate(localDay + 'T' + String(hour).padStart(2, '0') + ':00:00+07:00').getTime() +
        days * 86400000,
    );
  const iso = (value: Date) => value.toISOString();
  const clock = (value: Date) => {
    scenarioClock = value.getTime();
  };
  const weekly = [
    { dayOfWeek: 2, startTime: '18:00', endTime: '21:00' },
    { dayOfWeek: 4, startTime: '14:00', endTime: '21:00' },
    { dayOfWeek: 6, startTime: '09:00', endTime: '12:00' },
  ];
  assert(
    base.getTime() > at(19).getTime(),
    'Run this induction-day scenario after 19:00 local time.',
  );
  if (!state.completedAt) {
    clock(at(7));
    if (!state.ids.profiles) {
      await User.updateOne(
        { _id: actors.student.id, fullName: 'Học viên thử nghiệm' },
        { $set: { fullName: 'Nguyễn Tài Tuấn Nghĩa' } },
      );
      await User.updateOne(
        { _id: actors.teacher.id, fullName: 'Giáo viên thử nghiệm' },
        { $set: { fullName: 'Nguyễn Duy Khang' } },
      );
      await api('student', 'patch', '/students/me', {
        occupation: 'Sinh viên Công nghệ thông tin năm cuối',
        goal: {
          goalType: 'business',
          targetScore: 'B1',
          deadline: iso(at(20, 60)),
          description:
            'Trình bày tiến độ công việc, đặt câu hỏi và viết email trao đổi lịch họp khi thực tập tại công ty phần mềm.',
        },
        preferredSlots: weekly,
        favoriteTopics: ['Công việc tại công ty phần mềm', 'Họp nhóm', 'Phỏng vấn thực tập'],
        consents: { dataPrivacyAccepted: true, aiProcessingAccepted: false },
      });
      await api('teacher', 'put', '/teachers/me', {
        weeklyAvailability: weekly,
        languages: ['English', 'Vietnamese'],
      });
      state.ids.profiles = 'ready';
      await checkpoint();
    }
    const application = await remember('application', async () => {
      const result = await api('teacher', 'post', '/teachers/applications', {
        bio: 'Hướng dẫn tiếng Anh giao tiếp và tiếng Anh công sở cho sinh viên mới đi làm. Buổi học tập trung vào hội thoại tình huống, sửa lỗi câu và phản hồi cụ thể sau từng bài viết.',
        certifications: ['Phương pháp giảng dạy tiếng Anh giao tiếp'],
        specialties: ['business', 'communication', 'interview'],
        cefrLevels: ['A1', 'A2', 'B1', 'B2'],
        experienceYears: 3,
        education: 'Ngôn ngữ Anh và phương pháp giảng dạy giao tiếp',
      });
      return String(result.id ?? result._id);
    });
    if (!state.ids.approval) {
      await api('admin', 'post', '/teachers/applications/' + application + '/decision', {
        accepted: true,
        note: 'Đã rà soát hồ sơ trong tình huống kiểm thử nội bộ và thống nhất phụ trách giao tiếp công sở A2–B1.',
      });
      state.ids.approval = 'approved';
      await checkpoint();
    }
    const course = await remember('course', async () => {
      const result = await api('admin', 'post', '/courses', {
        slug: 'workplace-english-software-interns',
        title: 'Tiếng Anh công sở cho sinh viên thực tập',
        description:
          'Thực hành giới thiệu công việc, báo cáo tiến độ, trao đổi lịch họp và viết email rõ ràng trong môi trường công ty phần mềm.',
        goalType: 'business',
        targetCefrRange: ['A2', 'B1'],
        isPublished: true,
        syllabusOutline: [
          'Giới thiệu bản thân và trách nhiệm trong nhóm',
          'Báo cáo việc đã làm và kế hoạch tiếp theo',
          'Đặt câu hỏi, xin làm rõ yêu cầu',
          'Viết email và thống nhất lịch họp',
          'Trình bày vấn đề, đề xuất giải pháp và tổng kết',
        ],
      });
      return String(result.id ?? result._id);
    });
    const pack = await remember('package', async () => {
      const result = await api('admin', 'post', '/courses/packages', {
        courseId: course,
        code: 'WORKPLACE-A2B1-12',
        name: 'Giao tiếp công sở 1 kèm 1 · 12 buổi',
        sessionsCount: 12,
        durationMinutes: 60,
        validityDays: 90,
        priceVnd: 2400000,
        features: [
          'Giáo viên đồng hành theo lộ trình',
          'Nhận xét sau từng buổi',
          'Bài tập theo tình huống công việc',
        ],
      });
      return String(result.id ?? result._id);
    });
    clock(at(8));
    await remember('enrollment', async () => {
      const result = await api('student', 'post', '/enrollments', {
        packageId: pack,
        teacherId: actors.teacher.id,
        notes:
          'Tình huống học tập kiểm thử nội bộ: luyện giao tiếp để chuẩn bị thực tập, không phát sinh thanh toán thực tế.',
      });
      state.ids.invoice = result.invoice.id;
      state.ids.payment = result.payment.id;
      return result.enrollment.id;
    });
    if (!state.ids.paymentConfirmed) {
      await api('admin', 'post', '/payments/' + state.ids.payment + '/confirm', {
        transactionRef: 'INTERNAL-WORKPLACE-12',
        paidAmountVnd: 2400000,
        notes:
          'Xác nhận mô phỏng phục vụ kiểm thử nội bộ; không phải khoản chuyển tiền ngân hàng thực tế.',
      });
      state.ids.paymentConfirmed = 'confirmed';
      await checkpoint();
    }
    const placement = await remember('placementTest', async () => {
      const result = await api('admin', 'post', '/learning-paths/placement-tests', {
        title: 'Đánh giá trước khóa: giao tiếp khi bắt đầu thực tập',
        targetGoal: 'business',
        durationMinutes: 30,
        instructions:
          'Đọc email, trả lời câu hỏi và viết đoạn giới thiệu. Phần nói được giáo viên kiểm tra trực tiếp bằng các câu hỏi về vai trò, công việc và lịch họp.',
        sections: [
          {
            id: 'reading',
            partNumber: 1,
            title: 'Đọc email công việc',
            readingPassage:
              'Hi Nghia, welcome to the team. Our daily meeting starts at 9 a.m. on Tuesday and Thursday. Please send your progress update before the meeting. If you need help with the login page, ask Minh. Best, Anna',
            questions: [
              {
                id: 'time',
                order: 1,
                prompt: 'What time does the meeting start?',
                questionType: 'short_answer',
                correctAnswer: '9 a.m.',
              },
              {
                id: 'days',
                order: 2,
                prompt: 'Which days does the team meet?',
                questionType: 'short_answer',
                correctAnswer: 'Tuesday and Thursday',
              },
              {
                id: 'help',
                order: 3,
                prompt: 'Who can help Nghia with the login page?',
                questionType: 'short_answer',
                correctAnswer: 'Minh',
              },
            ],
          },
          {
            id: 'writing',
            partNumber: 2,
            title: 'Giới thiệu bản thân với đồng nghiệp',
            questions: [
              {
                id: 'intro',
                order: 1,
                prompt:
                  'Write 60–80 words to introduce yourself and describe what you would like to learn during your internship.',
                questionType: 'short_answer',
              },
            ],
          },
        ],
      });
      return String(result.id ?? result._id);
    });
    clock(at(9));
    const submitted = await remember('placementSubmission', async () => {
      const result = await api('student', 'post', '/learning-paths/placement-submissions/confirm', {
        testId: placement,
        targetGoal: 'business',
        answers: {
          time: '9 a.m.',
          days: 'Tuesday and Thursday',
          help: 'Minh',
          intro:
            'Hello, my name is Nghia. I am a final-year IT student. I want to learn how to work in a software team. I can make simple web pages and I like solving problems. My English is not very good, but I practice every day. During my internship, I want to ask clear questions and write better emails to my colleagues.',
        },
        submissionNote:
          'Phần trao đổi miệng: học viên giới thiệu được chuyên ngành và dự án; còn dừng lại khi giải thích lý do cần hỗ trợ. Tình huống kiểm thử nội bộ.',
      });
      return String(result.id ?? result._id);
    });
    if (!state.ids.placementGraded) {
      await api('admin', 'post', '/learning-paths/placement-submissions/' + submitted + '/assign', {
        teacherId: actors.teacher.id,
      });
      await api(
        'teacher',
        'post',
        '/learning-paths/placement-submissions/' + submitted + '/grade',
        {
          overallScore: 27,
          cefrLevel: 'A2',
          skillScores: {
            listening: 28,
            speaking: 24,
            reading: 31,
            writing: 22,
            vocabulary: 30,
            grammar: 25,
            pronunciation: 26,
          },
          teacherFeedback:
            'Hiểu được thông tin cụ thể trong email và giới thiệu được bản thân. Cần luyện câu hỏi làm rõ yêu cầu, cách dùng thì quá khứ và nối ý khi trình bày công việc.',
          strengths: [
            'Đọc được thời gian và người phụ trách trong email',
            'Có vốn từ cơ bản về ngành học và công việc',
          ],
          weaknesses: ['Chưa dùng ổn định thì quá khứ', 'Câu nói ngắn và ít từ nối'],
          targetCefr: 'B1',
          recommendedSessionsCount: 12,
          sessionsPerWeek: 2,
          targetDeadline: iso(at(20, 60)),
          approveLearningPath: true,
        },
      );
      state.ids.placementGraded = 'graded';
      await checkpoint();
    }
    const pathDoc = await LearningPath.findOne({ studentId: actors.student.id }).sort({
      createdAt: -1,
    });
    assert(pathDoc && pathDoc.goalType === 'business');
    state.ids.path = String(pathDoc._id);
    await checkpoint();
    const first = await remember('lesson1', async () => {
      clock(at(9));
      const result = await api('student', 'post', '/lesson-requests', {
        enrollmentId: state.ids.enrollment,
        action: 'start',
        startAt: iso(at(15)),
        durationMinutes: 60,
        note: 'Đăng ký giáo viên đồng hành để luyện tiếng Anh cho kỳ thực tập. Buổi đầu: giới thiệu vai trò và nhờ đồng nghiệp hỗ trợ.',
      });
      const id = String(result.id ?? result._id);
      state.ids.firstRequest = id;
      await checkpoint();
      await api('teacher', 'post', '/lesson-requests/' + id + '/decision', {
        accepted: true,
        note: 'Thống nhất mục tiêu giao tiếp công sở B1 và buổi học đầu tiên 15:00–16:00.',
      });
      const doc = await Session.findOne({ requestId: id });
      assert(doc);
      return String(doc._id);
    });
    async function book(name: string, start: Date, title: string) {
      return remember(name, async () => {
        const result = await api('student', 'post', '/sessions', {
          teacherId: actors.teacher.id,
          enrollmentId: state.ids.enrollment,
          startAt: iso(start),
          durationMinutes: 60,
          title,
        });
        return result.sessions[0].id;
      });
    }
    clock(at(10));
    const second = await book('lesson2', at(18), 'Báo cáo tiến độ và xin làm rõ yêu cầu');
    async function complete(id: string, start: Date, title: string, report: object) {
      if (state.ids['report:' + id]) return;
      await Session.updateOne({ _id: id }, { $set: { title } });
      const doc = await Session.findById(id);
      assert(doc);
      if (doc.status !== 'completed') {
        clock(start);
        await api('teacher', 'post', '/sessions/' + id + '/join');
        await api('student', 'post', '/sessions/' + id + '/join');
        await api('teacher', 'post', '/sessions/' + id + '/start');
        await api('teacher', 'put', '/sessions/' + id + '/notes', {
          content:
            title +
            '\nMẫu câu: Could you explain that again? / I have finished the login page. / I need help with the form validation.',
        });
        clock(new NativeDate(start.getTime() + 60 * 60000));
        await api('teacher', 'post', '/sessions/' + id + '/end');
      }
      clock(new NativeDate(start.getTime() + 65 * 60000));
      const current = await Session.findById(id).lean();
      assert(current);
      await api('teacher', 'put', '/reports/sessions/' + id, {
        ...report,
        engagementRating: 4,
        goalOutcomes: current.learningGoals.map((goal) => ({
          code: goal.code,
          status: 'partial',
          evidence:
            'Thực hiện được hội thoại có gợi ý; cần giảm thời gian dừng và dùng câu hỏi độc lập hơn.',
        })),
      });
      state.ids['report:' + id] = 'saved';
      await checkpoint();
    }
    await complete(first, at(15), 'Giới thiệu bản thân trong ngày đầu thực tập', {
      summary:
        'Thực hành giới thiệu vai trò trong nhóm và nhờ đồng nghiệp giải thích một yêu cầu chưa rõ. Học viên nói được 5–6 câu khi có dàn ý, còn nhầm I am agree và bỏ trợ động từ khi đặt câu hỏi.',
      strengths: ['Chủ động hỏi lại khi chưa hiểu', 'Giới thiệu rõ chuyên ngành và nhiệm vụ'],
      weaknesses: ['Dùng sai I am agree', 'Câu hỏi còn thiếu do/does'],
      nextFocus: 'Dùng I agree và Could you explain...? trong hội thoại công việc.',
      homeworkSuggestion:
        'Hoàn thành trắc nghiệm câu hỏi lịch sự và viết email giới thiệu với nhóm.',
      skillRatings: { speaking: 28, grammar: 27, pronunciation: 28 },
      vocabItems: [
        {
          term: 'clarify',
          correction: 'làm rõ',
          contextNote: 'Could you clarify the deadline for this task?',
        },
        {
          term: 'responsibility',
          correction: 'trách nhiệm, phần việc phụ trách',
          contextNote: 'My main responsibility is testing the login form.',
        },
      ],
    });
    await complete(second, at(18), 'Báo cáo tiến độ và xin làm rõ yêu cầu', {
      summary:
        'Thực hành cuộc họp ngắn theo ba ý: việc đã làm, việc sẽ làm và khó khăn. Học viên mô tả được trang đăng nhập đã hoàn thành, nhưng cần phân biệt I worked yesterday với I have finished the task.',
      strengths: [
        'Trình bày đúng ba ý của một cuộc họp tiến độ',
        'Dùng được Could you help me...?',
      ],
      weaknesses: [
        'Nhầm thì quá khứ với hiện tại hoàn thành',
        'Thiếu từ nối khi giải thích vấn đề',
      ],
      nextFocus: 'Viết email cập nhật tiến độ có mốc thời gian và lời đề nghị hỗ trợ.',
      homeworkSuggestion:
        'Viết email 100–120 từ về tiến độ trang đăng nhập và làm bài từ vựng lịch họp.',
      skillRatings: { speaking: 32, listening: 31, vocabulary: 32, grammar: 29 },
      vocabItems: [
        {
          term: 'deadline',
          correction: 'hạn hoàn thành',
          contextNote: 'The deadline for the login page is Friday.',
        },
        {
          term: 'blocker',
          correction: 'vướng mắc đang cản trở công việc',
          contextNote: 'My main blocker is understanding the validation rules.',
        },
        {
          term: 'reschedule',
          correction: 'sắp xếp lại lịch',
          contextNote: 'Could we reschedule the meeting for Saturday morning?',
        },
      ],
    });
    clock(base);
    if (!state.ids.studentReview) {
      await api('student', 'post', '/reports/sessions/' + first + '/review', {
        rating: 4,
        comment:
          'Thầy sửa rõ lỗi đặt câu hỏi và cho em thực hành lại ngay. Em muốn có thêm thời gian tự nói trước khi xem câu gợi ý.',
        tags: ['Sửa lỗi cụ thể', 'Tình huống sát công việc'],
      });
      state.ids.studentReview = 'saved';
      await checkpoint();
    }
    // Select future days using the same weekly availability as the booking UI.
    const future: Date[] = [];
    for (let offset = 2; offset < 25 && future.length < 6; offset++) {
      const day = new NativeDate(at(12, offset).getTime() + 7 * 3600000).getUTCDay();
      if ([2, 4, 6].includes(day)) future.push(at(day === 6 ? 9 : 19, offset));
    }
    assert(future.length >= 5);
    await book('upcoming1', future[1], 'Trao đổi kế hoạch công việc trong cuộc họp nhóm');
    const changeSource = await book(
      'rescheduleSource',
      future[2],
      'Viết email thống nhất lịch họp với đồng nghiệp',
    );
    if (!state.ids.rescheduled) {
      const result = await api('student', 'post', '/lesson-requests', {
        enrollmentId: state.ids.enrollment,
        sourceSessionId: changeSource,
        action: 'reschedule',
        startAt: iso(future[3]),
        durationMinutes: 60,
        note: 'Học viên có buổi hướng dẫn thực tập tại trường và xin chuyển sang khung giờ kế tiếp.',
      });
      const id = String(result.id ?? result._id);
      await api('teacher', 'post', '/lesson-requests/' + id + '/decision', {
        accepted: true,
        note: 'Đồng ý đổi lịch; giữ nguyên chủ đề và thời lượng 60 phút.',
      });
      const original = await Session.findById(changeSource).lean();
      assert(original?.rescheduledToSessionId);
      state.ids.rescheduled = String(original.rescheduledToSessionId);
      await checkpoint();
    }
    const upcoming = await book(
      'upcoming2',
      future[4],
      'Trình bày vấn đề kỹ thuật và đề xuất hỗ trợ',
    );
    await remember('pendingScheduleRequest', async () => {
      const result = await api('student', 'post', '/lesson-requests', {
        enrollmentId: state.ids.enrollment,
        sourceSessionId: upcoming,
        action: 'reschedule',
        startAt: iso(new NativeDate(future[4].getTime() + 60 * 60000)),
        durationMinutes: 60,
        note: 'Buổi họp dự án ở trường kết thúc muộn, em xin dời buổi học một giờ. Nhờ thầy xác nhận giúp em.',
      });
      return String(result.id ?? result._id);
    });
    const cancelled = await book(
      'cancelled',
      future[0],
      'Luyện đặt câu hỏi trong buổi hướng dẫn công việc',
    );
    if (!state.ids.cancellation) {
      await api('student', 'post', '/sessions/' + cancelled + '/cancel', {
        reason:
          'Lịch bảo vệ tiến độ đồ án trùng với buổi học. Học viên báo trước và sẽ chọn lịch phù hợp khác.',
      });
      state.ids.cancellation = 'cancelled';
      await checkpoint();
    }
    const lessons = [
      [
        'introducing-your-role',
        'Giới thiệu vai trò trong nhóm',
        'speaking',
        '## Mẫu hội thoại\nA: What is your role in the team?\nB: I am an intern. I help test the login page.\nA: What do you need help with?\nB: Could you explain the validation rules?\n\n## Thực hành\nGiới thiệu vai trò, nêu một nhiệm vụ và đặt hai câu hỏi để làm rõ yêu cầu.',
      ],
      [
        'progress-update-email',
        'Viết email cập nhật tiến độ',
        'writing',
        '## Cấu trúc\n1. Nêu mục đích email.\n2. Việc đã hoàn thành.\n3. Việc đang làm và vướng mắc.\n4. Đề nghị hỗ trợ và thời hạn.\n\n## Ví dụ\nHi Minh, I have finished the login page. I am testing the form on mobile devices. Could you help me confirm the validation rules before Friday? Thanks, Nghia.',
      ],
      [
        'polite-requests',
        'Đặt câu hỏi và đề nghị lịch sự',
        'grammar',
        '## Cấu trúc\nCould you + động từ nguyên mẫu...?\nWould it be possible to + động từ...?\nI agree with your suggestion.\n\n## Sửa lỗi\nSai: Could you helps me?\nĐúng: Could you help me?\nSai: I am agree.\nĐúng: I agree.',
      ],
    ] as const;
    for (const [slug, title, skillFocus, contentMarkdown] of lessons)
      await remember('material:' + slug, async () => {
        const item = await api('teacher', 'post', '/curriculum/lessons', {
          slug,
          title,
          description: 'Tài liệu thực hành theo chủ đề công việc trong nhóm phần mềm.',
          goalType: 'business',
          cefrLevel: 'A2',
          skillFocus,
          durationMinutes: 20,
          contentMarkdown,
          isPublished: true,
        });
        return String(item.id ?? item._id);
      });
    const questions = [
      [
        'Could you ___ the deadline for this task?',
        ['clarify', 'clarifies', 'clarifying', 'clarified'],
        'clarify',
      ],
      [
        'Choose the correct sentence.',
        [
          'I agree with your suggestion.',
          'I am agree with your suggestion.',
          'I agreeing with your suggestion.',
          'I does agree with your suggestion.',
        ],
        'I agree with your suggestion.',
      ],
      ['We have a meeting ___ Tuesday morning.', ['on', 'at', 'in', 'by'], 'on'],
      [
        'Which request is the most polite?',
        [
          'Could you help me check this form?',
          'Check this form now.',
          'You must check this form.',
          'I need this form checked immediately.',
        ],
        'Could you help me check this form?',
      ],
      ['Yesterday, I ___ the login page.', ['tested', 'test', 'testing', 'tests'], 'tested'],
      [
        'A blocker is ___.',
        [
          'a problem that prevents progress',
          'a completed task',
          'a meeting invitation',
          'a holiday plan',
        ],
        'a problem that prevents progress',
      ],
      [
        'Please send the update ___ the meeting starts.',
        ['before', 'between', 'among', 'during of'],
        'before',
      ],
      [
        'Could we ___ the meeting for Saturday?',
        ['reschedule', 'rescheduled', 'reschedules', 'rescheduling'],
        'reschedule',
      ],
    ] as const;
    const quizQuestions = questions.map(([prompt, options, correctAnswer], index) => ({
      id: 'q' + (index + 1),
      type: 'multiple_choice',
      prompt,
      options: options.map((_, position) => options[(position + index + 1) % options.length]),
      correctAnswer,
      maxPoints: 10,
    }));
    async function assign(name: string, data: object) {
      return remember(name, async () => {
        const result = await api('teacher', 'post', '/curriculum/homework', {
          studentId: actors.student.id,
          sessionId: second,
          difficultyCefr: 'A2',
          maxScore: 100,
          dueAt: iso(at(21, 2)),
          ...data,
        });
        return String(result.id ?? result._id);
      });
    }
    const quiz = await assign('gradedQuiz', {
      title: 'Câu hỏi lịch sự và từ vựng trong công việc',
      homeworkType: 'multiple_choice',
      skillFocus: 'grammar',
      prompt:
        'Chọn một đáp án đúng cho mỗi câu. Chú ý trợ động từ, giới từ chỉ thời gian và cách diễn đạt lịch sự.',
      questions: quizQuestions,
    });
    if (!state.ids.quizSubmitted) {
      await api('student', 'post', '/curriculum/homework/' + quiz + '/submit', {
        answers: quizQuestions.map((q, index) => ({
          questionId: q.id,
          answer:
            index === 4 || index === 6
              ? q.options.find((option) => option !== q.correctAnswer)!
              : q.correctAnswer,
        })),
      });
      state.ids.quizSubmitted = 'graded';
      await checkpoint();
    }
    const intro = await assign('gradedWriting', {
      title: 'Email giới thiệu với nhóm dự án',
      homeworkType: 'essay',
      skillFocus: 'writing',
      lessonId: state.ids['material:progress-update-email'],
      prompt:
        'Viết email 60–80 từ giới thiệu chuyên ngành, vai trò thực tập và một điều bạn muốn học từ nhóm.',
      questions: [
        {
          id: 'email',
          type: 'essay',
          prompt: 'Your introduction email to the project team',
          maxPoints: 100,
        },
      ],
    });
    if (!state.ids.introGraded) {
      const current = await Homework.findById(intro).lean();
      assert(current);
      if (current.status === 'assigned')
        await api('student', 'post', '/curriculum/homework/' + intro + '/submit', {
          answers: [
            {
              questionId: 'email',
              answer:
                'Hi everyone, my name is Nghia and I am a final-year IT student. I will help the team test the login page during my internship. I enjoy building web applications and finding small errors. I would like to learn how to write clearer test cases and explain problems in English. Please let me know if there are any documents I should read first. Thank you, Nghia.',
            },
          ],
        });
      await api('teacher', 'post', '/curriculum/homework/' + intro + '/grade', {
        score: 72,
        teacherFeedback:
          'Email đủ phần chào, vai trò và mục tiêu học tập; giọng điệu phù hợp. Cần thêm tiêu đề email và thay small errors bằng bugs trong ngữ cảnh phần mềm. Hãy giữ câu ngắn, rõ ý.',
      });
      state.ids.introGraded = 'graded';
      await checkpoint();
    }
    const writing = await assign('submittedWriting', {
      title: 'Email cập nhật tiến độ trang đăng nhập',
      homeworkType: 'essay',
      skillFocus: 'writing',
      prompt:
        'Viết email 100–120 từ cho Minh: nêu việc đã hoàn thành, hai việc đang làm, một vướng mắc và thời điểm bạn cần được hỗ trợ.',
      questions: [
        {
          id: 'update',
          type: 'essay',
          prompt: 'Write your progress update email to Minh.',
          maxPoints: 100,
        },
      ],
    });
    if (!state.ids.writingSubmitted) {
      await api('student', 'post', '/curriculum/homework/' + writing + '/submit', {
        answers: [
          {
            questionId: 'update',
            answer:
              'Subject: Login page progress and a question about validation\n\nHi Minh,\nI am writing to update you on the login page. I have finished the page layout and checked it on a laptop. I am now testing the mobile view and preparing test cases for incorrect passwords. My main blocker is the validation rule for an empty email address. The design file and the requirements document show different messages. Could you help me confirm which message we should use? I would appreciate your feedback before Friday afternoon so I can complete the tests on time. Please let me know if you would like a short meeting.\n\nThank you,\nNghia',
          },
        ],
      });
      state.ids.writingSubmitted = 'submitted';
      await checkpoint();
    }
    const meetingQuestions = [
      [
        'The ___ for sending the report is Friday at 5 p.m.',
        ['deadline', 'hobby', 'address', 'holiday'],
        'deadline',
      ],
      [
        'A meeting ___ lists the topics we plan to discuss.',
        ['agenda', 'password', 'receipt', 'folder'],
        'agenda',
      ],
      [
        'Please ___ your attendance by replying to this email.',
        ['confirm', 'cancelled', 'delay', 'missing'],
        'confirm',
      ],
      [
        'Which phrase asks about a suitable meeting time?',
        [
          'Does 10 a.m. work for you?',
          'Where should we upload the report?',
          'Who is responsible for the login page?',
          'What topics are on the agenda?',
        ],
        'Does 10 a.m. work for you?',
      ],
      [
        'We need to ___ the task before the next meeting.',
        ['complete', 'completion', 'completely', 'completed by'],
        'complete',
      ],
      [
        'If you cannot attend, please let me ___ in advance.',
        ['know', 'knowing', 'knew', 'known'],
        'know',
      ],
      [
        'An update tells the team about ___.',
        [
          'recent progress or changes',
          'a personal password',
          'the office address only',
          'the price of lunch',
        ],
        'recent progress or changes',
      ],
      [
        'Which phrase proposes another time politely?',
        [
          'Would Saturday morning be convenient?',
          'The meeting has already started.',
          'The office opens at nine.',
          'I received the meeting notes.',
        ],
        'Would Saturday morning be convenient?',
      ],
    ] as const;
    await assign('assignedQuiz', {
      title: 'Chuẩn bị cuộc họp: thời gian và kế hoạch',
      homeworkType: 'multiple_choice',
      skillFocus: 'vocabulary',
      prompt:
        'Chọn đáp án phù hợp với email và tình huống họp nhóm. Đọc đầy đủ lựa chọn trước khi nộp bài.',
      questions: meetingQuestions.map(([prompt, options, correctAnswer], index) => ({
        id: 'meeting-' + (index + 1),
        type: 'multiple_choice',
        prompt,
        options: options.map((_, position) => options[(position + index + 1) % options.length]),
        correctAnswer,
        maxPoints: 10,
      })),
    });
    await assign('assignedWriting', {
      title: 'Đề nghị đổi lịch họp một cách lịch sự',
      homeworkType: 'essay',
      skillFocus: 'writing',
      prompt:
        'Buổi họp thứ Năm lúc 19:00 trùng với buổi hướng dẫn tại trường. Viết email 80–100 từ, giải thích ngắn gọn, đề xuất hai khung giờ khác và hỏi lại sự thuận tiện của đồng nghiệp.',
      questions: [
        {
          id: 'reschedule-email',
          type: 'essay',
          prompt: 'Write a polite email requesting a new meeting time.',
          maxPoints: 100,
        },
      ],
    });
    state.completedAt = new NativeDate().toISOString();
    await checkpoint();
  }
  // Reconcile the already-created local scenario after the same-goal approval
  // fix. Only records explicitly owned by this manifest are updated.
  if (!state.ids.pathReviewed) {
    const { PlacementSubmission } =
      await import('../modules/learningPaths/models/placementSubmission.model.js');
    const { buildPersonalizedMilestones } =
      await import('../modules/learningPaths/services/personalization.helper.js');
    const placement = await PlacementSubmission.findById(state.ids.placementSubmission).lean();
    const plan = await LearningPath.findById(state.ids.path);
    assert(plan && placement?.status === 'graded');
    const reviewed = buildPersonalizedMilestones({
      scores: placement.skillScores!,
      goal: 'business',
      currentCefr: 'A2',
      targetCefr: 'B1',
      totalSessions: 12,
      measuredSkills: Object.keys(placement.assessedSkillScores ?? {}) as SkillKey[],
    });
    if (plan.milestones.every((item) => item.completedSessions === 0)) {
      for (const item of plan.milestones.filter((item) => item.status === 'proposed')) {
        const source = reviewed.find((stage) => stage.skillFocus === item.skillFocus);
        if (source) {
          item.title = source.title;
          item.description = source.description;
          item.plannedSessions = source.plannedSessions;
        }
      }
      const snapshot = await mongoose.connection
        .db!.collection('progresssnapshots')
        .findOne({ evidenceKey: 'placement:' + state.ids.placementSubmission });
      assert(snapshot);
      plan.basis = {
        entryCefr: 'A2',
        measuredSkills: Object.keys(placement.assessedSkillScores ?? {}),
        evidenceIds: [String(snapshot._id)],
        estimatedSessions: 12,
        capturedAt: placement.gradedAt!,
      };
    }
    plan.assignedTeacherId = new mongoose.Types.ObjectId(actors.teacher.id);
    plan.assignedTeacherName = 'Nguyễn Duy Khang';
    plan.placementSubmissionId = new mongoose.Types.ObjectId(state.ids.placementSubmission);
    plan.evaluationNotes = placement.teacherFeedback;
    await plan.save();
    for (const item of plan.milestones.filter((item) => item.status === 'proposed')) {
      await api(
        'teacher',
        'post',
        '/learning-paths/' + plan.id + '/milestones/' + item.id + '/decision',
        { decision: 'accepted' },
      );
    }
    const firstStage = plan.milestones[0];
    for (const id of [
      state.ids.lesson1,
      state.ids.lesson2,
      state.ids.upcoming1,
      state.ids.rescheduleSource,
      state.ids.rescheduled,
      state.ids.upcoming2,
      state.ids.cancelled,
    ]) {
      const lesson = await Session.findById(id);
      assert(lesson);
      if (!lesson.learningGoals.some((goal) => goal.code.startsWith('stage:'))) {
        lesson.learningGoals.push({ code: 'stage:' + firstStage.id, label: firstStage.title });
        await lesson.save();
      }
      if (lesson.status !== 'completed') continue;
      const report = await SessionReport.findOne({ sessionId: id }).lean();
      assert(report);
      clock(new NativeDate(lesson.endAt.getTime() + 5 * 60000));
      await api('teacher', 'put', '/reports/sessions/' + id, {
        summary: report.summary,
        strengths: report.strengths,
        weaknesses: report.weaknesses,
        nextFocus: report.nextFocus,
        homeworkSuggestion: report.homeworkSuggestion,
        skillRatings: report.skillRatings,
        engagementRating: report.engagementRating,
        vocabItems: report.vocabItems,
        goalOutcomes: lesson.learningGoals.map((goal) => ({
          code: goal.code,
          status: 'partial',
          evidence:
            'Đã thực hành nghe và phản hồi yêu cầu trong hội thoại công việc; cần thêm gợi ý ở câu hỏi dài.',
        })),
      });
    }
    state.ids.pathReviewed = 'reviewed';
    await checkpoint();
  }
  if (!state.ids.stageTitlesReviewed) {
    const plan = await LearningPath.findById(state.ids.path);
    assert(plan);
    const titles: Partial<Record<SkillKey, string>> = {
      listening: 'Nghe hiểu yêu cầu và lịch họp',
      speaking: 'Trình bày tiến độ và đặt câu hỏi',
      writing: 'Viết email cập nhật và trao đổi công việc',
      vocabulary: 'Từ vựng công việc và xử lý vướng mắc',
    };
    for (const [index, stage] of plan.milestones.entries())
      stage.title =
        'Chặng ' +
        (index + 1) +
        ': ' +
        (titles[stage.skillFocus] ?? stage.title.replace(/^Chặng\s+\d+:\s*/, ''));
    await plan.save();
    const lessons = await Session.find({ enrollmentId: state.ids.enrollment });
    for (const lesson of lessons) {
      for (const goal of lesson.learningGoals) {
        const stage = plan.milestones.find((item) => 'stage:' + item.id === goal.code);
        if (stage) goal.label = stage.title;
      }
      await lesson.save();
    }
    state.ids.stageTitlesReviewed = 'reviewed';
    await checkpoint();
  }
  if (!state.ids.questionOrderBalanced) {
    for (const id of [state.ids.gradedQuiz, state.ids.assignedQuiz]) {
      const quiz = await Homework.findById(id);
      assert(quiz);
      quiz.questions.forEach((question, index) => {
        const original = [...(question.options ?? [])];
        question.options = original.map(
          (_, position) => original[(position + index + 1) % original.length],
        );
      });
      await quiz.save();
    }
    state.ids.questionOrderBalanced = 'balanced';
    await checkpoint();
  }
  if (!state.ids.curriculumReviewed) {
    const replacements: Record<string, string> = {
      'You check this form now.': 'Check this form now.',
      'Help form.': 'You must check this form.',
      'You must checks the form.': 'I need this form checked immediately.',
      'What color is your laptop?': 'Where should we upload the report?',
      'Where is your birthday?': 'Who is responsible for the login page?',
      'How many coffees yesterday?': 'What topics are on the agenda?',
      'You meet Saturday now.': 'The meeting has already started.',
      'Saturday no other option.': 'The office opens at nine.',
      'I ordering you Saturday.': 'I received the meeting notes.',
    };
    for (const id of [state.ids.gradedQuiz, state.ids.assignedQuiz]) {
      const quiz = await Homework.findById(id);
      assert(quiz);
      for (const question of quiz.questions)
        question.options = question.options?.map((option) => replacements[option] ?? option);
      await quiz.save();
    }
    state.ids.curriculumReviewed = 'reviewed';
    await checkpoint();
  }
  scenarioClock = undefined;
  if (!state.ids.payroll) {
    await api('admin', 'put', '/teachers/' + actors.teacher.id, { payPerSessionVnd: 150000 });
    const result = await api('admin', 'post', '/payrolls/generate', {
      teacherId: actors.teacher.id,
      month: localDay.slice(0, 7),
    });
    const payroll = Array.isArray(result) ? result[0] : result;
    state.ids.payroll = String(payroll.id ?? payroll._id);
    assert.equal(payroll.grossVnd, 300000);
    await api('admin', 'patch', '/payrolls/' + state.ids.payroll + '/adjustment', {
      notes:
        'Dự toán từ hai buổi học đã hoàn thành trong tình huống kiểm thử nội bộ; chưa thanh toán.',
    });
    await checkpoint();
  }
  const sessions = await Session.find({ enrollmentId: state.ids.enrollment }).lean();
  const homework = await Homework.find({ studentId: actors.student.id }).lean();
  const ledger = await SessionLedger.find({ enrollmentId: state.ids.enrollment }).lean();
  const balance = ledger.reduce((sum, entry) => sum + entry.delta, 0);
  assert.equal(sessions.filter((item) => item.status === 'completed').length, 2);
  assert.equal(sessions.filter((item) => item.status === 'scheduled').length, 3);
  assert.equal(sessions.filter((item) => item.status === 'rescheduled').length, 1);
  assert.equal(sessions.filter((item) => item.status === 'cancelled_by_student').length, 1);
  assert.equal(
    balance,
    7,
    '12 purchased - 2 completed - 3 reserved; cancellation/rescheduling must not consume extra credits.',
  );
  assert.equal(homework.filter((item) => item.status === 'assigned').length, 2);
  assert.equal(homework.filter((item) => item.status === 'submitted').length, 1);
  assert.equal(homework.filter((item) => item.status === 'graded').length, 2);
  assert.equal((await Homework.findById(state.ids.gradedQuiz).lean())?.score, 75);
  assert.equal(
    await SessionReport.countDocuments({
      sessionId: { $in: [state.ids.lesson1, state.ids.lesson2] },
    }),
    2,
  );
  const verifiedPlan = await LearningPath.findById(state.ids.path).lean();
  assert.equal(
    verifiedPlan?.milestones.reduce((total, stage) => total + stage.completedSessions, 0),
    2,
  );
  assert(!verifiedPlan?.milestones.some((stage) => stage.status === 'proposed'));
  const enrolled = await Enrollment.findById(state.ids.enrollment).lean();
  assert.equal(enrolled?.status, 'active');
  const studentSessions = await api('student', 'get', '/sessions?limit=100');
  const teacherSessions = await api('teacher', 'get', '/sessions?limit=100');
  for (const doc of sessions) {
    assert(studentSessions.items.some((item: { id: string }) => item.id === String(doc._id)));
    assert(teacherSessions.items.some((item: { id: string }) => item.id === String(doc._id)));
  }
  console.log(
    JSON.stringify(
      {
        completedAt: state.completedAt,
        sessions: { completed: 2, upcoming: 3, rescheduled: 1, cancelled: 1 },
        homework: { assigned: 2, awaitingGrade: 1, graded: 2 },
        reports: 2,
        bookableCredits: balance,
        pendingTeacherScheduleDecisions: 1,
        backupPath: state.backupPath,
        ids: state.ids,
      },
      null,
      2,
    ),
  );
} finally {
  globalThis.Date = NativeDate;
  NativeDate.now = realNow;
  await mongoose.disconnect();
}
