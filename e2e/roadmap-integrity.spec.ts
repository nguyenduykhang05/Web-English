import { test, expect, type Page } from './fixtures';
test.use({ actionTimeout: 15000 });
async function login(page: Page, role: 'student' | 'teacher' | 'admin') {
  await page.goto('/auth/login');
  await page.locator('#login-email').fill(`${role}@example.com`);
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
async function token(page: Page) {
  return page.evaluate(
    () => sessionStorage.getItem('we-access-token') || localStorage.getItem('we-access-token'),
  );
}
test('student and teacher see evidence, missing coverage and a guarded completion action', async ({
  browser,
}) => {
  const sc = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const tc = await browser.newContext();
  const student = await sc.newPage();
  const teacher = await tc.newPage();
  try {
    await login(student, 'student');
    await student.goto('/student/path?tab=plan');
    await student.getByText('Căn cứ đánh giá & điều chỉnh', { exact: true }).click();
    const monitoring = student.getByRole('region', {
      name: 'Giám sát lộ trình theo dữ liệu thực tế',
    });
    await expect(
      monitoring.getByRole('heading', { name: 'Theo dõi học tập thực tế', exact: true }),
    ).toBeVisible();
    await monitoring.getByText('Điều kiện đạt và chuyển chặng', { exact: true }).click();
    await expect(monitoring.getByText(/Cần .* đánh giá kỹ năng/).first()).toBeVisible();
    expect(
      await student.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
    ).toBe(true);
    await student.screenshot({ path: 'test-results/roadmap-evidence-mobile.png', fullPage: true });
    await login(teacher, 'teacher');
    await teacher.goto('/teacher/students?tab=path');
    await expect(teacher.locator('main h1')).toHaveCount(1);
    const pathResponse = await student.request.get('/api/v1/learning-paths/me', {
      headers: { Authorization: `Bearer ${await token(student)}` },
    });
    expect(pathResponse.status()).toBe(200);
    const path = (await pathResponse.json()).data;
    const premature = await teacher.request.put(`/api/v1/learning-paths/${path._id}/plan`, {
      headers: { Authorization: `Bearer ${await token(teacher)}` },
      data: {
        milestones: path.milestones.map((stage: { status: string }, index: number) =>
          index === 0 ? { ...stage, status: 'completed' } : stage,
        ),
      },
    });
    expect(premature.status()).toBe(409);
    expect((await premature.json()).error.code).toBe('EVIDENCE_REQUIRED');
    await expect(teacher.getByRole('spinbutton', { name: /^Buổi đã hoàn thành/ })).toHaveCount(0);
  } finally {
    await sc.close();
    await tc.close();
  }
});
test('a newly registered learner is not shown a fabricated roadmap before assessment', async ({
  page,
}) => {
  const email = `roadmap-new-${Date.now()}@test.local`;
  expect(
    (
      await page.request.post('/api/v1/auth/register', {
        data: {
          fullName: 'New roadmap learner',
          email,
          password: 'Student@123456',
          goalType: 'communication',
        },
      })
    ).status(),
  ).toBe(201);
  await page.goto('/auth/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill('Student@123456');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/student/);
  await page.goto('/student/path?tab=plan');
  await expect(
    page.getByRole('heading', { name: 'Chưa có kế hoạch học 1-1', exact: true }),
  ).toBeVisible();
  const path = await page.request.get('/api/v1/learning-paths/me', {
    headers: { Authorization: `Bearer ${await token(page)}` },
  });
  expect((await path.json()).data).toBeNull();
});
test('placement grading sends only explicitly assessed skills and leaves the roadmap awaiting review', async ({
  browser,
}) => {
  const ac = await browser.newContext();
  const sc = await browser.newContext();
  const tc = await browser.newContext();
  const admin = await ac.newPage();
  const student = await sc.newPage();
  const teacher = await tc.newPage();
  try {
    await login(admin, 'admin');
    await login(student, 'student');
    await login(teacher, 'teacher');
    const ah = { Authorization: `Bearer ${await token(admin)}` };
    const sh = { Authorization: `Bearer ${await token(student)}` };
    const created = await admin.request.post('/api/v1/learning-paths/placement-tests', {
      headers: ah,
      data: {
        title: 'Evidence-only placement browser',
        targetGoal: 'ielts',
        sections: [
          {
            id: 'reading',
            partNumber: 1,
            title: 'Reading',
            questions: [
              {
                id: 'question',
                order: 1,
                prompt: 'Write the correct word.',
                questionType: 'fill_in_blank',
                correctAnswer: 'apple',
              },
            ],
          },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const testId = (await created.json()).data._id;
    const submitted = await student.request.post(
      '/api/v1/learning-paths/placement-submissions/confirm',
      { headers: sh, data: { testId, answers: { question: 'apple' } } },
    );
    expect(submitted.status()).toBe(201);
    const id = (await submitted.json()).data._id;
    const teacherToken = await token(teacher);
    const teacherId = JSON.parse(
      Buffer.from(teacherToken!.split('.')[1], 'base64url').toString(),
    ).sub;
    expect(
      (
        await admin.request.post(`/api/v1/learning-paths/placement-submissions/${id}/assign`, {
          headers: ah,
          data: { teacherId },
        })
      ).status(),
    ).toBe(200);
    await teacher.goto('/teacher/reports');
    await teacher.getByRole('button', { name: 'Chấm bài kiểm tra đầu vào', exact: false }).click();
    await teacher
      .getByRole('button', { name: 'Xem bài làm & Gửi lời khuyên →', exact: true })
      .first()
      .click();
    const dialog = teacher.getByRole('dialog', {
      name: 'Đánh giá đầu vào của học viên',
      exact: true,
    });
    await expect(dialog.getByPlaceholder('Chưa đánh giá', { exact: true })).toHaveCount(7);
    await dialog.getByRole('spinbutton', { name: 'Đọc', exact: true }).fill('88');
    await dialog
      .locator('textarea')
      .fill('The learner demonstrated reading accuracy; the other skills need direct assessment.');
    await dialog.locator('#select-cefr').selectOption('B2');
    await dialog.getByRole('checkbox').check();
    const graded = teacher.waitForResponse(
      (response) =>
        response.url().endsWith(`/${id}/grade`) && response.request().method() === 'POST',
    );
    await dialog
      .getByRole('button', { name: 'Lưu nhận xét & Gửi kết quả về Admin & Học viên', exact: true })
      .click();
    const response = await graded;
    expect(response.status()).toBe(200);
    const body = response.request().postDataJSON();
    expect(body.skillScores).toEqual({ reading: 88 });
    expect(body.approveLearningPath).toBe(false);
  } finally {
    await ac.close();
    await sc.close();
    await tc.close();
  }
});
