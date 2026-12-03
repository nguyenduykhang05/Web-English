import { test, expect, type Page } from './fixtures';

async function login(page: Page, role: 'student' | 'teacher' | 'admin') {
  await page.goto('/auth/login');
  await page.locator('input[type=email]').fill(role + '@example.com');
  await page
    .locator('input[type=password]')
    .fill({ student: 'Student@123456', teacher: 'Teacher@123456', admin: 'Admin@123456' }[role]);
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(new RegExp('/' + role + '$'));
  await expect(page.getByRole('button', { name: 'Tìm chức năng', exact: true })).toBeVisible();
}

test('quick navigation searches without accents and respects each role', async ({ browser }) => {
  for (const role of ['student', 'teacher', 'admin'] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await login(page, role);
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: 'Bạn muốn làm gì?', exact: true });
    await expect(dialog).toBeVisible();
    const search = dialog.getByRole('combobox');
    await expect(search).toBeFocused();
    if (role !== 'admin')
      await expect(dialog.getByRole('option', { name: /Cài đặt hệ thống/ })).toHaveCount(0);
    if (role !== 'student')
      await expect(dialog.getByRole('option', { name: /Ôn từ vựng/ })).toHaveCount(0);
    await search.fill(role === 'teacher' ? 'ho so & lich ranh' : 'LICH HOC');
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(dialog).not.toBeVisible();
    await expect(page).toHaveURL(
      new RegExp(
        '/' +
          role +
          '/' +
          (role === 'teacher' ? 'availability' : role === 'student' ? 'booking' : 'schedule') +
          '$',
      ),
    );
    await context.close();
  }
});

test('phone search handles an empty result, keeps focus inside and returns focus on Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'student');
  const trigger = page.getByRole('button', { name: 'Tìm chức năng', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Bạn muốn làm gì?', exact: true });
  await dialog.getByRole('combobox').fill('a non existing function');
  await expect(dialog.getByText('Chưa tìm thấy chức năng', { exact: true })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Xóa tìm kiếm', exact: true }).click();
  await expect(dialog.getByRole('option')).toHaveCount(8);
  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true');
  for (let index = 0; index < 5; index++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(
    true,
  );
});

test('quick navigation leaves an open teaching form in place', async ({ page }) => {
  await login(page, 'teacher');
  await page.goto('/teacher/students?tab=homework');
  await page.getByRole('button', { name: 'Giao bài tập mới', exact: true }).click();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(
    page.getByRole('dialog').getByLabel('Tiêu đề bài tập', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('.workspace-command')).not.toBeVisible();
});

test('paused effects apply to new section illustrations and device preferences', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await login(page, 'student');
  await page
    .locator('.hero-visual')
    .getByRole('button', { name: 'Dừng hiệu ứng chuyển động', exact: true })
    .click();
  await page.goto('/student/booking');
  await expect(page.locator('.section-scene-image')).toBeVisible();
  await expect(page.locator('.section-scene-image')).toHaveJSProperty('naturalWidth', 1536);
  await expect(page.locator('.section-scene-image')).toHaveCSS('animation-name', 'none');
  await page.reload();
  await expect(page.locator('.section-scene-image')).toHaveCSS('animation-name', 'none');
  await page.getByLabel('Tài khoản', { exact: true }).click();
  await page.getByRole('button', { name: 'Bật hiệu ứng chuyển động', exact: true }).click();
  await expect(page.locator('.section-scene-image')).toHaveCSS('animation-name', /scene-float/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.section-scene-image')).toHaveCSS('animation-name', 'none');
});
