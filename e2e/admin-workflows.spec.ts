import { test, expect, type Page } from './fixtures';

async function login(page: Page) {
  await page.goto('/auth/login');
  await page.locator('input[type=email]').fill('admin@example.com');
  await page.locator('input[type=password]').fill('Admin@123456');
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/\/admin$/);
  return {
    Authorization:
      'Bearer ' + (await page.evaluate(() => sessionStorage.getItem('we-access-token'))),
  };
}

test('merged syllabus editor persists real lesson content and parent links open the correct report', async ({
  page,
}) => {
  const headers = await login(page);
  await page.goto('/admin/courses');
  await page.getByRole('button', { name: 'Giáo trình', exact: true }).first().click();
  const syllabus = page.getByRole('dialog', { name: 'Giáo trình theo buổi', exact: true });
  if (!(await syllabus.getByLabel('Tên bài học', { exact: true }).count()))
    await syllabus.getByRole('button', { name: 'Thêm buổi học', exact: true }).click();
  await syllabus
    .getByLabel('Tên bài học', { exact: true })
    .first()
    .fill('Email báo cáo tiến độ dự án');
  await syllabus
    .getByLabel('Nội dung / Mục tiêu', { exact: true })
    .first()
    .fill('Viết email nêu tiến độ, trở ngại và đề xuất bước tiếp theo.');
  await syllabus.getByRole('button', { name: 'Lưu giáo trình', exact: true }).click();
  await expect(syllabus).not.toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Giáo trình', exact: true }).first().click();
  await expect(syllabus.getByLabel('Tên bài học', { exact: true }).first()).toHaveValue(
    'Email báo cáo tiến độ dự án',
  );
  await syllabus.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
  const students = await page.request.get('/api/v1/students?limit=20', { headers });
  const student = (await students.json()).data.items[0];
  await page.goto('/admin/students');
  await page.getByRole('button', { name: 'Xem hồ sơ', exact: true }).first().click();
  await page.getByRole('button', { name: 'Tạo liên kết báo cáo phụ huynh', exact: true }).click();
  const link = page.getByLabel('Liên kết báo cáo', { exact: true });
  await expect(link).toHaveValue(/\/parent\/[a-f0-9]{48}$/);
  await page.goto(await link.inputValue());
  await expect(
    page.getByRole('heading', { name: 'Báo cáo học tập — ' + student.user.fullName, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('merged enrollment teacher transfer updates the actual responsible teacher', async ({
  page,
}) => {
  const headers = await login(page);
  const enrollments = await page.request.get('/api/v1/enrollments', { headers });
  const active = (await enrollments.json()).data.find(
    (item: { status: string }) => item.status === 'active',
  );
  expect(active).toBeTruthy();
  const teachers = await page.request.get('/api/v1/teachers?limit=100', { headers });
  const teacher = (await teachers.json()).data.items.find(
    (item: { userId: string; reviewRequired?: boolean; reviewStatus?: string }) =>
      item.userId !== active.teacherId &&
      (!item.reviewRequired || item.reviewStatus === 'approved'),
  );
  expect(teacher).toBeTruthy();
  await page.goto('/admin/enrollments?tab=teachers');
  const row = page
    .getByRole('row')
    .filter({ hasText: active.studentName })
    .filter({ hasText: active.packageName })
    .first();
  await row.getByRole('button', { name: 'Đổi giáo viên', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Đổi giáo viên phụ trách gói học', exact: true });
  await dialog.getByLabel('Giáo viên thay thế', { exact: true }).selectOption(teacher.userId);
  await dialog
    .getByLabel('Lý do điều phối', { exact: true })
    .fill('Điều chỉnh người phụ trách theo lịch học mới của học viên.');
  await dialog.getByRole('button', { name: 'Xác nhận đổi giáo viên', exact: true }).click();
  await expect(dialog.getByText(/Đã đổi giáo viên phụ trách/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(row).toContainText(teacher.fullName);
  const persisted = await page.request.get('/api/v1/enrollments', { headers });
  expect(
    (await persisted.json()).data.find((item: { id: string }) => item.id === active.id).teacherId,
  ).toBe(teacher.userId);
});

test('admin workspaces render on desktop, phone and dark theme without broken navigation', async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(() => localStorage.setItem('we-theme', 'light'));
  await login(page);
  for (const route of [
    '/admin',
    '/admin/teachers',
    '/admin/students',
    '/admin/placement',
    '/admin/schedule',
    '/admin/courses',
    '/admin/enrollments',
    '/admin/settings',
    '/admin/quality',
    '/admin/automation',
    '/admin/ai',
    '/admin/teachers?tab=roster',
    '/admin/teachers?tab=quality',
    '/admin/teachers?tab=payroll',
    '/admin/courses?tab=packages',
    '/admin/settings?tab=bank',
    '/admin/settings?tab=history',
    '/admin/schedule?tab=today',
    '/admin/enrollments?tab=teachers',
  ]) {
    await page.goto(route);
    await expect(page.locator('main h1')).toHaveCount(1);
    await expect(page.locator('main .admin-page')).toBeVisible();
    await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(
        'admin-' +
          (route.split('/')[2] || 'overview').replace(/[^a-z0-9-]/gi, '-') +
          '-desktop.png',
      ),
      fullPage: true,
    });
    for (const width of [768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
        route + ' / ' + width,
      ).toBe(true);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
      route,
    ).toBe(true);
    for (const action of await page.locator('.portal-heading-actions button').all()) {
      const bounds = await action.boundingBox();
      expect(bounds, route + ' action').not.toBeNull();
      expect(bounds!.x + bounds!.width, route + ' action fits the phone').toBeLessThanOrEqual(392);
    }
    await page.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(
        'admin-' + (route.split('/')[2] || 'overview').replace(/[^a-z0-9-]/gi, '-') + '-phone.png',
      ),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await page.goto('/admin/students');
  await page.getByRole('button', { name: 'Xem hồ sơ', exact: true }).first().click();
  await expect(
    page.getByRole('dialog', { name: 'Hồ sơ & năng lực học viên', exact: true }),
  ).toBeVisible();
  await page.screenshot({
    animations: 'disabled',
    path: testInfo.outputPath('admin-student-profile-desktop.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    animations: 'disabled',
    path: testInfo.outputPath('admin-student-profile-phone.png'),
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/admin');
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.screenshot({
    animations: 'disabled',
    path: testInfo.outputPath('admin-overview-dark.png'),
    fullPage: true,
  });
  await page.goto('/admin/schedule');
  await expect(page.getByRole('link', { name: 'Vào phòng', exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('tuition verification requires a matching amount and records the actual bank reference', async ({
  page,
}) => {
  const headers = await login(page);
  const teacherResponse = await page.request.get('/api/v1/teachers?limit=100', { headers });
  const teacher = (await teacherResponse.json()).data.items[0];
  expect(teacher.userId).toBeTruthy();
  await page.request.put('/api/v1/teachers/' + teacher.userId, {
    headers,
    data: { maxStudents: 20 },
  });
  const course = await page.request.post('/api/v1/courses', {
    headers,
    data: {
      slug: 'admin-workplace-verification',
      title: 'Tiếng Anh giao tiếp công việc',
      description: 'Rèn kỹ năng báo cáo tiến độ và trao đổi công việc với giáo viên.',
      goalType: 'business',
      targetCefrRange: ['A2', 'B1'],
      isPublished: false,
    },
  });
  expect(course.status()).toBe(201);
  const courseId = (await course.json()).data.id;
  const pkgResponse = await page.request.post('/api/v1/courses/packages', {
    headers,
    data: {
      courseId,
      code: 'WORKPLACE-10',
      name: '10 buổi thực hành công việc',
      sessionsCount: 10,
      durationMinutes: 60,
      validityDays: 90,
      priceVnd: 1000000,
    },
  });
  expect(pkgResponse.status()).toBe(201);
  const packageId = (await pkgResponse.json()).data.id;
  expect(
    (
      await page.request.patch('/api/v1/courses/' + courseId, {
        headers,
        data: { isPublished: true },
      })
    ).status(),
  ).toBe(200);
  const studentLogin = await page.request.post('/api/v1/auth/login', {
    data: { email: 'student@example.com', password: 'Student@123456' },
  });
  const studentHeaders = {
    Authorization: 'Bearer ' + (await studentLogin.json()).data.accessToken,
  };
  const enrolled = await page.request.post('/api/v1/enrollments', {
    headers: studentHeaders,
    data: { packageId, teacherId: teacher.userId, paymentMethod: 'manual_bank_transfer' },
  });
  expect(enrolled.status()).toBe(201);
  const purchase = (await enrolled.json()).data;
  expect(
    (
      await page.request.post('/api/v1/invoices/' + purchase.invoice.id + '/proof', {
        headers: studentHeaders,
        data: {
          payerName: 'Nguyễn Tài Tuấn Nghĩa',
          payerPhone: '0901234567',
          receiptEmail: 'student@example.com',
          notes: 'Chuyển khoản học phí 10 buổi giao tiếp công việc.',
        },
      })
    ).status(),
  ).toBe(200);
  await page.goto('/admin/enrollments');
  const row = page.getByRole('row').filter({ hasText: purchase.invoice.invoiceCode });
  await row.getByRole('button', { name: 'Đối soát', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Đối soát học phí', exact: true });
  await dialog.getByLabel('Số tiền thực nhận (đ)', { exact: true }).fill('900000');
  await dialog.getByLabel('Mã giao dịch ngân hàng', { exact: true }).fill('VCB-WORKPLACE-102938');
  await dialog.getByRole('checkbox').check();
  const confirm = dialog.getByRole('button', { name: 'Xác nhận đã nhận đủ học phí', exact: true });
  await expect(confirm).toBeDisabled();
  await expect(dialog.getByText('Số tiền chưa khớp hóa đơn. Chưa thể xác nhận.')).toBeVisible();
  await dialog.getByLabel('Số tiền thực nhận (đ)', { exact: true }).fill('1000000');
  const confirmed = page.waitForResponse(
    (response) =>
      response.url().endsWith('/' + purchase.payment.id + '/confirm') &&
      response.request().method() === 'POST',
  );
  await confirm.click();
  expect((await confirmed).status()).toBe(200);
  await expect(dialog).not.toBeVisible();
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: 'Lịch sử xử lý', exact: true }).click();
  await expect(
    page.getByRole('row').filter({ hasText: purchase.invoice.invoiceCode }),
  ).toContainText('Đã xác nhận');
  const invoiceList = await page.request.get('/api/v1/invoices', { headers });
  expect(
    (await invoiceList.json()).data.find(
      (invoice: { id: string }) => invoice.id === purchase.invoice.id,
    ).payment.transactionRef,
  ).toBe('VCB-WORKPLACE-102938');
});

test('teacher applications move from the pending queue into reviewed history', async ({
  page,
}, testInfo) => {
  const headers = await login(page);
  const teacherLogin = await page.request.post('/api/v1/auth/login', {
    data: { email: 'teacher@example.com', password: 'Teacher@123456' },
  });
  const teacherHeaders = {
    Authorization: 'Bearer ' + (await teacherLogin.json()).data.accessToken,
  };
  const application = await page.request.post('/api/v1/teachers/applications', {
    headers: teacherHeaders,
    data: {
      bio: 'Giảng viên tiếng Anh giao tiếp công việc, tập trung phản hồi cá nhân sau mỗi buổi học.',
      certifications: ['TESOL'],
      education: 'Cử nhân Ngôn ngữ Anh',
      experienceYears: 3,
      specialties: ['business', 'communication'],
      cefrLevels: ['A2', 'B1', 'B2'],
    },
  });
  expect(application.status()).toBe(201);
  const applicationId = (await application.json()).data._id;
  await page.goto('/admin/teachers');
  await page.getByRole('button', { name: 'Xem hồ sơ & xét duyệt', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Xét duyệt hồ sơ chuyên môn', exact: true });
  await expect(dialog.getByText('Cử nhân Ngôn ngữ Anh', { exact: true })).toBeVisible();
  await page.screenshot({
    animations: 'disabled',
    path: testInfo.outputPath('admin-teacher-review-desktop.png'),
    fullPage: true,
  });
  await dialog.getByLabel('Nhận xét xét duyệt').fill('Đã kiểm tra chuyên môn và chứng chỉ.');
  await dialog.getByRole('button', { name: 'Xác nhận quyết định', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Xem hồ sơ & xét duyệt', exact: true }),
  ).toHaveCount(0);
  await page.locator('summary').filter({ hasText: 'Lịch sử hồ sơ đã xử lý' }).click();
  await expect(page.getByText('Đã phê duyệt', { exact: true })).toBeVisible();
  const response = await page.request.get('/api/v1/teachers/applications', { headers });
  expect(
    (await response.json()).data.find((item: { _id: string }) => item._id === applicationId)
      ?.status,
  ).toBe('approved');
});

test('policy changes save as one batch and can be traced to the actor and time', async ({
  page,
}) => {
  await login(page);
  await page.goto('/admin/settings');
  const input = page.getByLabel('Hạn hủy miễn phí trước giờ học', { exact: false });
  await expect(input).not.toBeDisabled();
  await input.fill('24');
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/settings/batch') && response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Lưu quy định', exact: true }).click();
  expect((await saved).status()).toBe(200);
  await page.reload();
  await expect(input).toHaveValue('24');
  await page.getByRole('button', { name: 'Lịch sử hoạt động', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Cập nhật cài đặt' }).first()).toBeVisible();
  await expect(
    page.getByRole('row').filter({ hasText: 'Cập nhật cài đặt' }).first(),
  ).not.toContainText('Chưa có');
});

test('question bank supports searching, explicit answers and retiring a question without altering history', async ({
  page,
}) => {
  const headers = await login(page);
  await page.goto('/admin/placement');
  await page.getByRole('button', { name: 'Ngân hàng câu hỏi', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Ngân hàng kiểm tra trình độ', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Thêm câu hỏi', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Thêm câu hỏi kiểm tra', exact: true });
  const prompt = 'By the time the meeting started, Nghia ___ his weekly report.';
  await dialog.getByLabel('Nội dung câu hỏi', { exact: true }).fill(prompt);
  for (const [index, value] of ['has finished', 'had finished', 'finishes', 'finish'].entries()) {
    await dialog
      .getByLabel('Phương án ' + String.fromCharCode(65 + index), { exact: true })
      .fill(value);
  }
  await dialog.getByLabel('Đáp án đúng', { exact: true }).selectOption('1');
  await dialog.getByRole('button', { name: 'Lưu câu hỏi', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole('searchbox', { name: 'Tìm câu hỏi', exact: true }).fill(prompt);
  const row = page.getByRole('row').filter({ hasText: prompt });
  await expect(row).toContainText('Đáp án: B');
  await row.getByRole('button', { name: 'Chỉnh câu hỏi', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Chỉnh câu hỏi kiểm tra', exact: true });
  await edit.getByRole('checkbox').uncheck();
  await edit.getByRole('button', { name: 'Lưu câu hỏi', exact: true }).click();
  await expect(edit).not.toBeVisible();
  await expect(row).toContainText('Đã ngừng');
  const list = await page.request.get('/api/v1/learning-paths/level-bank', { headers });
  expect(
    (await list.json()).data.find((question: { prompt: string }) => question.prompt === prompt),
  ).toMatchObject({ correct: 1, active: false, target: 'B1', level: 'B1' });
});
