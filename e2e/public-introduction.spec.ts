import { test, expect } from './fixtures';

test('a visitor can explore the learning journey by keyboard and read the classroom information', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Tiếng Anh của bạn.');
  await page.getByRole('link', { name: 'Khám phá cách học', exact: true }).click();
  await expect(page).toHaveURL(/\/#how-it-works$/);
  const journey = page.getByRole('tablist', { name: 'Hành trình học tập', exact: true });
  const first = journey.getByRole('tab').nth(0);
  await first.focus();
  await page.keyboard.press('ArrowDown');
  await expect(journey.getByRole('tab').nth(1)).toBeFocused();
  await expect(journey.getByRole('tab').nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toContainText('Có người đồng hành, có hướng đi.');
  await page.keyboard.press('End');
  await expect(page.getByRole('tabpanel')).toContainText('Mỗi buổi học đều có bước tiếp theo.');
  const question = page
    .locator('details')
    .filter({ has: page.getByText('Mình sẽ học trực tuyến ở đâu?', { exact: true }) });
  await question.locator('summary').click();
  await expect(question).toContainText('khi chưa bật camera hoặc micro');
  await expect(
    page.getByRole('link', { name: 'Bắt đầu hành trình của bạn', exact: true }),
  ).toHaveAttribute('href', '/auth/register');
});

test('the public vocabulary preview uses library content and does not save a visitor review', async ({
  page,
}) => {
  const mutations: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/practice/') && request.method() !== 'GET')
      mutations.push(request.url());
  });
  const decks = (await (await page.request.get('/api/v1/practice/decks')).json()).data;
  const deck = decks.find(
    (item: { isSystem: boolean; cardsCount: number }) => item.isSystem && item.cardsCount > 0,
  );
  const cards = (await (await page.request.get('/api/v1/practice/decks/' + deck.id)).json()).data
    .cards;
  await page.goto('/');
  const preview = page.locator('.marketing-word-preview');
  const flip = preview.getByRole('button', { name: 'Lật thẻ từ vựng giới thiệu', exact: true });
  await expect(flip).toContainText(cards[0].term);
  await flip.click();
  await expect(flip).toHaveAttribute('aria-pressed', 'true');
  await expect(flip).toContainText(cards[0].meaningVi);
  const sound = page.waitForResponse((response) => response.url().endsWith(cards[0].audioUrl));
  await preview.getByRole('button', { name: 'Nghe phát âm', exact: true }).click();
  expect((await sound).ok()).toBe(true);
  await preview.getByRole('button', { name: 'Từ tiếp theo', exact: true }).click();
  await expect(flip).toContainText(cards[1].term);
  expect(mutations).toEqual([]);
});

test('catalog failures are explained and retry restores the actual published courses', async ({
  page,
}) => {
  await page.route('**/api/v1/courses', (route) =>
    route.fulfill({ status: 503, json: { error: { message: 'Catalog temporarily unavailable' } } }),
  );
  await page.goto('/');
  const section = page.locator('#packages');
  await expect(
    section.getByRole('heading', { name: 'Chưa tải được khóa học', exact: true }),
  ).toBeVisible();
  await expect(section.locator('.marketing-course')).toHaveCount(0);
  await page.unroute('**/api/v1/courses');
  const actual = (await (await page.request.get('/api/v1/courses')).json()).data;
  await section.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(section.getByRole('heading', { name: actual[0].title, exact: true })).toBeVisible();
});
