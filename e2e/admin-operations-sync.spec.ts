import { test, expect, type Page } from './fixtures';

async function login(page: Page, role: 'admin' | 'teacher' = 'admin') {
  await page.goto('/auth/login');
  await page.locator('#login-email').fill(role + '@example.com');
  await page.locator('#login-password').fill(role === 'admin' ? 'Admin@123456' : 'Teacher@123456');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('/' + role + '$'));
  return {
    Authorization:
      'Bearer ' + (await page.evaluate(() => sessionStorage.getItem('we-access-token'))),
  };
}

test('merged admin operations preserve review notes, atomic settings and the selected learner scope', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const headers = await login(page);
  const more = page.locator('.workspace-nav-more');
  await more.locator('summary').click();
  await more.getByRole('link', { name: /Chất lượng giảng dạy/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Chất lượng giảng dạy', exact: true }),
  ).toBeVisible();
  const firstAlert = page
    .locator('.ops-row')
    .filter({ has: page.getByRole('button', { name: 'Tiếp nhận', exact: true }) })
    .first();
  const title = await firstAlert.locator('strong').first().innerText();
  await firstAlert.getByRole('button', { name: 'Tiếp nhận', exact: true }).click();
  const alert = page.locator('.ops-row').filter({ has: page.getByText(title, { exact: true }) });
  await alert.getByRole('button', { name: 'Hoàn tất', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Hoàn tất xử lý cảnh báo' });
  await expect(dialog.getByRole('button', { name: 'Xác nhận hoàn tất' })).toBeDisabled();
  const note = 'Đã trao đổi với giáo viên và kiểm tra nhận xét của buổi học.';
  await dialog.getByLabel('Kết quả xử lý').fill(note);
  await dialog.getByRole('button', { name: 'Xác nhận hoàn tất' }).click();
  await expect(dialog).not.toBeVisible();
  const alerts = await page.request.get('/api/v1/quality/alerts?limit=50', { headers });
  expect(alerts.status()).toBe(200);
  expect(
    (await alerts.json()).data.items.find((item: { title: string }) => item.title === title),
  ).toMatchObject({ status: 'resolved', resolutionNote: note });

  await page.goto('/admin/automation');
  const deadline = page.getByLabel('Hạn nộp nhận xét sau buổi học (giờ)', { exact: true });
  await expect(deadline).toHaveValue('24');
  await deadline.fill('30');
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/settings/batch') && response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Lưu quy tắc tự động', exact: true }).click();
  const savedResponse = await saved;
  expect(savedResponse.status()).toBe(200);
  expect(savedResponse.request().postDataJSON().updates).toContainEqual({
    key: 'policies.reportDueHours',
    value: { hours: 30 },
  });
  await page.reload();
  await expect(deadline).toHaveValue('30');
  const reminders = page.locator('.ops-row').filter({ hasText: 'Nhắc lịch học tự động' });
  const ran = page.waitForResponse((response) =>
    response.url().endsWith('/settings/automation/run'),
  );
  await reminders.getByRole('button', { name: 'Chạy ngay', exact: true }).click();
  expect((await ran).status()).toBe(200);

  await page.goto('/admin/ai');
  await expect(
    page.getByRole('heading', { name: 'Trợ lý AI & Kiểm duyệt', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.goto('/admin/students');
  const scoped = page.waitForResponse((response) =>
    response.url().includes('/sessions?studentId='),
  );
  await page.getByRole('button', { name: 'Xem hồ sơ', exact: true }).first().click();
  const response = await scoped;
  expect(response.status()).toBe(200);
  const studentId = new URL(response.url()).searchParams.get('studentId');
  const sessions: { studentId: string }[] = (await response.json()).data.items;
  expect(sessions.every((session) => session.studentId === studentId)).toBe(true);
  await expect(
    page.getByRole('heading', { name: 'Lộ trình & tiến độ học', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lộ trình cá nhân', exact: true })).toBeVisible();
});

test('the merged teacher final review is reachable from the shared top navigation', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page, 'teacher');
  await page
    .getByRole('navigation', { name: 'Điều hướng chính', exact: true })
    .getByRole('link', { name: 'Đánh giá cuối khóa', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Đánh giá cuối khóa', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});
