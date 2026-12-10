import { test, expect, type Page } from './fixtures';
async function login(page: Page, role: 'student' | 'teacher' | 'admin', email?: string) {
  await page.goto('/auth/login');
  await page.locator('#login-email').fill(email || `${role}@example.com`);
  await page
    .locator('#login-password')
    .fill(
      role === 'student'
        ? 'Student@123456'
        : role === 'teacher'
          ? 'Teacher@123456'
          : 'Admin@123456',
    );
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(new RegExp(`/${role}`));
}
test('teacher builds an objective quiz and student receives the automatic grade', async ({
  browser,
}) => {
  const tc = await browser.newContext();
  const sc = await browser.newContext();
  const teacher = await tc.newPage();
  const student = await sc.newPage();
  try {
    await login(teacher, 'teacher');
    await teacher.goto('/teacher/students?tab=homework');
    await teacher.getByRole('button', { name: 'Giao bài tập mới', exact: true }).first().click();
    await teacher.locator('#assign-hw-title').fill('Ngữ pháp: giới thiệu nghề nghiệp');
    await teacher.locator('#assign-hw-type').selectOption('multiple_choice');
    await teacher.locator('#assign-hw-skill').selectOption('grammar');
    await teacher.locator('#assign-hw-prompt').fill('Choose the correct verb.');
    await teacher.getByRole('button', { name: 'Thêm câu hỏi', exact: true }).click();
    await teacher.getByLabel('Câu 1', { exact: true }).fill('She ___ an English teacher.');
    for (const [i, option] of ['is', 'are', 'am', 'be'].entries())
      await teacher
        .getByLabel(`Phương án ${String.fromCharCode(65 + i)}`, { exact: true })
        .fill(option);
    await teacher.getByRole('button', { name: 'Giao bài tập ngay', exact: true }).click();
    await expect(
      teacher.getByText('Đã giao bài tập 1-1 mới cho học viên', { exact: true }),
    ).toBeVisible();
    await login(student, 'student');
    await student.goto('/student/homework');
    const card = student
      .locator('article, section, div.study-assignment')
      .filter({ has: student.getByRole('heading', { name: 'Ngữ pháp: giới thiệu nghề nghiệp' }) })
      .last();
    await card.getByRole('button', { name: 'Làm bài', exact: true }).click();
    await expect(student).toHaveURL(/\/homework\//);
    await student.getByRole('button', { name: 'Bắt đầu làm bài', exact: true }).click();
    await student.getByRole('radio', { name: 'is', exact: true }).check();
    await student.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    await student.getByRole('button', { name: 'Xác nhận nộp bài', exact: true }).click();
    await expect(student.getByText(/100\/100/).first()).toBeVisible();
  } finally {
    await tc.close();
    await sc.close();
  }
});
test('teacher application moves from pending to history and mobile panels fit the viewport', async ({
  browser,
}) => {
  const tc = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const ac = await browser.newContext();
  const teacher = await tc.newPage();
  const admin = await ac.newPage();
  try {
    await login(teacher, 'teacher');
    await teacher.goto('/teacher/availability');
    await teacher
      .getByLabel('Giới thiệu chuyên môn', { exact: true })
      .fill('TESOL teacher with structured one-to-one English teaching experience.');
    await teacher.getByLabel('Học vấn', { exact: true }).fill('Bachelor of English');
    await teacher.getByLabel('Chứng chỉ (mỗi dòng một chứng chỉ)', { exact: true }).fill('TESOL');
    await teacher.getByRole('button', { name: 'Gửi hồ sơ', exact: true }).click();
    await expect(teacher.getByText('Hồ sơ đang chờ duyệt (1)', { exact: true })).toBeVisible();
    await login(admin, 'admin');
    await admin.goto('/admin/teachers');
    await admin.getByRole('button', { name: 'Xem hồ sơ & xét duyệt', exact: true }).click();
    await admin
      .getByRole('dialog')
      .getByRole('button', { name: 'Xác nhận quyết định', exact: true })
      .click();
    await expect(
      admin.getByRole('button', { name: 'Xem hồ sơ & xét duyệt', exact: true }),
    ).toHaveCount(0);
    await admin.locator('summary').filter({ hasText: 'Lịch sử hồ sơ đã xử lý' }).click();
    await expect(admin.getByText('Đã phê duyệt', { exact: true })).toBeVisible();
    await teacher.reload();
    expect(
      await teacher.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
    ).toBe(true);
    await teacher.screenshot({
      path: 'test-results/continuity-teacher-mobile.png',
      fullPage: true,
    });
  } finally {
    await tc.close();
    await ac.close();
  }
});
test('student can take a full diagnostic, receive a result and see retained-path proposals', async ({
  browser,
}) => {
  const sc = await browser.newContext();
  const ac = await browser.newContext();
  const student = await sc.newPage();
  const admin = await ac.newPage();
  try {
    await login(admin, 'admin');
    const token = await admin.evaluate(
      () => sessionStorage.getItem('we-access-token') || localStorage.getItem('we-access-token'),
    );
    const bankResponse = await admin.request.get('/api/v1/learning-paths/level-bank', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const bank = (await bankResponse.json()).data as {
      id: string;
      options: string[];
      correct: number;
    }[];
    await login(student, 'student');
    await student.goto('/student/path?tab=assessment');
    const started = student.waitForResponse(
      (r) => r.url().endsWith('/level-tests/start') && r.request().method() === 'POST',
    );
    await student.getByRole('button', { name: 'Bắt đầu kiểm tra', exact: true }).click();
    const response = await started;
    const questions = (await response.json()).data.questions as { id: string; prompt: string }[];
    expect(questions).toHaveLength(30);
    for (const [index, question] of questions.entries()) {
      const answer = bank.find((item) => item.id === question.id)!;
      await student
        .locator('#assessment-panel fieldset:visible')
        .getByRole('radio', { name: answer.options[answer.correct], exact: true })
        .check();
      if (index < questions.length - 1)
        await student.getByRole('button', { name: 'Câu tiếp', exact: true }).click();
    }
    const submitted = student.waitForResponse(
      (response) =>
        response.url().includes('/level-tests/') &&
        response.url().endsWith('/submit') &&
        response.request().method() === 'POST',
    );
    await student.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    const submission = await submitted;
    expect(submission.status()).toBe(200);
    const result = (await submission.json()).data;
    expect(result.correct).toBe(30);
    await expect(student.locator('#assessment-panel')).toContainText(
      result.level + ' · 30/30 câu đúng',
    );
    await expect(
      student.getByRole('heading', { name: 'Kiểm tra trình độ', exact: true }),
    ).toBeVisible();
    await student.screenshot({ path: 'test-results/continuity-level-result.png', fullPage: true });
  } finally {
    await sc.close();
    await ac.close();
  }
});
test('student proposes the first lesson and teacher approval updates both schedules', async ({
  browser,
}) => {
  const sc = await browser.newContext();
  const tc = await browser.newContext();
  const ac = await browser.newContext();
  const student = await sc.newPage();
  const teacher = await tc.newPage();
  const admin = await ac.newPage();
  try {
    await login(admin, 'admin');
    await login(teacher, 'teacher', 'teacher2@example.com');
    const adminToken = await admin.evaluate(
      () => sessionStorage.getItem('we-access-token') || localStorage.getItem('we-access-token'),
    );
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };
    const teachers = (
      await (await admin.request.get('/api/v1/teachers', { headers: adminHeaders })).json()
    ).data.items as { userId: string; fullName: string }[];
    const coach = teachers.find((item) => item.fullName === 'Coach Daniel Miller')!;
    await admin.request.put(`/api/v1/teachers/${coach.userId}`, {
      headers: adminHeaders,
      data: { maxStudents: 3 },
    });
    const courses = (
      await (await admin.request.get('/api/v1/courses', { headers: adminHeaders })).json()
    ).data as { id: string }[];
    const pack = await admin.request.post('/api/v1/courses/packages', {
      headers: adminHeaders,
      data: {
        courseId: courses[0].id,
        code: 'CONTINUITY-BROWSER-60',
        name: 'Giao tiếp công sở · 6 buổi',
        sessionsCount: 6,
        durationMinutes: 60,
        validityDays: 90,
        priceVnd: 1000000,
      },
    });
    expect(pack.status()).toBe(201);
    const packData = (await pack.json()).data;
    await student.goto('/auth/login');
    expect(
      (
        await student.request.post('/api/v1/auth/register', {
          data: {
            fullName: 'Nguyễn Bảo Ngọc',
            email: 'bao.ngoc.nguyen@example.com',
            password: 'Student@123456',
            goalType: 'communication',
          },
        })
      ).status(),
    ).toBe(201);
    await student.locator('#login-email').fill('bao.ngoc.nguyen@example.com');
    await student.locator('#login-password').fill('Student@123456');
    await student.locator('button[type="submit"]').click();
    await student.waitForURL(/\/student/);
    const studentToken = await student.evaluate(
      () => sessionStorage.getItem('we-access-token') || localStorage.getItem('we-access-token'),
    );
    const studentHeaders = { Authorization: `Bearer ${studentToken}` };
    const enrollment = await student.request.post('/api/v1/enrollments', {
      headers: studentHeaders,
      data: { packageId: packData.id ?? packData._id, teacherId: coach.userId },
    });
    expect(enrollment.status()).toBe(201);
    const data = (await enrollment.json()).data;
    expect(
      (
        await admin.request.post(`/api/v1/payments/${data.payment.id}/confirm`, {
          headers: adminHeaders,
          data: {},
        })
      ).status(),
    ).toBe(200);
    await student.goto('/student/booking');
    await student.getByRole('button', { name: 'Học dài hạn', exact: true }).click();
    const studentPanel = student.locator('.continuity-panel').filter({
      has: student.getByRole('heading', { name: 'Đồng hành theo lộ trình', exact: true }),
    });
    await studentPanel
      .getByLabel('Xem lịch từ ngày', { exact: true })
      .fill(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
    await expect(studentPanel.getByLabel('Khung giờ còn trống').locator('option')).not.toHaveCount(
      1,
    );
    await studentPanel.getByLabel('Khung giờ còn trống').selectOption({ index: 1 });
    await studentPanel.getByRole('button', { name: 'Xác nhận lựa chọn', exact: true }).click();
    await expect(studentPanel.getByText('Yêu cầu chờ xác nhận (1)', { exact: true })).toBeVisible();
    const before = await student.request.get('/api/v1/sessions', { headers: studentHeaders });
    expect((await before.json()).data.items).toHaveLength(0);
    await teacher.goto('/teacher/students?tab=requests');
    const teacherPanel = teacher.locator('.continuity-panel').filter({
      has: teacher.getByRole('heading', { name: 'Đồng hành theo lộ trình', exact: true }),
    });
    await teacherPanel.getByRole('button', { name: 'Chấp nhận và tạo lịch', exact: true }).click();
    await expect(teacherPanel.getByText('Yêu cầu chờ xác nhận (0)', { exact: true })).toBeVisible();
    const established = (
      await (await student.request.get('/api/v1/sessions', { headers: studentHeaders })).json()
    ).data.items;
    expect(established).toHaveLength(1);
    await expect(student.getByRole('button', { name: /^Lịch học \(1\)/ })).toBeVisible();
    await teacher.goto('/teacher');
    await expect(teacher.getByText('Nguyễn Bảo Ngọc', { exact: false }).first()).toBeVisible();
  } finally {
    await sc.close();
    await tc.close();
    await ac.close();
  }
});

test('teacher can finish a classroom and save the actual post-lesson evaluation', async ({
  browser,
}) => {
  const tc = await browser.newContext();
  const sc = await browser.newContext();
  const teacher = await tc.newPage();
  const student = await sc.newPage();
  try {
    await login(teacher, 'teacher');
    await login(student, 'student');
    const studentToken = await student.evaluate(
      () => sessionStorage.getItem('we-access-token') || localStorage.getItem('we-access-token'),
    );
    const headers = { Authorization: `Bearer ${studentToken}` };
    const sessions = (await (await student.request.get('/api/v1/sessions', { headers })).json())
      .data.items as { id: string; roomCode: string }[];
    const session = sessions.find((item) => item.roomCode === 'WEBENG-DEMO-LIVE-1')!;
    await teacher.goto(`/classroom/${session.id}`);
    expect(
      (await student.request.post(`/api/v1/sessions/${session.id}/join`, { headers })).status(),
    ).toBe(200);
    await teacher.getByText('Công cụ video', { exact: true }).click();
    await teacher.getByTitle('Kết thúc buổi học', { exact: true }).click();
    await teacher.getByRole('button', { name: 'Kết thúc & Đánh giá ngay', exact: true }).click();
    const dialog = teacher.getByRole('dialog', {
      name: 'Đánh giá học viên & Cập nhật tiến độ 7 kỹ năng',
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Nhận xét & Bài tập về nhà', exact: true }).click();
    await dialog
      .getByPlaceholder('Học viên hoàn thành buổi học...', { exact: true })
      .fill('The learner practiced topic vocabulary and improved their explanations.');
    const saved = teacher.waitForResponse(
      (response) =>
        response.url().endsWith(`/reports/sessions/${session.id}`) &&
        response.request().method() === 'PUT',
    );
    await dialog
      .getByRole('button', { name: 'Lưu đánh giá & Cập nhật tiến độ', exact: true })
      .click();
    const response = await saved;
    expect(response.status()).toBe(200);
    expect((await response.json()).data.engagementRating).toBe(5);
    const report = await student.request.get(`/api/v1/reports/sessions/${session.id}`, { headers });
    expect((await report.json()).data.report.summary).toContain('practiced topic vocabulary');
  } finally {
    await tc.close();
    await sc.close();
  }
});
