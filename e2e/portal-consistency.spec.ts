import { test, expect, type Page } from './fixtures';
import type { ApiEnrollmentDto, ApiSessionDto, ApiTeacherDto } from '../apps/web/src/lib/apiClient';

async function signIn(
  page: Page,
  role: 'admin' | 'teacher' | 'student',
  email = role + '@example.com',
) {
  await page.goto('/auth/login');
  await page.locator('#login-email').fill(email);
  await page
    .locator('#login-password')
    .fill(
      role === 'admin' ? 'Admin@123456' : role === 'teacher' ? 'Teacher@123456' : 'Student@123456',
    );
  const loaded = page.waitForResponse((response) => response.url().endsWith('/dashboards/' + role));
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  expect((await loaded).status()).toBe(200);
  await expect(page).toHaveURL(new RegExp('/' + role + '$'));
  await expect(page.locator('main h1')).toHaveCount(1);
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
  return {
    Authorization:
      'Bearer ' + (await page.evaluate(() => sessionStorage.getItem('we-access-token'))),
  };
}

test('three portals present consistent navigation and remain usable across screen sizes and themes', async ({
  browser,
}, testInfo) => {
  const errors: string[] = [];
  for (const role of ['student', 'teacher', 'admin'] as const) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(role + ': ' + error.message));
    await page.addInitScript(() => localStorage.setItem('we-theme', 'light'));
    try {
      await signIn(page, role);
      await expect(
        page.getByRole('navigation', { name: 'Điều hướng chính', exact: true }),
      ).toBeVisible();
      await page.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(role + '-desktop.png'),
        fullPage: true,
      });
      for (const width of [390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
          role + ' / ' + width,
        ).toBe(true);
        if (width === 390)
          await page.screenshot({
            animations: 'disabled',
            path: testInfo.outputPath(role + '-phone.png'),
            fullPage: true,
          });
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await page.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(role + '-dark.png'),
        fullPage: true,
      });
      await expect(page.getByRole('alert')).toHaveCount(0);
    } finally {
      await context.close();
    }
  }
  expect(errors).toEqual([]);
});

test('an admin teacher transfer stays consistent in both teacher portals and the student schedule without reloading', async ({
  browser,
}) => {
  const contexts = await Promise.all(Array.from({ length: 4 }, () => browser.newContext()));
  const [admin, previousTeacher, nextTeacher, student] = await Promise.all(
    contexts.map((context) => context.newPage()),
  );
  try {
    const headers = await signIn(admin, 'admin');
    const enrollmentsRes = await admin.request.get('/api/v1/enrollments', { headers });
    const sessionRes = await admin.request.get('/api/v1/sessions?view=upcoming&limit=100', {
      headers,
    });
    const teacherRes = await admin.request.get('/api/v1/teachers?limit=100', { headers });
    const enrollments: ApiEnrollmentDto[] = (await enrollmentsRes.json()).data;
    const sessions: ApiSessionDto[] = (await sessionRes.json()).data.items;
    const teachers: ApiTeacherDto[] = (await teacherRes.json()).data.items;
    const session = sessions.find(
      (item) =>
        item.status === 'scheduled' &&
        Date.parse(item.startAt) > Date.now() &&
        enrollments.some(
          (enrollment) => enrollment.id === item.enrollmentId && enrollment.status === 'active',
        ),
    );
    expect(session).toBeTruthy();
    const enrollment = enrollments.find((item) => item.id === session!.enrollmentId)!;
    const previous = teachers.find((item) => item.userId === session!.teacherId)!;
    const next = teachers.find(
      (item) =>
        item.userId !== enrollment.teacherId &&
        !!item.email &&
        (!item.reviewRequired || item.reviewStatus === 'approved'),
    )!;
    expect(previous.email).toBeTruthy();
    expect(next.email).toBeTruthy();
    await signIn(previousTeacher, 'teacher', previous.email!);
    await signIn(nextTeacher, 'teacher', next.email!);
    await signIn(student, 'student');
    await expect(previousTeacher.locator('[data-session-id="' + session!.id + '"]')).toBeVisible();
    await expect(nextTeacher.locator('[data-session-id="' + session!.id + '"]')).toHaveCount(0);
    await expect(student.locator('[data-session-id="' + session!.id + '"]')).toContainText(
      previous.fullName,
    );
    await admin.bringToFront();
    await admin.goto('/admin/enrollments?tab=teachers');
    const row = admin
      .getByRole('row')
      .filter({ hasText: enrollment.studentName })
      .filter({ hasText: enrollment.packageName })
      .first();
    await row.getByRole('button', { name: 'Đổi giáo viên', exact: true }).click();
    const dialog = admin.getByRole('dialog', {
      name: 'Đổi giáo viên phụ trách gói học',
      exact: true,
    });
    await dialog.getByLabel('Giáo viên thay thế', { exact: true }).selectOption(next.userId);
    await dialog
      .getByLabel('Lý do điều phối', { exact: true })
      .fill('Điều phối giáo viên theo lịch học mới đã thống nhất.');
    await dialog.getByRole('button', { name: 'Xác nhận đổi giáo viên', exact: true }).click();
    await expect(dialog.getByText(/Đã đổi giáo viên phụ trách/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Đóng', exact: true }).click();
    await expect(row).toContainText(next.fullName);
    await student.bringToFront();
    await expect(student.locator('[data-session-id="' + session!.id + '"]')).toContainText(
      next.fullName,
    );
    await nextTeacher.bringToFront();
    await expect(nextTeacher.locator('[data-session-id="' + session!.id + '"]')).toContainText(
      enrollment.studentName!,
    );
    await previousTeacher.bringToFront();
    await expect(previousTeacher.locator('[data-session-id="' + session!.id + '"]')).toHaveCount(0);
    await admin.goto('/admin/schedule');
    await expect(admin.getByRole('row').filter({ hasText: session!.title }).first()).toContainText(
      next.fullName,
    );
    await expect(admin.getByRole('link', { name: 'Vào lớp', exact: true })).toHaveCount(0);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
