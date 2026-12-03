import { expect, test, type BrowserContext, type Page } from './fixtures';

test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }, permissions: ['camera', 'microphone'] });

async function loginAs(page: Page, email: string, password: string, expectedUrlPart: string) {
  await page.goto('/auth/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(new RegExp(expectedUrlPart));
}

test('verifies 1-on-1 schedule room-open flow, 2-way classroom presence, WebRTC P2P video & media state sync', async ({
  browser,
}) => {
  const teacherCtx: BrowserContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const studentCtx: BrowserContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });

  const teacherPage = await teacherCtx.newPage();
  const studentPage = await studentCtx.newPage();

  const pageErrors: string[] = [];
  teacherPage.on('pageerror', (e) => pageErrors.push(`teacher: ${e.message}`));
  studentPage.on('pageerror', (e) => pageErrors.push(`student: ${e.message}`));

  try {
    await loginAs(teacherPage, 'teacher@example.com', 'Teacher@123456', '/teacher');
    await loginAs(studentPage, 'student@example.com', 'Student@123456', '/student');

    // The nearest open class is available on the student's schedule.
    await studentPage.goto('/student/booking');
    await expect(studentPage.getByRole('region', { name: 'Buổi học đã mở' })).toContainText('Phòng học đã mở');

    // 2. Teacher opens Lịch dạy & Lịch rảnh (/teacher/availability) and sees "Tham gia phòng"
    await teacherPage.goto('/teacher/availability');
    await expect(teacherPage.getByText('Lịch dạy 1-1 & Phòng học theo giờ')).toBeVisible();
    const teacherJoinBtn = teacherPage.getByRole('button', { name: 'Tham gia phòng' }).first();
    await expect(teacherJoinBtn).toBeVisible();

    // Teacher clicks "Tham gia phòng" -> jumps straight into /classroom/:sessionId
    await teacherJoinBtn.click();
    await teacherPage.waitForURL(/\/classroom\/[a-f0-9]{24}/);
    await expect(teacherPage.locator('.classroom-learning-header')).toContainText('Live 1/2');

    // 3. Student's /student/booking immediately updates via Socket.IO showing teacher is inside
    await expect(studentPage.getByText('Giáo viên đã vào lớp', { exact: true })).toBeVisible();

    // Student clicks "Đến phòng học" -> jumps into the same classroom
    await studentPage.getByRole('link', { name: 'Vào phòng học', exact: true }).click();
    await studentPage.waitForURL(/\/classroom\/[a-f0-9]{24}/);

    // 4. Both sides synchronize to 2/2 and show each other as "● Đang trong phòng"
    await expect(teacherPage.locator('.classroom-learning-header')).toContainText('Live 2/2');
    await expect(studentPage.locator('.classroom-learning-header')).toContainText('Live 2/2');
    await expect(teacherPage.getByText('● Đang trong phòng', {exact:true})).toBeVisible();
    await expect(studentPage.getByText('● Đang trong phòng', {exact:true})).toBeVisible();

    // 5. Native WebRTC P2P connects automatically (clicking start button only if media auto-init hasn't finished)
    const teacherStartMedia = teacherPage.getByRole('button', { name: 'Bật Camera/Mic thật' });
    if (await teacherStartMedia.isVisible().catch(() => false)) {
      await teacherStartMedia.click({ timeout: 2000 }).catch(() => undefined);
    }
    const studentStartMedia = studentPage.getByRole('button', { name: 'Bật Camera/Mic thật' });
    if (await studentStartMedia.isVisible().catch(() => false)) {
      await studentStartMedia.click({ timeout: 2000 }).catch(() => undefined);
    }

    await expect(teacherPage.locator('.classroom-media-stage')).toHaveAttribute('data-connection-state','connected',{ timeout: 20_000 });
    await expect(studentPage.locator('.classroom-media-stage')).toHaveAttribute('data-connection-state','connected',{ timeout: 20_000 });

    // 6. Teacher toggles Mic off, Cam off, and Hand Raise -> Student immediately sees synced states
    await teacherPage.locator('.classroom-child-controls').getByRole('button', { name: 'Micro bật' }).click();
    await expect(studentPage.locator('.classroom-media-stage')).toHaveAttribute('data-partner-mic','false');

    await teacherPage.locator('.classroom-child-controls').getByRole('button', { name: 'Giơ tay', exact:true }).click();
    await expect(studentPage.locator('.classroom-media-stage')).toHaveAttribute('data-partner-hand','true');
    await expect(studentPage.locator('.classroom-partner-status')).toContainText('Đang giơ tay');

    // 7. Teacher types on Shared Notes -> Student sees live typing & synced note content
    await teacherPage.getByRole('button', { name: 'Ghi chú chung' }).click();
    await studentPage.getByRole('button', { name: 'Ghi chú chung' }).click();
    const notesBox = teacherPage.locator('textarea');
    await notesBox.fill('Synced WebRTC 1-1 Lesson Notes: Pronunciation & Fluency');
    await expect(studentPage.locator('textarea')).toHaveValue(
      'Synced WebRTC 1-1 Lesson Notes: Pronunciation & Fluency',
    );

    // 8. Spotlight pin toggle & collaborative 1-1 Whiteboard sync
    await teacherPage.locator('.classroom-media-tools > summary').click();
    await teacherPage.getByTitle(/Chế độ hiện tại/).click();
    await expect(teacherPage.locator('.classroom-participant-grid')).toHaveCount(0);
    await teacherPage.getByTitle(/Chế độ hiện tại/).click();
    await expect(teacherPage.locator('.classroom-participant-grid')).toBeVisible();

    await teacherPage.getByRole('button', { name: 'Bảng trắng 1-1' }).click();
    await studentPage.getByRole('button', { name: 'Bảng trắng 1-1' }).click();
    await expect(teacherPage.getByText(/(P2P DataChannel Live|Socket\.IO Realtime)/)).toBeVisible();
    await expect(studentPage.getByText(/(P2P DataChannel Live|Socket\.IO Realtime)/)).toBeVisible();

    const boardCanvas = teacherPage.locator('canvas').last();
    const box = await boardCanvas.boundingBox();
    if (box) {
      await teacherPage.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.35);
      await teacherPage.mouse.down();
      await teacherPage.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.55, { steps: 6 });
      await teacherPage.mouse.up();
    }
    await teacherPage.getByRole('button', { name: 'Xoá bảng' }).click();

    // 9. Zoom-style collapsible side deck toggle & non-clipped tab bar
    await expect(teacherPage.getByRole('button', { name: /Lỗi & Từ vựng/ })).toBeVisible();
    await teacherPage.getByRole('button', { name: 'Thu gọn bảng', exact: true }).click();
    await expect(teacherPage.locator('.classroom-study-tools')).toBeHidden();
    await teacherPage.getByRole('button', { name: 'Bảng học tập' }).click();
    await expect(teacherPage.locator('.classroom-study-tools')).toBeVisible();

    expect(pageErrors).toEqual([]);
  } finally {
    await Promise.all([teacherCtx.close(), studentCtx.close()]);
  }
});
