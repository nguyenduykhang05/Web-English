import type {
  CefrLevel,
  GoalType,
  InvoiceRecord,
  LearningMilestone,
  LedgerEntry,
  SkillRatings,
} from '@/types/domain';

export interface LiveInvoiceRecord extends InvoiceRecord {
  paymentId?: string;
  enrollmentId?: string;
  enrollmentStatus?: string;
  teacherName?: string;
  paymentHoldExpiresAt?: string;
  invoiceRawStatus?: 'unpaid' | 'partially_paid' | 'paid' | 'void' | 'refunded';
  isLiveApi?: boolean;
  vietQrImageUrl?: string;
  checkoutUrl?: string;
  paymentProof?: {
    proofFileUrl?: string;
    proofFileName?: string;
    payerName?: string;
    payerPhone?: string;
    receiptEmail?: string;
    needOfficialReceipt?: boolean;
    receiptEntityName?: string;
    taxOrIdNumber?: string;
    proofSubmittedAt?: string;
    transactionRef?: string;
  };
}

export interface ApiPackageDto {
  id?: string;
  _id?: string;
  code: string;
  name: string;
  subtitle?: string;
  sessionsCount: number;
  durationMinutes: number;
  validityDays: number;
  priceVnd: number;
  originalPriceVnd?: number;
  features: string[];
  isActive: boolean;
}

export interface ApiCourseSyllabusUnitDto {
  unitNumber: number;
  title: string;
  skillFocus?:
    'listening' | 'speaking' | 'reading' | 'writing' | 'vocabulary' | 'grammar' | 'pronunciation';
  summary?: string;
  materialUrl?: string;
  homeworkHint?: string;
}

export interface ApiCourseDto {
  id?: string;
  _id?: string;
  slug: string;
  title: string;
  description: string;
  summary?: string;
  targetAudience?: string;
  goalType: GoalType;
  targetCefrRange?: string[];
  syllabusOutline?: string[];
  syllabusUnits?: ApiCourseSyllabusUnitDto[];
  isPublished: boolean;
  packages: ApiPackageDto[];
}

export interface ApiTeacherDto {
  email?: string;
  reviewStatus?: 'pending' | 'approved' | 'rejected';
  reviewRequired?: boolean;
  id: string;
  userId: string;
  fullName: string;
  bio: string;
  specialties: string[];
  cefrLevels: string[];
  timezone: string;
  ratingAvg: number;
  reviewsCount: number;
  completedSessions?: number;
  maxStudents?: number;
  activeStudentsCount?: number;
  isAvailableForPairing?: boolean;
  isPairedWithViewer?: boolean;
  occupancyStatus?: 'available' | 'paired_with_you' | 'occupied';
  payPerSessionVnd?: number;
  certifications?: string[];
  languages?: string[];
  weeklyAvailability?: { dayOfWeek: number; startTime: string; endTime: string }[];
}

export interface ApiInvoiceDto {
  refundAmountVnd?: number;
  refundedAt?: string;
  refundReason?: string;
  studentName?: string;
  studentEmail?: string;
  createdAt?: string;
  id: string;
  invoiceCode: string;
  enrollmentId: string;
  studentId: string;
  teacherId?: string;
  teacherName?: string;
  packageName?: string;
  sessionsCount?: number;
  enrollmentStatus?: string;
  paymentHoldExpiresAt?: string;
  subtotalVnd: number;
  discountVnd: number;
  totalVnd: number;
  status: 'unpaid' | 'paid' | 'void' | 'refunded';
  paidAt?: string;
  payment?: {
    id: string;
    provider: string;
    status: string;
    amountVnd: number;
    transactionRef?: string;
    paymentMeta?: {
      bankName?: string;
      accountNumber?: string;
      accountHolder?: string;
      transferNote?: string;
      vietQrImageUrl?: string;
      checkoutUrl?: string;
      proofFileUrl?: string;
      proofFileName?: string;
      payerName?: string;
      payerPhone?: string;
      receiptEmail?: string;
      needOfficialReceipt?: boolean;
      receiptEntityName?: string;
      taxOrIdNumber?: string;
      proofSubmittedAt?: string;
    };
  };
}

export interface ApiLedgerResponse {
  balance: number;
  items: {
    id: string;
    type: string;
    delta: number;
    reason: string;
    createdAt?: string | null;
  }[];
  meta: { page: number; limit: number; total: number };
}

export interface StoredAuthUser {
  id?: string;
  email?: string;
  fullName?: string;
  role: 'admin' | 'teacher' | 'student';
  timezone?: string;
  locale?: string;
}

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return (
    window.sessionStorage?.getItem('we-access-token') ||
    window.localStorage?.getItem('we-access-token') ||
    null
  );
}

export function setAccessToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (!token) {
    window.sessionStorage?.removeItem('we-access-token');
    window.localStorage?.removeItem('we-access-token');
    return;
  }
  window.sessionStorage?.setItem('we-access-token', token);
  window.localStorage?.setItem('we-access-token', token);
}

export function setStoredAuthUser(user: StoredAuthUser | null): void {
  if (typeof window === 'undefined') return;
  if (!user) {
    window.sessionStorage?.removeItem('we-auth-user');
    window.localStorage?.removeItem('we-auth-user');
    return;
  }
  const str = JSON.stringify(user);
  window.sessionStorage?.setItem('we-auth-user', str);
  window.localStorage?.setItem('we-auth-user', str);
}

export function getStoredAuthUser(): StoredAuthUser | null {
  if (typeof window === 'undefined') return null;
  const raw =
    window.sessionStorage?.getItem('we-auth-user') || window.localStorage?.getItem('we-auth-user');
  if (raw) {
    try {
      return JSON.parse(raw) as StoredAuthUser;
    } catch {
      // fall through to JWT decode
    }
  }
  const token = getAccessToken();
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(base64)) as { sub?: string; role?: StoredAuthUser['role'] };
    if (json.role) {
      return { id: json.sub, role: json.role };
    }
  } catch {
    return null;
  }
  return null;
}

export function clearAuthSession(): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage?.removeItem('we-access-token');
  window.sessionStorage?.removeItem('we-auth-user');
  window.localStorage?.removeItem('we-access-token');
  window.localStorage?.removeItem('we-auth-user');
}

let inFlightRefresh: Promise<string | null> | null = null;

export async function refreshSessionAccessToken(): Promise<string | null> {
  if (typeof fetch === 'undefined' || typeof window === 'undefined') return null;
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    try {
      const res = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({}),
      });
      if (!res.ok) return null;
      const payload = (await res.json().catch(() => ({}))) as {
        data?: {
          accessToken?: string;
          user?: StoredAuthUser;
        };
      };
      const token = payload.data?.accessToken;
      if (!token) return null;
      setAccessToken(token);
      if (payload.data?.user) {
        setStoredAuthUser(payload.data.user);
      }
      return token;
    } catch {
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

function isAccessTokenExpired(token: string, skewSeconds = 15): boolean {
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64)) as { exp?: number };
    if (typeof payload.exp !== 'number') return false;
    return payload.exp * 1000 <= Date.now() + skewSeconds * 1000;
  } catch {
    return false;
  }
}

function notifyAuthSessionExpired(): void {
  clearAuthSession();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('auth-session-expired'));
  }
}

async function ensureRoleSession(role: 'admin' | 'teacher' | 'student'): Promise<string | null> {
  const existing = getAccessToken();
  if (existing && !isAccessTokenExpired(existing) && getStoredAuthUser()?.role === role) {
    return existing;
  }
  const refreshed = await refreshSessionAccessToken();
  if (refreshed && getStoredAuthUser()?.role === role) return refreshed;
  if (!refreshed && existing && isAccessTokenExpired(existing)) {
    notifyAuthSessionExpired();
  }
  return null;
}
export async function ensureAdminSession() {
  return ensureRoleSession('admin');
}
export async function ensureTeacherSession() {
  return ensureRoleSession('teacher');
}
export async function ensureStudentSession() {
  return ensureRoleSession('student');
}

export async function ensureSessionAccessToken(
  expectedRole?: 'student' | 'teacher' | 'admin',
): Promise<string | null> {
  const existingToken = getAccessToken();
  const existingUser = getStoredAuthUser();
  if (existingToken && !isAccessTokenExpired(existingToken)) {
    if (!expectedRole || !existingUser?.role || existingUser.role === expectedRole) {
      return existingToken;
    }
  }

  const refreshed = await refreshSessionAccessToken();
  if (refreshed) {
    const refreshedUser = getStoredAuthUser();
    if (!expectedRole || !refreshedUser?.role || refreshedUser.role === expectedRole) {
      return refreshed;
    }
  }

  if (!refreshed && existingToken && isAccessTokenExpired(existingToken)) {
    notifyAuthSessionExpired();
  }

  return null;
}

export interface SessionRoomWindowState {
  isOpen: boolean;
  isInProgress: boolean;
  openAtIso?: string;
  minutesUntilOpen: number;
  badgeLabelVi: string;
  badgeLabelEn: string;
  ctaLabelVi: string;
  ctaLabelEn: string;
}

export function computeSessionRoomState(
  session: {
    startAt?: string;
    endAt?: string;
    status: string;
    roomCode?: string;
    teacherJoinedAt?: string;
    studentJoinedAt?: string;
  },
  openBeforeMinutes = 10,
  closeAfterMinutes = 15,
): SessionRoomWindowState {
  if (session.status !== 'scheduled' && session.status !== 'in_progress') {
    return {
      isOpen: false,
      isInProgress: false,
      minutesUntilOpen: 0,
      badgeLabelVi: session.status === 'completed' ? 'Đã kết thúc' : 'Đã đóng',
      badgeLabelEn: session.status === 'completed' ? 'Completed' : 'Closed',
      ctaLabelVi: 'Xem lại buổi học',
      ctaLabelEn: 'Review session',
    };
  }
  if (!session.startAt) {
    return {
      isOpen: false,
      isInProgress: false,
      minutesUntilOpen: 0,
      badgeLabelVi: 'Chưa có lịch mở phòng',
      badgeLabelEn: 'Not scheduled',
      ctaLabelVi: 'Chưa đến giờ mở phòng',
      ctaLabelEn: 'Not open yet',
    };
  }

  const nowMs = Date.now();
  const startMs = new Date(session.startAt).getTime();
  const endMs = session.endAt ? new Date(session.endAt).getTime() : startMs + 45 * 60_000;
  const openAtMs = startMs - openBeforeMinutes * 60_000;
  const closeAtMs = endMs + closeAfterMinutes * 60_000;

  if (nowMs > closeAtMs) {
    return {
      isOpen: false,
      isInProgress: false,
      minutesUntilOpen: 0,
      badgeLabelVi: 'Đã kết thúc',
      badgeLabelEn: 'Completed',
      ctaLabelVi: 'Xem lại buổi học',
      ctaLabelEn: 'Review session',
    };
  }

  if (nowMs >= openAtMs && nowMs <= closeAtMs) {
    const isLive = session.status === 'in_progress';
    return {
      isOpen: true,
      isInProgress: isLive,
      openAtIso: new Date(openAtMs).toISOString(),
      minutesUntilOpen: 0,
      badgeLabelVi: isLive ? '● Phòng đang học trực tiếp' : '● Đến giờ học · Phòng đã mở',
      badgeLabelEn: isLive ? '● Live in progress' : '● Room is open now',
      ctaLabelVi: 'Tham gia phòng ngay',
      ctaLabelEn: 'Join live room',
    };
  }

  if (nowMs < openAtMs) {
    const mins = Math.max(1, Math.ceil((openAtMs - nowMs) / 60_000));
    const timeRemainingLabel =
      mins >= 1440
        ? `${Math.floor(mins / 1440)} ngày nữa`
        : mins >= 60
          ? `${Math.floor(mins / 60)}h ${mins % 60}p nữa`
          : `${mins} phút nữa`;
    return {
      isOpen: false,
      isInProgress: false,
      openAtIso: new Date(openAtMs).toISOString(),
      minutesUntilOpen: mins,
      badgeLabelVi: `Mở trước ${openBeforeMinutes}p (còn ${timeRemainingLabel})`,
      badgeLabelEn: `Opens T-${openBeforeMinutes}m (in ${timeRemainingLabel})`,
      ctaLabelVi: 'Chưa đến giờ mở phòng',
      ctaLabelEn: 'Not open yet',
    };
  }

  return {
    isOpen: false,
    isInProgress: false,
    minutesUntilOpen: 0,
    badgeLabelVi: 'Đã qua khung giờ mở phòng',
    badgeLabelEn: 'Window closed',
    ctaLabelVi: 'Xem phòng học',
    ctaLabelEn: 'View room',
  };
}

export async function apiJson<T>(
  path: string,
  init?: RequestInit,
): Promise<{ ok: true; data: T } | { ok: false; status: number; code?: string; message: string }> {
  if (typeof fetch === 'undefined') {
    return { ok: false, status: 0, code: 'FETCH_UNAVAILABLE', message: 'Fetch unavailable' };
  }

  const token = getAccessToken();
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  try {
    let res = await fetch(path, {
      ...init,
      headers,
      credentials: 'include',
    });

    if (res.status === 401 && !path.includes('/auth/login') && !path.includes('/auth/refresh')) {
      const refreshedToken = await refreshSessionAccessToken();
      if (refreshedToken) {
        headers.set('Authorization', `Bearer ${refreshedToken}`);
        res = await fetch(path, {
          ...init,
          headers,
          credentials: 'include',
        });
      } else if (token) {
        notifyAuthSessionExpired();
      }
    }

    const body = (await res.json().catch(() => ({}))) as {
      data?: T;
      error?: { code?: string; message?: string };
    };
    if (!res.ok || body.data === undefined) {
      return {
        ok: false,
        status: res.status,
        code: body.error?.code,
        message: body.error?.message ?? `HTTP ${res.status}`,
      };
    }
    return { ok: true, data: body.data };
  } catch {
    return { ok: false, status: 0, code: 'NETWORK_ERROR', message: 'Network unavailable' };
  }
}

export function mapApiInvoiceToRecord(
  inv: ApiInvoiceDto,
  studentLabel = 'Học viên',
): LiveInvoiceRecord {
  const meta = inv.payment?.paymentMeta;
  const hasProof = Boolean(meta?.proofSubmittedAt);
  return {
    id: inv.id,
    code: inv.invoiceCode,
    studentName: studentLabel,
    packageName: inv.packageName ?? `Gói đăng ký · ${inv.invoiceCode}`,
    sessionsCount: inv.sessionsCount ?? 0,
    amountVnd: inv.totalVnd,
    status:
      inv.status === 'paid' ? 'paid' : hasProof ? 'pending_verification' : 'awaiting_transfer',
    invoiceRawStatus: inv.status,
    enrollmentId: inv.enrollmentId,
    enrollmentStatus: inv.enrollmentStatus,
    teacherName: inv.teacherName,
    paymentHoldExpiresAt: inv.paymentHoldExpiresAt,
    createdAtLabel: inv.paidAt
      ? inv.paidAt.slice(0, 10)
      : inv.status === 'void'
        ? 'Đã huỷ'
        : 'Chờ đối soát',
    bankInfo: {
      bankName: meta?.bankName || 'Chưa cấu hình ngân hàng',
      accountNumber: meta?.accountNumber || '',
      accountHolder: meta?.accountHolder || '',
      transferNote: meta?.transferNote ?? inv.invoiceCode,
    },
    paymentId: inv.payment?.id,
    isLiveApi: true,
    vietQrImageUrl: meta?.vietQrImageUrl,
    checkoutUrl: meta?.checkoutUrl,
    paymentProof: hasProof
      ? {
          proofFileUrl: meta?.proofFileUrl,
          proofFileName: meta?.proofFileName,
          payerName: meta?.payerName,
          payerPhone: meta?.payerPhone,
          receiptEmail: meta?.receiptEmail,
          needOfficialReceipt: meta?.needOfficialReceipt,
          receiptEntityName: meta?.receiptEntityName,
          taxOrIdNumber: meta?.taxOrIdNumber,
          proofSubmittedAt: meta?.proofSubmittedAt,
          transactionRef: inv.payment?.transactionRef,
        }
      : undefined,
  };
}

export function mapApiLedgerEntries(res: ApiLedgerResponse): LedgerEntry[] {
  return res.items.map((item) => ({
    id: item.id,
    occurredAt: item.createdAt
      ? new Date(item.createdAt).toLocaleString('vi-VN', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '—',
    type:
      item.type === 'purchase' || item.type === 'makeup_credit'
        ? 'credit'
        : item.type === 'cancel_refund'
          ? 'refund'
          : item.type === 'booking_debit'
            ? 'debit'
            : item.type === 'penalty'
              ? 'penalty'
              : 'adjustment',
    delta: item.delta,
    reason: item.reason,
    actor: 'Hệ thống',
  }));
}

export interface ApiSlotDto {
  startAt: string;
  endAt: string;
  teacherTimezone: string;
  teacherLocalLabel: string;
  studentTimezone: string;
  studentLocalLabel: string;
}

export type BookedSlotReason = 'teacher_booked' | 'booked_by_you' | 'student_conflict';

export interface ApiBookedSlotDto extends ApiSlotDto {
  reason: BookedSlotReason;
}

export interface ApiEnrollmentDto {
  id: string;
  studentId: string;
  studentName?: string;
  teacherId?: string;
  teacherName?: string;
  courseId: string;
  courseTitle?: string;
  courseTargetCefrRange?: string[];
  packageId: string;
  packageName?: string;
  status: string;
  mentorshipStatus?: 'pending' | 'active' | 'ended';
  purchasedSessions: number;
  durationMinutes?: number;
  remainingSessions: number;
  activatedAt?: string;
  expiresAt?: string;
  paymentHoldExpiresAt?: string;
}

export interface ApiQuickNoteDto {
  id: string;
  kind: 'vocab' | 'grammar' | 'pronunciation';
  term: string;
  correction: string;
  contextNote?: string;
}

export interface ApiChatMsgDto {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: 'student' | 'teacher';
  text: string;
  sentAt: string;
}

export interface ApiSessionMaterialDto {
  id: string;
  title: string;
  url: string;
  kind: 'slide' | 'pdf' | 'audio' | 'link';
  addedAt?: string;
}

export interface ApiSessionDto {
  learningGoals?: { code: string; label: string }[];
  id: string;
  studentId: string;
  teacherId: string;
  studentName?: string;
  teacherName?: string;
  studentTimezone?: string;
  teacherTimezone?: string;
  enrollmentId?: string;
  isTrial: boolean;
  title: string;
  startAt: string;
  endAt: string;
  startedAt?: string;
  endedAt?: string;
  teacherJoinedAt?: string;
  studentJoinedAt?: string;
  durationMinutes: number;
  status: string;
  isActive: boolean;
  rescheduleCount: number;
  seriesId?: string;
  meetingProvider: 'jitsi' | 'manual_link';
  roomCode: string;
  joinUrl: string;
  recordingUrl?: string;
  recordingNote?: string;
  materials?: ApiSessionMaterialDto[];
  sharedNotes: string;
  quickNotes: ApiQuickNoteDto[];
  chatMessages?: ApiChatMsgDto[];
}

export interface ApiTeacherProfileDetailDto extends ApiTeacherDto {
  reviewStatus?: 'pending' | 'approved' | 'rejected';
  weeklyAvailability: { dayOfWeek: number; startTime: string; endTime: string }[];
}

export async function downloadSessionIcsFile(sessionId: string): Promise<boolean> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return false;
  const token = getAccessToken();
  try {
    const res = await fetch(`/api/v1/sessions/${sessionId}/ics`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      credentials: 'include',
    });
    if (!res.ok) return false;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `session-${sessionId}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

export interface ApiQualityAlertDto {
  id: string;
  type: string;
  severity: 'high' | 'medium';
  title: string;
  detail: string;
  status: 'open' | 'ack' | 'resolved';
  resolutionNote?: string;
}

export interface ApiPayrollDto {
  notes?: string;
  approvedAt?: string;
  paidAt?: string;
  id: string;
  month: string;
  teacherId: string;
  teacherName: string;
  completedSessionsCount: number;
  noShowStudentSessionsCount: number;
  noShowTeacherSessionsCount: number;
  ratePerSessionVnd: number;
  grossVnd: number;
  bonusVnd: number;
  deductionVnd: number;
  netVnd: number;
  status: 'draft' | 'approved' | 'paid';
  lineItems: {
    sessionId: string;
    startAt: string;
    sessionStatus: string;
    studentName: string;
    amountVnd: number;
  }[];
}

export interface ApiPersonalizedPlanDto {
  weakestSkills: string[];
  dailyTasks: {
    id: string;
    kind: 'grammar' | 'vocab' | 'audio';
    title: string;
    reason: string;
    href: string;
  }[];
  paceForecast: {
    paceStatus: string;
    estimatedRemainingSessions: number;
    sessionsPerWeek: number;
    projectedDateIso: string | null;
    gainPerLesson: number | null;
  } | null;
}

export interface ApiStudentDashboardDto {
  remainingSessions: number;
  currentCefr: string | null;
  goal?: {
    goalType?: string;
    targetScore?: string;
    deadline?: string;
    description?: string;
  };
  measuredSkills?: string[];
  skillScores?: SkillRatings;
  personalizedPlan?: ApiPersonalizedPlanDto;
  upcomingSessions: {
    id: string;
    title: string;
    teacherId?: string;
    teacherName?: string;
    startAt: string;
    endAt: string;
    startedAt?: string;
    teacherJoinedAt?: string;
    studentJoinedAt?: string;
    durationMinutes: number;
    status?: string;
    meetingProvider?: 'jitsi' | 'manual_link';
    joinUrl?: string;
    roomCode: string;
  }[];
  pendingReviewSessions: {
    id: string;
    title: string;
    teacherName?: string;
    startAt: string;
  }[];
  recentReports: {
    id: string;
    sessionId: string;
    summary: string;
    submittedAt: string;
  }[];
}

export interface ApiTeacherDashboardDto {
  metrics: {
    completedSessions: number;
    reportsSubmitted: number;
    onTimeReportRate: number | null;
    teacherReliabilityRate: number | null;
    ratingAvg: number | null;
  };
  upcomingSessions: {
    id: string;
    title: string;
    studentId: string;
    studentName?: string;
    startAt: string;
    endAt: string;
    startedAt?: string;
    teacherJoinedAt?: string;
    studentJoinedAt?: string;
    durationMinutes?: number;
    status?: string;
    meetingProvider?: 'jitsi' | 'manual_link';
    joinUrl?: string;
    roomCode: string;
  }[];
  pendingReports: {
    sessionId: string;
    title: string;
    studentId?: string;
    studentName?: string;
    startAt: string;
    dueAt: string;
    overdue: boolean;
  }[];
  ungradedHomeworkCount?: number;
  proposedMilestonesCount?: number;
  currentMonthPayroll: ApiPayrollDto | null;
}

export interface ApiAdminDashboardDto {
  kpis: {
    activeStudentsCount: number;
    activeTeachersCount: number;
    completedSessions30d: number;
    monthlyRevenueVnd: number;
    monthlyReceivedVnd?: number;
    monthlyRefundedVnd?: number;
    pendingInvoicesCount: number;
    openAlertsCount: number;
    pendingTeacherProfilesCount?: number;
    unassignedPlacementsCount?: number;
    pendingPaymentProofCount?: number;
    todaySessionsCount?: number;
  };
  analytics?: {
    trialConversionRate: number | null;
    renewalRate: number | null;
    activeRetentionRate: number | null;
    teacherQualityRanking: {
      teacherId: string;
      teacherName: string;
      completedSessions: number;
      ratingAvg: number | null;
      onTimeReportRate: number | null;
      noShowCount: number;
    }[];
  };
  weeklyThroughput: { week: string; sessions: number }[];
  alerts: ApiQualityAlertDto[];
  todaySessions?: {
    id: string;
    title: string;
    startAt: string;
    endAt: string;
    status: string;
    studentName?: string;
    teacherName?: string;
  }[];
  capturedAt?: string;
}

export interface ApiProgressDigestDto {
  studentId: string;
  studentName: string;
  periodDays: number;
  generatedAt: string;
  currentCefr: string | null;
  targetCefr: string | null;
  paceStatus: string | null;
  hasGuardianEmail: boolean;
  attendance: {
    completed: number;
    missed: number;
    upcoming: number;
    totalStudyMinutes: number;
  };
  homework: {
    total: number;
    completed: number;
    completionRate: number;
  };
  vocabMasteredCount: number;
  skillGrowth: {
    skill: string;
    startScore: number;
    endScore: number;
    delta: number;
  }[];
  weaknesses: string[];
  highlights: {
    sessionId: string;
    summary: string;
    strengths: string[];
    weaknesses: string[];
    nextFocus?: string;
    submittedAt: string;
  }[];
}

export interface ApiParentReportDto {
  studentName: string;
  timezone: string;
  guardianName?: string;
  currentCefr: string | null;
  targetCefr: string | null;
  goal?: {
    goalType?: string;
    targetScore?: string;
    deadline?: string;
    description?: string;
  };
  paceStatus: string | null;
  measuredSkills: string[];
  skillScores: Record<string, number>;
  weaknesses: string[];
  attendance: {
    completed: number;
    missed: number;
    scheduled: number;
    totalStudyMinutes: number;
  };
  upcomingSessions: {
    id: string;
    title: string;
    teacherName: string;
    startAt: string;
    endAt: string;
    durationMinutes: number;
    status: string;
  }[];
  enrollments: {
    id: string;
    courseTitle: string;
    packageName: string;
    teacherName?: string;
    status: string;
    purchasedSessions: number;
    remainingSessions: number;
    expiresAt?: string;
  }[];
  recentReports: {
    id: string;
    sessionId: string;
    teacherName: string;
    summary: string;
    strengths: string[];
    weaknesses: string[];
    nextFocus?: string;
    homeworkSuggestion?: string;
    submittedAt: string;
  }[];
}

export interface ApiAiStatusDto {
  configured: boolean;
  provider: string;
  model: string;
  fallbackAvailable: boolean;
  strictMode: boolean;
}

export interface ApiInstantDiagnosticDto {
  autoScorePercent: number;
  correctCount: number;
  totalQuestions: number;
  estimatedCefr: string;
  estimatedBand: number;
  strengths: string[];
  weaknesses: string[];
  recommendedTrack: string;
  recommendedSessions: number;
  aiNote: string;
}

export interface ApiMilestoneDto {
  id: string;
  title: string;
  description: string;
  cefrTarget: CefrLevel;
  skillFocus:
    'listening' | 'speaking' | 'reading' | 'writing' | 'vocabulary' | 'grammar' | 'pronunciation';
  plannedSessions: number;
  completedSessions: number;
  status: 'pending' | 'in_progress' | 'completed' | 'proposed' | 'rejected';
  source: string;
  aiReason?: string;
}

export function mapApiMilestonesToView(milestones: ApiMilestoneDto[]): LearningMilestone[] {
  return milestones
    .filter((m) => m.status !== 'rejected')
    .map((m, idx) => ({
      id: m.id,
      order: idx + 1,
      title: m.title,
      description: m.description,
      cefrTarget: m.cefrTarget,
      skillsFocus: [m.skillFocus],
      plannedSessions: m.plannedSessions,
      completedSessions: m.completedSessions,
      status:
        m.status === 'proposed' || m.status === 'completed' || m.status === 'in_progress'
          ? m.status
          : 'upcoming',
      aiReason: m.aiReason,
    }));
}

export interface ApiLearningPathDto {
  _id: string;
  title: string;
  goalType?: string;
  targetCefr: string;
  sessionsPerWeek?: number;
  paceStatus: 'on_track' | 'at_risk' | 'off_track';
  milestones: ApiMilestoneDto[];
  evaluationNotes?: string;
  assignedTeacherId?: string;
  assignedTeacherName?: string;
  monitoring?: ApiLearningMonitoringDto;
}
export interface ApiLearningMonitoringDto {
  currentCefr: string | null;
  targetCefr: string | null;
  levelSource: string;
  warnings: string[];
  missingReportCount: number;
  scheduleRisk: boolean;
  estimate: {
    sessions: number;
    cefrGap: number;
    unmeasuredSkills: string[];
    measuredSkills: string[];
    gainPerLesson: number | null;
    evidenceCount: number;
    confidence: string;
    forecastSessions?: number | null;
    basis?: string;
  } | null;
  stages: {
    id: string;
    title: string;
    status: string;
    skill: string;
    observedSessions: number;
    scoredSessions: number;
    averageRecentScore: number | null;
    ready: boolean;
    blockers: string[];
  }[];
  progress: {
    attendedSessions: number;
    plannedSessions: number;
    completedStages: number;
    approvedStages: number;
    remainingSessions: number;
  };
  policy: { masteryThreshold: number; minEvidenceForCompletion: number };
  evidence: {
    id: string;
    type: string;
    date: string;
    ratings: Record<string, number>;
    level?: string;
    eligible: boolean;
  }[];
}

export interface ApiLessonDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  cefrLevel: string;
  skillFocus:
    'listening' | 'speaking' | 'reading' | 'writing' | 'vocabulary' | 'grammar' | 'pronunciation';
  sourceName?: string;
  sourceUrl?: string;
}

export interface ApiHomeworkDto {
  id: string;
  studentId: string;
  practiceMediaId?: string;
  title: string;
  homeworkType: string;
  skillFocus:
    'listening' | 'speaking' | 'reading' | 'writing' | 'vocabulary' | 'grammar' | 'pronunciation';
  durationMinutes?: number;
  prompt: string;
  status: 'assigned' | 'submitted' | 'graded' | 'overdue';
  submittedNote?: string;
  audioUrl?: string;
  submittedAnswers?: { questionId: string; answer: string }[];
  score?: number;
  maxScore: number;
  autoSuggestedScore?: number;
  teacherFeedback?: string;
  questions: {
    id: string;
    type: string;
    prompt: string;
    options?: string[];
    correctAnswer?: string;
    maxPoints?: number;
    partNumber?: number;
    partTitle?: string;
    passage?: string;
    wordBank?: string[];
  }[];
}

export interface ApiStudentProgressDto {
  currentCefr: string | null;
  measuredSkills?: string[];
  skillScores: Record<
    'listening' | 'speaking' | 'reading' | 'writing' | 'vocabulary' | 'grammar' | 'pronunciation',
    number
  >;
  snapshots: {
    id: string;
    source: string;
    cefrLevel: string | null;
    overallScore: number;
    capturedAt: string;
    skillScores?: SkillRatings;
  }[];
}

export interface ApiCourseExamDto {
  id: string;
  studentId: string;
  studentName?: string;
  studentEmail?: string;
  studentPhone?: string;
  teacherId?: string;
  teacherName?: string;
  enrollmentId?: string;
  previousExamId?: string;
  attemptNumber?: number;
  baselineSkillScores?: SkillRatings;
  baselineMeasuredSkills?: string[];
  assessedSkillScores?: Partial<SkillRatings>;
  nextSteps?: string;
  type: 'final';
  status: 'assigned' | 'submitted' | 'graded';
  courseTitle: string;
  title: string;
  instructions: string;
  targetCefr: string;
  passingScore: number;
  dueAt?: string;
  examQuestions: {
    id: string;
    prompt: string;
    options?: string[];
    correctAnswer?: string;
    maxPoints: number;
  }[];
  submittedAnswers: { questionId: string; answer: string }[];
  studentNotes?: string;
  speakingAudioUrl?: string;
  autoSuggestedScore?: number;
  submittedAt?: string;
  overallScore?: number;
  passed?: boolean;
  cefrResult?: string;
  teacherEvaluation?: string;
  gradedAt?: string;
  deliveryReceipts: {
    channel: 'in_app' | 'email' | 'sms';
    target: string;
    delivered: boolean;
    sentAt: string;
    messageId?: string;
    provider?: string;
    status?: 'simulated' | 'accepted' | 'failed';
  }[];
  createdAt?: string;
}

export async function downloadCourseResult(examId: string): Promise<boolean> {
  try {
    const token = getAccessToken();
    const response = await fetch(
      `/api/v1/learning-paths/final-exams/${encodeURIComponent(examId)}/result.csv`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
      },
    );
    if (!response.ok) return false;
    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `ket-qua-${examId}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

export interface ApiAuditLogDto {
  createdAt?: string;
  actorName?: string;
  id: string;
  actorId?: string;
  action: string;
  entity: string;
  entityId?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  ip?: string;
}

export interface ApiMatchedTeacherDto {
  teacherUserId: string;
  fullName: string;
  timezone: string;
  ratingAvg: number;
  specialties: string[];
  cefrLevels: string[];
  maxStudents?: number;
  activeStudentsCount?: number;
  isAvailableForPairing?: boolean;
  isPairedWithViewer?: boolean;
  occupancyStatus?: 'available' | 'paired_with_you' | 'occupied';
  score: number;
  reasons: string[];
}

export interface ApiAiLogDto {
  id: string;
  feature: string;
  provider: string;
  aiModel: string;
  studentId: string;
  status: 'proposed' | 'approved' | 'rejected' | 'failed';
  summary: string;
  result: Record<string, unknown>;
}

export interface ApiVocabDeckDto {
  id: string;
  slug: string;
  title: string;
  titleVi: string;
  description: string;
  category: 'cefr' | 'ielts' | 'business' | 'communication' | 'session_notes';
  cefrLevel: CefrLevel;
  goalType: GoalType;
  isSystem: boolean;
  sourceName?: string;
  sourceUrl?: string;
  cardsCount: number;
  dueCount: number;
  masteredCount: number;
}

export interface ApiVocabCardDto {
  id: string;
  deckId: string;
  term: string;
  ipa: string;
  partOfSpeech: string;
  meaningVi: string;
  definitionEn?: string;
  exampleEn?: string;
  audioUrl?: string;
  contextNote?: string;
  cefrLevel: CefrLevel;
  starred: boolean;
  repetitions: number;
  intervalDays: number;
  dueAt: string;
  isDue: boolean;
  intervalPreviews: {
    again: string;
    hard: string;
    good: string;
    easy: string;
  };
}

export interface ApiIpaSymbolDto {
  id: string;
  number: number;
  symbol: string;
  category: 'monophthong' | 'diphthong' | 'consonant';
  voicing: 'vowel' | 'voiced' | 'unvoiced';
  nameVi: string;
  articulationTipVi: string;
  vietnamesePitfallVi: string;
  spellingPatterns: string[];
  confusingPairSymbol?: string;
  examples: {
    word: string;
    highlightPart: string;
    ipa: string;
    meaningVi: string;
  }[];
  sampleSentence: {
    textEn: string;
    textVi: string;
    targetWord: string;
  };
}

export interface ApiMediaSegmentDto {
  index: number;
  speaker?: string;
  startSec: number;
  endSec: number;
  textEn: string;
  textVi: string;
  keyPhrase?: string;
}

export interface ApiMediaStudyGuideDto {
  summaryVi: string;
  patterns: { formula: string; meaningVi: string; exampleEn: string }[];
  usefulPhrases: string[];
  mindmapBranches: { label: string; items: string[] }[];
  quizItems: { id: string; question: string; options: string[]; answer: string }[];
  speakingPromptVi: string;
}

export interface ApiPracticeMediaLessonDto {
  id: string;
  slug: string;
  title: string;
  titleVi: string;
  topic: string;
  cefrLevel: CefrLevel;
  goalType: GoalType;
  durationSec: number;
  mediaType: 'mp4' | 'youtube' | 'speech';
  mediaUrl?: string;
  youtubeId?: string;
  sourceName: string;
  sourceUrl: string;
  licenseNote?: string;
  isSystem?: boolean;
  segments: ApiMediaSegmentDto[];
  studyGuide?: ApiMediaStudyGuideDto;
}

export interface ApiWordLookupDto {
  term: string;
  ipa: string;
  partOfSpeech: string;
  meaningVi: string;
  definitionEn: string;
  exampleEn?: string;
  audioUsUrl?: string;
  audioUkUrl?: string;
  cambridgeUrl: string;
  oxfordUrl: string;
}

export interface ApiPracticeStatsDto {
  streakDays: number;
  todayMinutes: number;
  dailyGoalMinutes: number;
  totalCardsLearned: number;
  totalAttempts: number;
  dueVocabCount?: number;
  heatmap30Days: { dateIso: string; count: number; minutes: number }[];
}

export interface ApiWordDiffDto {
  expected: string;
  actual?: string;
  status: 'exact' | 'wrong' | 'missing' | 'extra';
}

export interface ApiPracticeAttemptDto {
  id: string;
  studentId: string;
  studentName?: string;
  lessonId: string;
  lessonTitle?: string;
  segmentIndex: number;
  mode: 'dictation' | 'shadowing';
  typedText?: string;
  spokenTranscript?: string;
  autoScore: number;
  accuracyPct: number;
  fluencyPct?: number;
  completenessPct: number;
  wordDiffs: ApiWordDiffDto[];
  proposedStatus: 'proposed' | 'approved' | 'needs_retry';
  teacherFeedback?: string;
  verifiedScore?: number;
  reviewedAt?: string;
}
