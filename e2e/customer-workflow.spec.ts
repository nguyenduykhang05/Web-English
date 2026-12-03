import { test, expect, type Page } from './fixtures';

async function login(page: Page, role: 'teacher' | 'student') {
  await page.goto('/auth/login');
  await page.locator('#login-email').fill(`${role}@example.com`);
  await page
    .locator('#login-password')
    .fill(role === 'teacher' ? 'Teacher@123456' : 'Student@123456');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(new RegExp(`/${role}`));
}

test('customer journey: teacher authors exam, student submits, FAIL → remediation → new retake → PASS and result export', async ({
  browser,
}) => {
  const teacherContext = await browser.newContext();
  const studentContext = await browser.newContext();
  const teacher = await teacherContext.newPage();
  const student = await studentContext.newPage();
  try {
    await Promise.all([login(teacher, 'teacher'), login(student, 'student')]);
    await teacher.goto('/teacher/students?tab=exams');
    await teacher.getByRole('button', { name: 'Giao test cuối khóa', exact: true }).click();
    await teacher.locator('#exam-course-title').fill('IELTS: trình bày tiến bộ học tập');
    await teacher.locator('#exam-title').fill('Đánh giá cuối khóa: diễn đạt tiến bộ học tập');
    await teacher
      .locator('#exam-instructions')
      .fill('Answer the question using the vocabulary learned in class.');
    await teacher.locator('#exam-questions').fill('Describe your learning progress in English.');
    const created = teacher.waitForResponse(
      (response) =>
        response.url().endsWith('/final-exams') && response.request().method() === 'POST',
    );
    await teacher.getByRole('button', { name: 'Xác nhận giao bài test', exact: true }).click();
    const examResponse = await created;
    expect(examResponse.status()).toBe(201);
    const examId = (await examResponse.json()).data.id as string;
    await student.goto('/student/path?tab=assessment');
    await student.getByText('Bài kiểm tra do giáo viên giao', { exact: true }).click();
    await student
      .getByTestId(`course-exam-${examId}`)
      .getByRole('button', { name: 'Làm & Nộp bài test cuối khóa' })
      .click();
    await student
      .getByLabel('Describe your learning progress in English.')
      .fill('I can communicate better after practicing with my teacher.');
    await student.getByRole('button', { name: 'Nộp bài kiểm tra cuối khóa', exact: true }).click();
    await expect(student.getByTestId(`course-exam-${examId}`)).toContainText('Chờ giáo viên chấm');

    await teacher.reload();
    await teacher
      .getByTestId(`course-exam-${examId}`)
      .getByRole('button', { name: 'Chấm & Trả kết quả', exact: true })
      .click();
    await expect(
      teacher.getByText('I can communicate better after practicing with my teacher.', {
        exact: true,
      }),
    ).toBeVisible();
    await teacher.locator('#grade-exam-score').fill('50');
    await teacher.getByLabel('Điểm cuối khóa Viết', { exact: false }).fill('50');
    await teacher
      .locator('#grade-exam-eval')
      .fill('Needs further practice with coherent written responses and tense control.');
    await teacher
      .locator('#grade-exam-next-steps')
      .fill('Practice writing a paragraph with supporting examples before the next assessment.');
    const gradeResponse1 = teacher.waitForResponse(
      (response) => response.url().endsWith('/grade') && response.request().method() === 'POST',
    );
    await teacher.getByRole('button', { name: 'Chấm & Trả kết quả ngay', exact: true }).click();
    const graded1 = await gradeResponse1;
    expect(graded1.status(), await graded1.text()).toBe(200);
    expect((await graded1.json()).data.status).toBe('graded');
    await expect(teacher.getByTestId(`course-exam-${examId}`)).toContainText('CHƯA ĐẠT');
    await teacher
      .getByTestId(`course-exam-${examId}`)
      .getByRole('button', { name: 'Soạn đề thi lại' })
      .click();
    await teacher
      .locator('#exam-questions')
      .fill('Explain a challenge you overcame when learning English.');
    const retake = teacher.waitForResponse(
      (response) =>
        response.url().endsWith(`/${examId}/retake`) && response.request().method() === 'POST',
    );
    await teacher.getByRole('button', { name: 'Xác nhận giao bài test', exact: true }).click();
    const retakeResponse = await retake;
    expect(retakeResponse.status()).toBe(201);
    const retakeExam = (await retakeResponse.json()).data as { id: string; title: string };
    const retakeId = retakeExam.id;
    await student.reload();
    await student.getByText('Bài kiểm tra do giáo viên giao', { exact: true }).click();
    await student
      .getByTestId(`course-exam-${retakeId}`)
      .getByRole('button', { name: 'Làm & Nộp bài test cuối khóa' })
      .click();
    await student
      .getByLabel('Explain a challenge you overcame when learning English.')
      .fill('I practiced every day, asked my teacher for feedback and improved my confidence.');
    await student.getByRole('button', { name: 'Nộp bài kiểm tra cuối khóa', exact: true }).click();
    await expect(student.getByTestId(`course-exam-${retakeId}`)).toContainText(
      'Chờ giáo viên chấm',
    );
    await teacher.reload();
    await teacher
      .getByTestId(`course-exam-${retakeId}`)
      .getByRole('button', { name: 'Chấm & Trả kết quả', exact: true })
      .click();
    await teacher.locator('#grade-exam-score').fill('85');
    await teacher.getByLabel('Điểm cuối khóa Viết', { exact: false }).fill('85');
    await teacher
      .locator('#grade-exam-eval')
      .fill('Clear improvement, coherent explanations and evidence of practice.');
    const gradeResponse2 = teacher.waitForResponse(
      (response) => response.url().endsWith('/grade') && response.request().method() === 'POST',
    );
    await teacher.getByRole('button', { name: 'Chấm & Trả kết quả ngay', exact: true }).click();
    const graded2 = await gradeResponse2;
    expect(graded2.status(), await graded2.text()).toBe(200);
    expect((await graded2.json()).data.status).toBe('graded');
    await expect(teacher.getByTestId(`course-exam-${retakeId}`)).toContainText('ĐẠT');
    await student.goto('/student/progress');
    const result = student.getByRole('article').filter({
      has: student.getByText(retakeExam.title, { exact: true }),
    });
    await expect(result).toContainText('Đạt yêu cầu');
    await expect(result.getByRole('cell', { name: '85', exact: true })).toBeVisible();
    await expect(result.getByText(/EMAIL.*Gửi thử \(mô phỏng\)/).first()).toBeVisible();
    const download = student.waitForEvent('download');
    await result.getByRole('button', { name: 'Tải phiếu kết quả (CSV)' }).click();
    expect((await download).suggestedFilename()).toContain('ket-qua-');
  } finally {
    await teacherContext.close();
    await studentContext.close();
  }
});

test('learning goals, course assessments and progress stay usable on a phone', async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await login(page, 'student');
    await page.goto('/student/path');
    await page.getByRole('link', { name: 'Mục tiêu học tập', exact: true }).click();
    await expect(page.locator('#learning-goal-type')).toBeVisible();
    await page.getByRole('link', { name: 'Kiểm tra năng lực', exact: true }).click();
    await page.getByText('Bài kiểm tra do giáo viên giao', { exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Bài kiểm tra cuối khóa & thi lại' }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(2);
    await page.goto('/student/progress');
    await expect(page.getByRole('heading', { name: 'Kết quả học tập', exact: true })).toBeVisible();
    await expect(page.locator('main h1')).toHaveCount(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(2);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
