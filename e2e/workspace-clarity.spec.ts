import { test, expect, type Page } from './fixtures';
async function login(page: Page, email: string, password: string, role: string) {
  await page.goto('/auth/login');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(new RegExp('/' + role + '$'));
}
test('fresh learner sees the academic steps without invented results', async ({
  page,
  request,
}) => {
  const email = 'fresh-clarity-' + Date.now() + '@example.test';
  const created = await request.post('http://127.0.0.1:4010/api/v1/auth/register', {
    data: { email, password: 'Learner@123456', fullName: 'Fresh learner' },
  });
  expect(created.status()).toBe(201);
  await login(page, email, 'Learner@123456', 'student');
  await expect(page.getByText('Chưa đánh giá', { exact: true })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Điều hướng chính' })
    .getByRole('link', { name: 'Lộ trình', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Chưa có lộ trình học' })).toBeVisible();
  await page.getByRole('link', { name: 'Mục tiêu học tập', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Lưu mục tiêu' })).toBeVisible();
  await page.getByRole('link', { name: 'Kiểm tra năng lực', exact: true }).click();
  await page.getByText('Bài kiểm tra do giáo viên giao', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Bài đánh giá có giáo viên chấm' })).toBeVisible();
  await page.goto('/student/booking');
  await expect(page.locator('main h1')).toHaveCount(1);
  await page.getByRole('button', { name: 'Đặt lịch', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Chọn giáo viên & giờ học' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText('LĐ120510');
  await page.getByRole('button', { name: 'Học dài hạn', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Đồng hành theo lộ trình', exact: true }),
  ).toBeVisible();
  await page.goto('/student/billing');
  await expect(page.getByRole('link', { name: 'Xem lộ trình học', exact: true })).toBeVisible();
  await expect(page.locator('main')).not.toContainText('TOEIC Roadmap At WebEnglish');
  await expect(page.locator('#roadmap-section')).toHaveCount(0);
});
test('admin can create a real course, add a package and open registration', async ({ page }) => {
  await login(page, 'admin@example.com', 'Admin@123456', 'admin');
  await page.goto('/admin/enrollments');
  await expect(page.locator('main')).not.toContainText('Số dư sổ cái Minh Anh');
  await page.goto('/admin/courses');
  await page.getByRole('button', { name: 'Tạo khóa học', exact: true }).click();
  const course = page.getByRole('dialog');
  const slug = 'clarity-course-' + Date.now();
  await course.getByLabel('Tên khóa học', { exact: true }).fill('Course for clarity workflow');
  await course.getByLabel('Mã đường dẫn', { exact: true }).fill(slug);
  await course.getByLabel('Mục đích học', { exact: true }).selectOption('communication');
  await course.getByLabel('Trình độ khóa học', { exact: true }).selectOption('A2');
  await course
    .getByLabel('Nội dung khóa học', { exact: true })
    .fill('Practice everyday conversations with a teacher.');
  await course.getByRole('button', { name: 'Tạo khóa học', exact: true }).click();
  await expect(course).not.toBeVisible();
  const card = page.getByRole('row').filter({ hasText: 'Course for clarity workflow' });
  await card.getByRole('button', { name: 'Thêm gói', exact: true }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Mã gói', { exact: true }).fill('CLARITY-' + Date.now());
  await modal.getByLabel('Tên gói', { exact: true }).fill('Verified 6-session package');
  await modal.getByLabel('Số buổi', { exact: true }).fill('6');
  await modal.getByLabel('Học phí trọn gói (đ)', { exact: true }).fill('900000');
  await modal.getByRole('button', { name: 'Tạo gói học', exact: true }).click();
  await expect(modal).not.toBeVisible();
  await card.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
  await modal.getByLabel('Trạng thái đăng ký').selectOption('published');
  await modal.getByRole('button', { name: 'Lưu khóa học', exact: true }).click();
  await expect(card.getByText('Đang mở đăng ký', { exact: true })).toBeVisible();
  await page.goto('/families');
  await expect(page.getByText('Course for clarity workflow', { exact: true })).toBeVisible();
});
test('an API failure does not replace records with sample courses', async ({ page }) => {
  await login(page, 'admin@example.com', 'Admin@123456', 'admin');
  await page.route('**/api/v1/courses?includeUnpublished=true', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: { message: 'Cannot load catalog' } }),
    }),
  );
  await page.goto('/admin/courses');
  await expect(page.locator('main')).not.toContainText('IELTS Speaking Mastery');
  await expect(page.getByRole('alert')).toContainText('Cannot load catalog');
});
test('all roles have usable mobile navigation and no horizontal overflow', async ({ browser }) => {
  for (const role of ['student', 'teacher', 'admin']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await login(
      page,
      role + '@example.com',
      role === 'admin' ? 'Admin@123456' : role === 'teacher' ? 'Teacher@123456' : 'Student@123456',
      role,
    );
    await expect(page.locator('.hero-learning-image')).toBeVisible();
    await expect(page.locator('.hero-learning-image')).toHaveJSProperty('naturalWidth', 1536);
    await page.getByRole('button', { name: 'Mở menu điều hướng', exact: true }).click();
    await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
    ).toBe(true);
    await context.close();
  }
});

test('assessment shows one question at a time and keeps earlier answers', async ({
  page,
  request,
}) => {
  const email = 'pager-' + Date.now() + '@example.test';
  const response = await request.post('http://127.0.0.1:4010/api/v1/auth/register', {
    data: { email, password: 'Learner@123456', fullName: 'Question pager learner' },
  });
  expect(response.status()).toBe(201);
  await login(page, email, 'Learner@123456', 'student');
  await page.goto('/student/path?tab=assessment');
  await page.getByRole('button', { name: 'Bắt đầu kiểm tra', exact: true }).click();
  const assessment = page.locator('#assessment-panel');
  await expect(assessment.getByText('Câu 1 / 30', { exact: true })).toBeVisible();
  await expect(assessment.locator('fieldset:visible')).toHaveCount(1);
  const firstPrompt = await assessment.locator('legend').innerText();
  await assessment.getByRole('radio').first().check();
  await assessment.getByRole('button', { name: 'Câu tiếp', exact: true }).click();
  await expect(assessment.getByText('Câu 2 / 30', { exact: true })).toBeVisible();
  await assessment.getByRole('button', { name: 'Câu trước', exact: true }).click();
  await expect(assessment.locator('legend')).toHaveText(firstPrompt);
  await expect(assessment.getByRole('radio').first()).toBeChecked();
  await assessment.getByText('Danh sách câu hỏi', { exact: true }).click();
  await assessment.getByRole('button', { name: 'Đến câu 30', exact: true }).click();
  await expect(
    assessment.getByRole('button', { name: 'Làm 29 câu còn thiếu', exact: true }),
  ).toBeVisible();
});

test('teacher can switch tasks without scrolling through unrelated forms', async ({ page }) => {
  await login(page, 'teacher@example.com', 'Teacher@123456', 'teacher');
  await page.goto('/teacher/students?tab=homework');
  await expect(page.getByRole('button', { name: 'Giao bài tập mới', exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Giao test cuối khóa', exact: true }),
  ).not.toBeVisible();
  await page.getByRole('button', { name: 'Giao bài tập mới', exact: true }).click();
  await expect(
    page.getByRole('dialog').getByLabel('Tiêu đề bài tập', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Quản lý học viên' })
    .getByRole('button', { name: 'Kiểm tra', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Giao test cuối khóa', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Giao bài tập mới', exact: true }),
  ).not.toBeVisible();
  await page
    .getByRole('navigation', { name: 'Quản lý học viên' })
    .getByRole('button', { name: 'Lộ trình', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Danh sách chặng & Đề xuất chờ duyệt', exact: true }),
  ).toBeVisible();
});

test('admin settings separates bank details from booking rules', async ({ page }) => {
  await login(page, 'admin@example.com', 'Admin@123456', 'admin');
  await page.goto('/admin/settings');
  await expect(
    page.getByRole('heading', { name: 'Lịch học & vận hành', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Tài khoản nhận học phí', exact: true }),
  ).not.toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Cài đặt hệ thống', exact: true });
  await tabs.getByRole('button', { name: 'Tài khoản nhận học phí', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Tài khoản nhận học phí', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Lịch học & vận hành', exact: true }),
  ).not.toBeVisible();
  await tabs.getByRole('button', { name: 'Lịch sử hoạt động', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lịch sử hoạt động', exact: true })).toBeVisible();
});

test('dashboard visual styles survive a full reload for every role', async ({ browser }) => {
  for (const role of ['student', 'teacher', 'admin']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    await login(
      page,
      role + '@example.com',
      role === 'admin' ? 'Admin@123456' : role === 'teacher' ? 'Teacher@123456' : 'Student@123456',
      role,
    );
    await expect(page.locator('.workspace-hero')).toHaveCSS('display', 'flex');
    await expect(page.locator('.workspace-hero')).toHaveCSS('background-image', /linear-gradient/);
    await page.reload();
    await expect(page.locator('.workspace-hero')).toHaveCSS('background-image', /linear-gradient/);
    await expect(page.locator('.workspace-hero-art')).toBeVisible();
    await expect(page.locator('.hero-learning-image')).toHaveJSProperty('naturalWidth', 1536);
    await expect(page.locator('.workspace-metrics')).toHaveCSS('display', 'grid');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await context.close();
  }
});

test('learner can filter the schedule by date using only recorded classes', async ({ page }) => {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/dashboards/student') && response.status() === 200,
  );
  await login(page, 'student@example.com', 'Student@123456', 'student');
  const dashboard = (await (await responsePromise).json()).data as {
    upcomingSessions: { startAt: string }[];
  };
  const calendar = page.locator('.week-schedule');
  const day = calendar.getByRole('button', { name: /Xem lịch ngày/ }).first();
  const label = await day.getAttribute('aria-label');
  const key = label!.slice(-10);
  const expected = dashboard.upcomingSessions.filter((session) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(session.startAt));
    return (
      ['year', 'month', 'day']
        .map((name) => parts.find((part) => part.type === name)!.value)
        .join('-') === key
    );
  });
  await day.click();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await expect(calendar.locator('.workspace-sessions article')).toHaveCount(
    Math.min(3, expected.length),
  );
  if (!expected.length)
    await expect(
      calendar.getByRole('heading', { name: 'Ngày này chưa có lịch học' }),
    ).toBeVisible();
  await calendar.getByRole('button', { name: 'Tất cả buổi sắp tới' }).click();
  await expect(day).toHaveAttribute('aria-pressed', 'false');
  await expect(calendar.locator('.workspace-sessions article')).toHaveCount(
    Math.min(3, dashboard.upcomingSessions.length),
  );
});

test('the learning overview explains the next step recorded by the server', async ({ page }) => {
  const journeyResponse = page.waitForResponse(
    (response) =>
      response.url().includes('/api/v1/learning-paths/journey/me') && response.status() === 200,
  );
  await login(page, 'student@example.com', 'Student@123456', 'student');
  const journey = (await (await journeyResponse).json()).data as {
    title: string;
    description: string;
    stage: number;
    steps: string[];
  };
  await expect(
    page.locator('.workspace-hero').getByRole('heading', { name: journey.title, exact: true }),
  ).toBeVisible();
  await expect(page.locator('.workspace-hero-copy > p')).toHaveText(journey.description);
  await expect(
    page.getByRole('list', { name: 'Các bước trong hành trình học' }).locator('li'),
  ).toHaveCount(journey.steps.length);
  await expect(page.locator('.desk-journey [aria-current="step"]')).toHaveText(
    journey.steps[journey.stage],
  );
  await expect(page.locator('.dashboard-desk')).toHaveCount(1);
  await expect(page.locator('.desk-rail')).toBeVisible();
});

test('a failed homework request is explained instead of appearing as an empty assignment list', async ({
  page,
}) => {
  await page.route('**/api/v1/curriculum/homework', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: { message: 'Homework unavailable' } }),
    }),
  );
  await login(page, 'student@example.com', 'Student@123456', 'student');
  await expect(
    page.getByText('Chưa tải được danh sách bài tập. Vui lòng thử lại.', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Chưa có bài tập được giao', exact: true }),
  ).not.toBeVisible();
  const metric = page
    .locator('.desk-facts .workspace-metric')
    .filter({ hasText: 'Bài tập cần làm' });
  await expect(metric.locator('strong')).toHaveText('—');
});

test('today remains readable in the dark schedule', async ({ page }) => {
  await login(page, 'student@example.com', 'Student@123456', 'student');
  await page.getByLabel('Tài khoản', { exact: true }).click();
  await page.getByRole('button', { name: 'Giao diện tối', exact: true }).click();
  await page.keyboard.press('Escape');
  const today = page.locator('.week-schedule-strip > button.is-today');
  await expect(today).toBeVisible();
  const contrast = () =>
    today.evaluate((button) => {
      const rgb = (color: string) =>
        color
          .match(/[0-9.]+/g)!
          .slice(0, 3)
          .map(Number);
      const luminance = (values: number[]) =>
        values
          .map((value) => {
            const channel = value / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          })
          .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
      const background = luminance(rgb(getComputedStyle(button).backgroundColor));
      const foreground = luminance(rgb(getComputedStyle(button.querySelector('strong')!).color));
      return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
    });
  await expect.poll(contrast).toBeGreaterThanOrEqual(4.5);
});
