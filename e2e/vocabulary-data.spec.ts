import { test, expect, type Page } from './fixtures';

async function learner(page: Page, name: string, email: string) {
  const registered = await page.request.post('/api/v1/auth/register', {
    data: { fullName: name, email, password: '12345678', goalType: 'communication' },
  });
  expect(registered.status()).toBe(201);
  await page.goto('/auth/login');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill('12345678');
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/\/student$/);
  const token = await page.evaluate(() => sessionStorage.getItem('we-access-token'));
  await page.goto('/student/vocab');
  await expect(page.getByRole('button', { name: /^Lật thẻ / }).first()).toBeVisible();
  return { Authorization: `Bearer ${token}` };
}

test('a new learner studies real words, saves a favorite and retains the SRS schedule after reload', async ({
  page,
}) => {
  const headers = await learner(page, 'Nguyễn Thảo Linh', 'linh.nguyen@example.com');
  const decks = (await (await page.request.get('/api/v1/practice/decks', { headers })).json())
    .data as { id: string; slug: string; cardsCount: number }[];
  expect(decks.filter((deck) => deck.cardsCount > 0)).toHaveLength(4);
  expect(decks.reduce((sum, deck) => sum + deck.cardsCount, 0)).toBe(40);
  const deck = decks.find((deck) => deck.slug === 'ngsl-core-a1-a2')!;
  const flip = page.getByRole('button', { name: 'Lật thẻ schedule', exact: true });
  await flip.click();
  await expect(page.locator('.word-study-card')).toContainText('lịch trình, thời gian biểu');
  await page.getByRole('button', { name: 'Gắn sao cho từ', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Gắn sao cho từ', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByLabel('Cách ôn').selectOption('srs');
  await page.getByRole('button', { name: 'Hiện đáp án', exact: true }).click();
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/srs/review') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: /^Được/ }).click();
  expect((await saved).status()).toBe(200);
  await page.reload();
  const detail = (
    await (await page.request.get('/api/v1/practice/decks/' + deck.id, { headers })).json()
  ).data;
  const schedule = detail.cards.find((card: { term: string }) => card.term === 'schedule');
  expect(schedule.starred).toBe(true);
  expect(schedule.repetitions).toBe(1);
  expect(schedule.isDue).toBe(false);
  expect(Date.parse(schedule.dueAt)).toBeGreaterThan(Date.now());
  expect(
    (await (await page.request.get('/api/v1/learning-paths/me', { headers })).json()).data,
  ).toBeNull();
});

test('all restored words have playable audio served by the application', async ({ page }) => {
  const headers = await learner(page, 'Đỗ Hà Phương', 'ha.phuong.do@example.com');
  const decks = (await (await page.request.get('/api/v1/practice/decks', { headers })).json())
    .data as { id: string; isSystem: boolean }[];
  const recordings: string[] = [];
  for (const deck of decks.filter((item) => item.isSystem)) {
    const detail = (
      await (await page.request.get('/api/v1/practice/decks/' + deck.id, { headers })).json()
    ).data;
    recordings.push(...detail.cards.map((card: { audioUrl: string }) => card.audioUrl));
  }
  expect(recordings).toHaveLength(40);
  expect(new Set(recordings).size).toBe(40);
  for (const url of recordings) expect(url).toMatch(/^\/audio\/vocabulary\/[a-z-]+\.wav$/);
  const decoded = await page.evaluate(async (urls) => {
    const context = new AudioContext();
    try {
      return await Promise.all(
        urls.map(async (url) => {
          const response = await fetch(url);
          if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/'))
            throw new Error('Unavailable audio: ' + url);
          const buffer = await context.decodeAudioData(await response.arrayBuffer());
          const samples = buffer.getChannelData(0);
          let peak = 0;
          for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
          return { duration: buffer.duration, peak };
        }),
      );
    } finally {
      await context.close();
    }
  }, recordings);
  for (const recording of decoded) {
    expect(recording.duration).toBeGreaterThan(0.1);
    expect(recording.duration).toBeLessThan(10);
    expect(recording.peak).toBeGreaterThan(0.01);
  }
  const played = page.waitForResponse((response) =>
    response.url().endsWith('/audio/vocabulary/schedule.wav'),
  );
  await page.getByRole('button', { name: 'Nghe từ', exact: true }).click();
  expect((await played).ok()).toBe(true);
});

test('a failed review does not advance the word or display a successful saved review', async ({
  page,
}) => {
  await learner(page, 'Lê Minh Anh', 'minh.anh.le@example.com');
  await page.getByLabel('Cách ôn').selectOption('srs');
  await page.getByRole('button', { name: 'Hiện đáp án', exact: true }).click();
  await page.route('**/api/v1/practice/srs/review', (route) =>
    route.fulfill({ status: 503, json: { error: { message: 'Hệ thống chưa lưu được lượt ôn.' } } }),
  );
  await page.getByRole('button', { name: /^Được/ }).click();
  await expect(page.getByText('Chưa lưu được lượt ôn', { exact: true })).toBeVisible();
  await expect(page.getByText('schedule', { exact: true })).toBeVisible();
  await expect(page.getByText(/Lượt đã lưu: 0/)).toBeVisible();
  await page.unroute('**/api/v1/practice/srs/review');
  await page.getByRole('button', { name: /^Được/ }).click();
  await expect(page.getByText(/Lượt đã lưu: 1/)).toBeVisible();
  await expect(page.getByText('improve', { exact: true })).toBeVisible();
});

test('a learner can retry saving a personal word without losing the entered content', async ({
  page,
}) => {
  const headers = await learner(page, 'Trần Hoàng Nam', 'hoang.nam.tran@example.com');
  await page.getByText('Chọn bộ thẻ', { exact: true }).click();
  await page.getByRole('button', { name: 'Thêm từ mới', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#vocab-term').fill('reschedule');
  await dialog.locator('#vocab-ipa').fill('/ˌriːˈskedʒuːl/');
  await dialog.locator('#vocab-meaning').fill('sắp xếp lại lịch');
  await dialog
    .locator('#vocab-example')
    .fill('Could we reschedule our lesson for Thursday evening?');
  await page.route('**/api/v1/practice/cards', (route) =>
    route.fulfill({ status: 503, json: { error: { message: 'Chưa thể lưu thẻ vào hệ thống.' } } }),
  );
  await dialog.getByRole('button', { name: 'Lưu thẻ', exact: true }).click();
  await expect(page.getByText('Không thể thêm thẻ', { exact: true })).toBeVisible();
  await expect(dialog.locator('#vocab-term')).toHaveValue('reschedule');
  await expect(dialog.locator('#vocab-example')).toHaveValue(
    'Could we reschedule our lesson for Thursday evening?',
  );
  await page.unroute('**/api/v1/practice/cards');
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/practice/cards') && response.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Lưu thẻ', exact: true }).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const card = (await response.json()).data;
  await expect(dialog).not.toBeVisible();
  await page.reload();
  const detail = (
    await (await page.request.get('/api/v1/practice/decks/' + card.deckId, { headers })).json()
  ).data;
  expect(detail.cards).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        term: 'reschedule',
        meaningVi: 'sắp xếp lại lịch',
        exampleEn: 'Could we reschedule our lesson for Thursday evening?',
      }),
    ]),
  );
  await expect(page.getByRole('button', { name: 'Lật thẻ reschedule', exact: true })).toBeVisible();
});

test('an unavailable deck does not leave another deck words on screen', async ({ page }) => {
  const headers = await learner(page, 'Phạm Khánh Vy', 'khanh.vy.pham@example.com');
  const decks = (await (await page.request.get('/api/v1/practice/decks', { headers })).json())
    .data as { id: string; slug: string; titleVi: string }[];
  const next = decks.find((deck) => deck.slug === 'cefr-b1-workplace-fluency')!;
  await page.route('**/api/v1/practice/decks/' + next.id, (route) =>
    route.fulfill({ status: 503, json: { error: { message: 'Chưa tải được nội dung bộ từ.' } } }),
  );
  await page.getByText('Chọn bộ thẻ', { exact: true }).click();
  await page
    .getByRole('button', { name: new RegExp(next.titleVi.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
    .click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Chưa tải được nội dung bộ từ.' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lật thẻ schedule', exact: true })).toHaveCount(0);
  await page.unroute('**/api/v1/practice/decks/' + next.id);
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Lật thẻ collaborate', exact: true }),
  ).toBeVisible();
});
