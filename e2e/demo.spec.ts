import { expect, test, type Page } from './fixtures';

async function login(page: Page, role: 'student' | 'teacher' | 'admin') {
  await page.goto('/auth/login');
  await page.locator('#login-email').fill(role + '@example.com');
  await page
    .locator('#login-password')
    .fill({ student: 'Student@123456', teacher: 'Teacher@123456', admin: 'Admin@123456' }[role]);
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(new RegExp('/' + role + '$'));
  await expect(page.locator('main h1')).toHaveCount(1);
  const token = await page.evaluate(() => sessionStorage.getItem('we-access-token'));
  return { Authorization: 'Bearer ' + token };
}
async function read<T>(page: Page, path: string, headers: Record<string, string>): Promise<T> {
  const response = await page.request.get(path, { headers });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()).data as T;
}

test('purchase, payment confirmation, lesson credits, booking, rescheduling and cancellation keep the same records across roles', async ({
  browser,
}) => {
  const studentContext = await browser.newContext();
  const adminContext = await browser.newContext();
  const student = await studentContext.newPage(),
    admin = await adminContext.newPage();
  try {
    const sh = await login(student, 'student'),
      ah = await login(admin, 'admin');
    const enrollments = await read<
      { id: string; courseId: string; teacherId: string; status: string }[]
    >(student, '/api/v1/enrollments', sh);
    const active = enrollments.find((item) => item.status === 'active')!;
    expect(active).toBeTruthy();
    const before = await read<{ balance: number }>(student, '/api/v1/ledger/me', sh);
    const packResponse = await admin.request.post('/api/v1/courses/packages', {
      headers: ah,
      data: {
        courseId: active.courseId,
        code: 'IELTS-DISCUSSION-12',
        name: 'IELTS: Thảo luận và trình bày quan điểm · 12 buổi',
        sessionsCount: 12,
        durationMinutes: 60,
        validityDays: 90,
        priceVnd: 2400000,
      },
    });
    expect(packResponse.status(), await packResponse.text()).toBe(201);
    const pack = (await packResponse.json()).data;
    const enrolled = await student.request.post('/api/v1/enrollments', {
      headers: sh,
      data: { packageId: pack.id ?? pack._id, teacherId: active.teacherId },
    });
    expect(enrolled.status(), await enrolled.text()).toBe(201);
    const purchase = (await enrolled.json()).data;
    expect(purchase.invoice.totalVnd).toBe(2400000);
    expect(purchase.payment.amountVnd).toBe(2400000);
    expect((await read<{ balance: number }>(student, '/api/v1/ledger/me', sh)).balance).toBe(
      before.balance,
    );
    await admin.goto('/admin/enrollments?tab=waiting');
    const invoice = admin.locator('tr').filter({ hasText: purchase.invoice.invoiceCode });
    const confirmed = admin.waitForResponse(
      (response) =>
        response.url().endsWith('/' + purchase.payment.id + '/confirm') &&
        response.request().method() === 'POST',
    );
    await invoice.getByRole('button', { name: 'Chi tiết', exact: true }).click();
    await admin
      .getByRole('dialog')
      .getByRole('button', { name: 'Đối soát khoản đã nhận', exact: true })
      .click();
    const paymentDialog = admin.getByRole('dialog');
    await paymentDialog
      .getByLabel('Số tiền thực nhận (đ)', { exact: true })
      .fill(String(purchase.invoice.totalVnd));
    await paymentDialog
      .getByLabel('Mã giao dịch ngân hàng', { exact: true })
      .fill('BANK-' + purchase.invoice.invoiceCode);
    await paymentDialog.getByRole('checkbox').check();
    await paymentDialog
      .getByRole('button', { name: 'Xác nhận đã nhận đủ học phí', exact: true })
      .click();
    expect((await confirmed).status()).toBe(200);
    const credited = await read<{ balance: number }>(student, '/api/v1/ledger/me', sh);
    expect(credited.balance).toBe(before.balance + 12);
    const duplicate = await admin.request.post(
      '/api/v1/payments/' + purchase.payment.id + '/confirm',
      { headers: ah, data: {} },
    );
    expect(duplicate.status()).toBe(409);
    expect((await read<{ balance: number }>(student, '/api/v1/ledger/me', sh)).balance).toBe(
      credited.balance,
    );
    const availability = await read<{ slots: { startAt: string; endAt: string }[] }>(
      student,
      '/api/v1/sessions/available-slots?teacherId=' +
        active.teacherId +
        '&days=14&durationMinutes=60',
      sh,
    );
    const slots = availability.slots.filter(
      (slot) => Date.parse(slot.startAt) > Date.now() + 48 * 3600000,
    );
    expect(slots.length).toBeGreaterThan(1);
    const start = slots[0],
      alternate = slots.find((slot) => slot.startAt.slice(0, 10) !== start.startAt.slice(0, 10))!;
    expect(alternate).toBeTruthy();
    const booking = await student.request.post('/api/v1/sessions', {
      headers: sh,
      data: {
        enrollmentId: purchase.enrollment.id,
        teacherId: active.teacherId,
        startAt: start.startAt,
        durationMinutes: 60,
        title: 'Thảo luận: kế hoạch công việc trong tuần',
      },
    });
    expect(booking.status(), await booking.text()).toBe(201);
    const session = (await booking.json()).data.sessions[0];
    expect(Date.parse(session.endAt) - Date.parse(session.startAt)).toBe(3600000);
    const calendar = await student.request.get('/api/v1/sessions/' + session.id + '/ics', {
      headers: sh,
    });
    expect(calendar.status()).toBe(200);
    expect(await calendar.text()).toContain('BEGIN:VCALENDAR');
    const moved = await student.request.post('/api/v1/sessions/' + session.id + '/reschedule', {
      headers: sh,
      data: {
        newStartAt: alternate.startAt,
        reason: 'Học viên cần đổi lịch do có buổi họp công việc.',
      },
    });
    expect(moved.status(), await moved.text()).toBe(200);
    const replacement = (await moved.json()).data;
    expect(replacement.id).not.toBe(session.id);
    const original = await read<{ status: string }>(student, '/api/v1/sessions/' + session.id, sh);
    expect(original.status).toBe('rescheduled');
    const stored = await read<{ startAt: string }>(
      student,
      '/api/v1/sessions/' + replacement.id,
      sh,
    );
    expect(stored.startAt).toBe(alternate.startAt);
    await student.goto('/classroom/' + replacement.id);
    await expect(student.getByText('Phòng chờ của lớp', { exact: true })).toBeVisible();
    const cancelled = await student.request.post('/api/v1/sessions/' + replacement.id + '/cancel', {
      headers: sh,
      data: { reason: 'Học viên đi công tác và sẽ chọn một lịch phù hợp khác.' },
    });
    expect(cancelled.status(), await cancelled.text()).toBe(200);
    const ended = await read<{ status: string }>(student, '/api/v1/sessions/' + replacement.id, sh);
    expect(ended.status).toMatch(/cancel/);
    expect((await read<{ balance: number }>(student, '/api/v1/ledger/me', sh)).balance).toBe(
      credited.balance,
    );
    await student.goto('/student/booking');
    await student.getByRole('button', { name: 'Danh sách', exact: true }).click();
    await student.getByRole('button', { name: /^Đã huỷ/ }).click();
    await expect(
      student.locator('.booking-session-row[data-session-id="' + replacement.id + '"]'),
    ).toBeVisible();
    await admin.goto('/admin/teachers?tab=payroll');
    await admin
      .getByLabel('Tháng bảng công', { exact: true })
      .fill(new Date().toISOString().slice(0, 7));
    const payroll = admin.waitForResponse(
      (response) =>
        response.url().endsWith('/payrolls/generate') && response.request().method() === 'POST',
    );
    await admin.getByRole('button', { name: 'Tổng hợp bảng công', exact: true }).click();
    expect((await payroll).status()).toBe(201);
  } finally {
    await studentContext.close();
    await adminContext.close();
  }
});

test('all role workspaces load their real API data on a phone without runtime errors or horizontal overflow', async ({
  browser,
}) => {
  const routes = {
    student: [
      '',
      'booking',
      'billing',
      'path',
      'progress',
      'homework',
      'vocab',
      'lab',
      'lab?tab=ipa',
    ],
    teacher: ['', 'students', 'reports', 'availability', 'earnings'],
    admin: [
      '',
      'teachers',
      'students',
      'courses',
      'enrollments',
      'schedule',
      'placement',
      'settings',
    ],
  };
  for (const role of ['student', 'teacher', 'admin'] as const) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
    });
    const page = await context.newPage(),
      errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (response) => {
      if (response.status() >= 500 && response.url().includes('/api/v1/'))
        errors.push(response.status() + ' ' + response.url());
    });
    try {
      await login(page, role);
      await page.getByRole('button', { name: 'Mở menu điều hướng', exact: true }).click();
      await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toBeVisible();
      await page.getByRole('button', { name: 'Đóng menu điều hướng', exact: true }).click();
      for (const path of routes[role]) {
        await page.goto('/' + role + (path ? '/' + path : ''));
        await expect(page.locator('main h1')).toHaveCount(1);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
        ).toBe(true);
      }
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }
});
