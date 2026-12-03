import { test, expect, type Page } from './fixtures';

async function signIn(page: Page) {
  await page.goto('/auth/login');
  await page.locator('input[type=email]').fill('student@example.com');
  await page.locator('input[type=password]').fill('Student@123456');
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/\/student$/);
}

test('illustrations load on both public entries and fit a phone', async ({ page }) => {
  for (const path of ['/', '/families']) {
    await page.goto(path);
    await expect(page.locator('.hero-learning-image')).toBeVisible();
    await expect(page.locator('.hero-learning-image')).toHaveJSProperty('naturalWidth', 1536);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.hero-learning-image')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(
      true,
    );
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
});

test('learner can pause all decorative motion and keep the preference after reload', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await signIn(page);
  const visual = page.locator('.hero-visual');
  await expect(visual.locator('.hero-image-float')).toHaveCSS('animation-name', 'tutoring-float');
  await visual.getByRole('button', { name: 'Dừng hiệu ứng chuyển động', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'paused');
  await expect(visual.locator('.hero-image-float')).toHaveCSS('animation-name', 'none');
  await expect(visual.locator('.satellite-book')).toHaveCSS('animation-name', 'none');
  await page.reload();
  await expect(visual.locator('.hero-image-float')).toHaveCSS('animation-name', 'none');
  await expect(visual.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
  await visual.getByRole('button', { name: 'Bật hiệu ứng chuyển động', exact: true }).click();
  await expect(visual.locator('.hero-image-float')).toHaveCSS('animation-name', 'tutoring-float');
  await expect(page.locator('.hero-learning-image')).toBeVisible();
});

test('device reduced-motion setting keeps the illustration without animations', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page);
  await expect(page.locator('.hero-learning-image')).toBeVisible();
  await expect(page.locator('.hero-image-float')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.hero-visual .satellite-book')).toHaveCSS('animation-name', 'none');
  await expect(
    page
      .locator('.hero-visual')
      .getByRole('button', { name: 'Thiết bị đang giảm chuyển động', exact: true }),
  ).toBeDisabled();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(
    page
      .locator('.hero-visual')
      .getByRole('button', { name: 'Dừng hiệu ứng chuyển động', exact: true }),
  ).toBeEnabled();
  await expect(page.locator('.hero-image-float')).toHaveCSS('animation-name', 'tutoring-float');
});
