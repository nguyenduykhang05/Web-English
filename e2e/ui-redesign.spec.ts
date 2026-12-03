import { expect, test, type Page } from './fixtures';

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
  await page.waitForURL(new RegExp(`/${role}$`));
}

test('a learner can choose a picture, sign in and flip the word card with the keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('link', { name: 'Học từ mới', exact: true }).click();
  await expect(page).toHaveURL(/\/auth\/login\?activity=words$/);
  await page.getByLabel('Email', { exact: true }).fill('student@example.com');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('Student@123456');
  await page.getByRole('button', { name: 'Hiện mật khẩu' }).click();
  await expect(page.locator('#login-password')).toHaveAttribute('type', 'text');
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/student\/vocab$/);
  await expect(page.getByRole('heading', { name: 'Học từ mới', exact: true })).toBeVisible();
  await expect(page.getByText('Bộ mẫu ·', { exact: false })).toHaveCount(0);
  const flip = page.getByRole('button', { name: /^Lật thẻ / }).first();
  await flip.focus();
  await page.keyboard.press('Space');
  await expect(flip).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Cách ôn')).toHaveValue('flashcard');
  await expect(page.getByRole('button', { name: 'Nghe từ', exact: true })).toBeVisible();
  await expect(
    page.getByText('Tùy chọn thẻ từ', { exact: true }).locator('..'),
  ).not.toHaveAttribute('open', '');
});

test('a student can submit homework on a phone and review the persisted answers', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'student');
  await page.goto('/student/homework');
  const assignment = page
    .locator('section.study-assignment')
    .filter({
      has: page.getByRole('heading', {
        name: 'Demo Part 3 Contrast & Ending Consonant Drills',
        exact: true,
      }),
    });
  await assignment.getByRole('button', { name: 'Làm bài', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'mitigate urban congestion' }).check();
  await dialog.getByRole('textbox', { name: /Điền từ còn thiếu/ }).fill('infrastructure');
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/submit') && response.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Gửi bài cho giáo viên' }).click();
  expect((await saved).status()).toBe(200);
  await page.getByRole('button', { name: 'Đã gửi', exact: true }).click();
  await expect(assignment).toContainText('Đã nộp');
  await page.reload();
  await page.getByRole('button', { name: 'Đã gửi', exact: true }).click();
  await assignment.getByRole('button', { name: 'Xem bài đã gửi' }).click();
  await expect(dialog.getByRole('radio', { name: 'mitigate urban congestion' })).toBeChecked();
  await expect(dialog.getByRole('textbox', { name: /Điền từ còn thiếu/ })).toHaveValue(
    'infrastructure',
  );
});

test('listening opens on one sentence and keeps other practice modes available', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await login(page, 'student');
  await page.goto('/student/lab');
  const mode = page.getByLabel('Cách luyện');
  await expect(mode).toHaveValue('listen');
  const card = page.locator('.listening-card');
  await expect(card.getByRole('button', { name: 'Nghe câu' })).toBeVisible();
  await card.getByRole('button', { name: 'Xem nghĩa' }).click();
  await expect(card.locator('p[lang=vi]')).toBeVisible();
  const firstSentence = await card.locator('[lang=en]').innerText();
  await page.getByRole('button', { name: 'Câu tiếp theo' }).click();
  await expect(card.locator('[lang=en]')).not.toHaveText(firstSentence);
  await expect(card.getByRole('button', { name: 'Xem nghĩa' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await mode.selectOption('dictation');
  await expect(card).toHaveCount(0);
  await page.goto('/student/homework?tab=audio');
  await expect(mode).toHaveValue('shadowing');
  await page.goto('/student/lab?tab=ipa');
  await expect(page.getByRole('heading', { level: 2, name: /IPA/ })).toBeVisible();
});

test('the public menu supports English, keyboard dismissal and links to family information', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Mở menu' });
  await menu.click();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Practice corner' })).toBeVisible();
  await page.getByRole('link', { name: 'Families', exact: true }).click();
  await expect(page).toHaveURL(/\/families$/);
  await page.goto('/#teachers');
  await expect(page).toHaveURL(/\/#teachers$/);
  await expect(page.locator('#teachers h2')).toBeInViewport();
});

test('empty or unavailable homework is never replaced by sample assignments', async ({ page }) => {
  await login(page, 'student');
  await page.route('**/api/v1/curriculum/homework', (route) => route.fulfill({ status: 503 }));
  await page.goto('/student/homework');
  await expect(page.getByRole('alert')).toContainText('Chưa tải được bài tập của em.');
  await page.unroute('**/api/v1/curriculum/homework');
  await page.route('**/api/v1/curriculum/homework', (route) =>
    route.fulfill({ json: { data: [] } }),
  );
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByText('Em không có bài cần làm')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Làm bài', exact: true })).toHaveCount(0);
});

test('student navigation and task panels remain usable at phone, tablet and desktop widths', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page, 'student');
  for (const route of ['/student', '/student/path', '/student/booking', '/student/progress']) {
    await page.goto(route);
    await expect(page.locator('main h1')).toHaveCount(1);
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
      ).toBe(true);
      const menu = page.getByRole('button', { name: 'Mở menu điều hướng', exact: true });
      if (await menu.isVisible()) await menu.click();
      await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toBeVisible();
      if (await page.getByRole('button', { name: 'Đóng menu điều hướng', exact: true }).isVisible())
        await page.getByRole('button', { name: 'Đóng menu điều hướng', exact: true }).click();
    }
  }
  expect(errors).toEqual([]);
});

test('student booking, calendar export and reschedule persist through the current controls', async ({
  page,
}) => {
  await login(page, 'student');
  await page.goto('/student/booking');
  await expect(page.getByRole('heading', { name: 'Lịch học', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Đặt lịch', exact: true }).click();
  await page.getByRole('button', { name: /^\d{2}:\d{2} – \d{2}:\d{2} / }).last().click();
  const booking = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/sessions') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: /^Xác nhận giữ lịch/ }).click();
  const booked = await booking;
  expect(booked.status()).toBe(201);
  const { data } = (await booked.json()) as { data: { sessions: { id: string }[] } };
  await page.getByRole('button', { name: /^Lịch học \(/ }).click();
  await page.getByRole('button', { name: 'Danh sách', exact: true }).click();
  const row = page.locator('.booking-session-row[data-session-id="' + data.sessions[0].id + '"]');
  await expect(row).toBeVisible();
  const download = page.waitForEvent('download');
  await row.getByRole('button', { name: '.ICS', exact: true }).click();
  expect((await download).suggestedFilename()).toMatch(/\.ics$/);
  await row.getByRole('button', { name: 'Đổi lịch', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Xác nhận đổi lịch', exact: true });
  await expect(confirm).toBeDisabled();
  await dialog.locator('.day-picker button').first().click();
  await dialog.locator('.time-picker button:enabled').first().click();
  const changed = page.waitForResponse(
    (response) => response.url().endsWith('/reschedule') && response.request().method() === 'POST',
  );
  await confirm.click();
  expect((await changed).status()).toBe(200);
  await expect(dialog).not.toBeVisible();
});

test('teacher report drafts preserve ratings and vocabulary before saving through the existing API', async ({
  page,
}) => {
  await login(page, 'teacher');
  await page.goto('/teacher/reports');
  await expect(
    page.getByRole('heading', { name: 'Ghi nhận sau buổi học', exact: true }),
  ).toBeVisible();
  await expect(page.locator('form button[type="submit"]')).toBeEnabled();
  await page
    .locator('#report-summary')
    .fill('Con đã cố gắng đọc trọn câu. Tiếp tục luyện âm cuối nhé.');
  await page
    .getByRole('button', { name: 'Nghe (Listening): 4/5, 80/100 điểm', exact: true })
    .click();
  await page.getByLabel('Từ tiếng Anh', { exact: true }).fill('apple');
  await page.getByLabel('Nghĩa hoặc cách sửa', { exact: true }).fill('quả táo');
  await page.getByRole('button', { name: 'Thêm từ', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu nháp trên thiết bị', exact: true }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Khôi phục nháp', exact: true }).click();
  await expect(page.locator('#report-summary')).toHaveValue(
    'Con đã cố gắng đọc trọn câu. Tiếp tục luyện âm cuối nhé.',
  );
  await expect(
    page.getByRole('button', { name: 'Nghe (Listening): 4/5, 80/100 điểm', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.report-vocab')).toContainText('apple');
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes('/api/v1/reports/sessions/') && response.request().method() === 'PUT',
  );
  await page.locator('form button[type="submit"]').click();
  const reportResponse = await saved;
  if (reportResponse.status() === 403) {
    // Seeded historical reports may be outside the configured editing window.
    expect((await reportResponse.json()).error.code).toBe('REPORT_EDIT_EXPIRED');
  } else {
    expect(reportResponse.status()).toBe(200);
  }
  const payload = reportResponse.request().postDataJSON() as {
    skillRatings: Record<string, number>;
    vocabItems: { term: string; correction: string }[];
  };
  expect(payload.skillRatings).toEqual({ listening: 80 });
  expect(payload.vocabItems).toContainEqual({ term: 'apple', correction: 'quả táo' });
});

test('admin overview loads recorded statistics and opens the actual schedule', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page, 'admin');
  await expect(
    page.getByRole('heading', { name: 'Tổng quan quản trị', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.desk-facts .workspace-metric')).toHaveCount(4);
  await expect(
    page.getByRole('heading', { name: 'Chất lượng cần theo dõi', exact: true }),
  ).toBeVisible();
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(
      true,
    );
  }
  await page.getByRole('link', { name: 'Mở lịch học', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/schedule$/);
  await expect(page.locator('main h1')).toHaveCount(1);
  expect(errors).toEqual([]);
});
