import { expect, test, type BrowserContext, type Page } from './fixtures';

async function registerFreshStudent(page: Page, email: string, fullName: string) {
  await page.goto('/auth/register');
  await page.locator('#reg-name').fill(fullName);
  await page.locator('#reg-email').fill(email);
  await page.locator('#reg-pass').fill('Student@123456');
  const registered = page.waitForResponse(response => response.url().endsWith('/api/v1/auth/register') && response.request().method() === 'POST');
  await page.locator('button[type="submit"]').click();
  expect((await registered).status()).toBe(201);
  await page.waitForURL(/\/student\/billing/);
}

async function loginAs(page: Page, email: string, password: string, expectedUrlPart: string) {
  await page.goto('/auth/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(new RegExp(expectedUrlPart));
}

test('enforces strict 1-on-1 teacher lock and strict 2-participant classroom isolation across separate student accounts', async ({
  browser,
}) => {
  const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const secondStudentEmail = `hocvien2.${uniqueSuffix}@example.com`;
  const thirdStudentEmail = `hocvien3.${uniqueSuffix}@example.com`;

  const student1Ctx: BrowserContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const student2Ctx: BrowserContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const student3Ctx: BrowserContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });

  const s1Page = await student1Ctx.newPage();
  const s2Page = await student2Ctx.newPage();
  const s3Page = await student3Ctx.newPage();

  try {
    // 1. Seeded student@example.com logs in and gathers both an existing session ID and a future closed-window session ID
    await loginAs(s1Page, 'student@example.com', 'Student@123456', '/student');
    const s1SessionsData = await s1Page.evaluate(async () => {
      const token = sessionStorage.getItem('we-access-token');
      const res = await fetch('/api/v1/sessions?limit=20', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      return res.json() as Promise<{
        data?: { items?: Array<{ id: string; roomCode?: string; status: string }> };
      }>;
    });
    const s1Items = s1SessionsData.data?.items ?? [];
    expect(s1Items.length).toBeGreaterThan(0);
    const s1AnySessionId = s1Items[0].id;
    const s1FutureSession = s1Items.find((s) => s.roomCode === 'WEBENG-DEMO-NEXT-1');
    expect(s1FutureSession?.id).toBeTruthy();

    // Even the legitimate student owner sees Waiting Lobby ("Phòng chờ của lớp") if opening a future session before T-10m
    await s1Page.goto(`/classroom/${s1FutureSession!.id}`);
    await expect(s1Page.getByText('Phòng chờ của lớp')).toBeVisible();
    await expect(s1Page.getByText(/MeetingProvider:/)).toHaveCount(0);

    // 2. Register brand-new 2nd student account -> redirects to Course + Teacher 1-on-1 selection
    await registerFreshStudent(s2Page, secondStudentEmail, 'Học Viên Mới Hai');

    // Coach Claire Nguyen is already paired with student@example.com -> locked ("Đã kín lịch 1-1")
    const claireBtnBilling = s2Page.locator('button').filter({ hasText: 'Coach Claire Nguyen' });
    await expect(claireBtnBilling).toBeVisible();
    await expect(claireBtnBilling).toBeDisabled();
    await expect(claireBtnBilling).toContainText('Đã kín lịch 1-1');

    // Free Coach Daniel Miller & Coach Linh Pham are available -> Student 2 reserves Coach Daniel Miller
    const danielBtnBilling = s2Page.locator('button').filter({ hasText: 'Coach Daniel Miller' });
    await expect(danielBtnBilling).toBeEnabled();
    await expect(danielBtnBilling).toContainText('Còn trống');
    await danielBtnBilling.click();

    await s2Page.getByRole('button', { name: 'Đăng ký & Tạo VietQR' }).first().click();
    await expect(s2Page.getByText(/Đã tạo hoá đơn WE-INV-/)).toBeVisible();

    // 3. Register 3rd student -> now BOTH Claire and Daniel show locked ("Đã kín lịch 1-1")
    await registerFreshStudent(s3Page, thirdStudentEmail, 'Học Viên Mới Ba');
    const claireForS3 = s3Page.locator('button').filter({ hasText: 'Coach Claire Nguyen' });
    const danielForS3 = s3Page.locator('button').filter({ hasText: 'Coach Daniel Miller' });
    await expect(claireForS3).toBeDisabled();
    await expect(danielForS3).toBeDisabled();

    // Student 2 cancels their pending hold -> Daniel immediately unlocks for Student 3
    await s2Page.getByRole('button', { name: 'Huỷ giữ chỗ' }).first().click();
    await expect(s2Page.getByText(/Đã huỷ đơn giữ chỗ/)).toBeVisible();
    await s3Page.reload();
    await expect(
      s3Page.locator('button').filter({ hasText: 'Coach Daniel Miller' }),
    ).toBeEnabled();

    // 4. Student 2 opens Booking page -> clicking occupied Coach Claire blocks slot list & booking controls
    await s2Page.goto('/student/booking');
    await s2Page.getByRole('button', { name: 'Đặt lịch', exact: true }).click();
    const claireBookingCard = s2Page.locator('button').filter({ hasText: 'Coach Claire Nguyen' });
    await expect(claireBookingCard).toContainText('Đã kín lịch 1-1');
    await claireBookingCard.click();
    await expect(
      s2Page.getByText('Giảng viên này đã kín lịch 1-1 với học viên khác'),
    ).toBeVisible();
    await expect(s2Page.getByRole('button', { name: /Xác nhận/ })).toHaveCount(0);

    // 5. Student 2 attempts to navigate directly to Student 1's session URL -> blocked cleanly (no stage/video)
    await s2Page.goto(`/classroom/${s1AnySessionId}`);
    await expect(s2Page.getByText('Không có quyền vào phòng học này')).toBeVisible();
    await expect(s2Page.getByText(/MeetingProvider:/)).toHaveCount(0);
    await expect(s2Page.getByRole('button', { name: 'Kết thúc buổi học' })).toHaveCount(0);

    // Even /classroom/ses-101 cannot leak mock ClassroomStage to Student 2
    await s2Page.goto('/classroom/ses-101');
    await expect(s2Page.getByText('Không có quyền vào phòng học này')).toBeVisible();
    await expect(s2Page.getByText(/MeetingProvider:/)).toHaveCount(0);
  } finally {
    await student1Ctx.close();
    await student2Ctx.close();
    await student3Ctx.close();
  }
});
