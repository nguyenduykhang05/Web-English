import { SectionBanner } from '@/components/ui/SectionBanner';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Lock,
  QrCode,
  ShieldCheck,
  Sparkles,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  apiJson,
  getAccessToken,
  mapApiInvoiceToRecord,
  mapApiLedgerEntries,
  type ApiCourseDto,
  type ApiEnrollmentDto,
  type ApiInvoiceDto,
  type ApiLedgerResponse,
  type ApiMatchedTeacherDto,
  type ApiTeacherDto,
  type LiveInvoiceRecord,
} from '@/lib/apiClient';
import { computeLedgerBalance, formatVND } from '@/lib/utils';
import { usePlatformStore } from '@/stores/usePlatformStore';
import { useUIStore } from '@/stores/useUIStore';
import type { CoursePackage, LedgerEntry } from '@/types/domain';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Panel } from '@/components/ui/Panel';
import { PlacementDiagnosticModal } from '@/components/placement/PlacementDiagnosticModal';
import type { GoalType } from '@/types/domain';

function VietQrGraphic({ invoice }: { invoice: LiveInvoiceRecord }) {
  return invoice.vietQrImageUrl && /^https?:/.test(invoice.vietQrImageUrl) ? (
    <img
      src={invoice.vietQrImageUrl}
      alt={'VietQR thanh toán hóa đơn ' + invoice.code}
      width={240}
      height={240}
    />
  ) : (
    <p className="rounded-lg border border-hairline p-4 text-sm text-ink-secondary">
      Chưa có mã thanh toán. Trung tâm cần cấu hình tài khoản ngân hàng trước khi nhận chuyển khoản.
    </p>
  );
}

function mapCoursesToPackages(courses: ApiCourseDto[]): CoursePackage[] {
  return courses.flatMap((c) =>
    c.packages
      .filter((p) => p.isActive)
      .map((p) => ({
        id: p.id ?? p._id ?? p.code,
        name: p.name,
        subtitle: p.subtitle ?? c.title,
        goalType: c.goalType,
        sessionsCount: p.sessionsCount,
        durationMinutes: p.durationMinutes,
        validityDays: p.validityDays,
        priceVnd: p.priceVnd,
        originalPriceVnd: p.originalPriceVnd,
        features: p.features,
      })),
  );
}

export default function BillingPage() {
  const [searchParams] = useSearchParams();
  const { lang, pushToast } = useUIStore();
  const { ledger, invoices, markTransferSent } = usePlatformStore();
  const hasToken = Boolean(getAccessToken());
  const requestedTeacherId = searchParams.get('teacherId') ?? '';
  const requestedPkgCode = searchParams.get('packageCode') ?? searchParams.get('pkg') ?? '';

  const [qrInvoice, setQrInvoice] = useState<LiveInvoiceRecord | null>(null);
  const [livePackages, setLivePackages] = useState<CoursePackage[]>([]);
  const [liveTeachers, setLiveTeachers] = useState<ApiTeacherDto[]>([]);
  const [matchedTeachers, setMatchedTeachers] = useState<ApiMatchedTeacherDto[]>([]);
  const [liveEnrollments, setLiveEnrollments] = useState<ApiEnrollmentDto[]>([]);
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(requestedTeacherId);
  const [liveInvoices, setLiveInvoices] = useState<LiveInvoiceRecord[] | null>(null);
  const [liveLedger, setLiveLedger] = useState<{ balance: number; entries: LedgerEntry[] } | null>(
    null,
  );
  const [couponCode, setCouponCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'manual_bank_transfer' | 'vnpay_sandbox'>(
    'manual_bank_transfer',
  );
  const [enrollingPkgId, setEnrollingPkgId] = useState<string | null>(null);
  const [cancellingEnrollmentId, setCancellingEnrollmentId] = useState<string | null>(null);
  const [hasLiveCatalog, setHasLiveCatalog] = useState(false);
  const [loadingCatalog, setLoadingCatalog] = useState(() => Boolean(getAccessToken()));
  const [studentProfile, setStudentProfile] = useState<{
    currentCefr?: string;
    goal?: { goalType?: string };
  } | null>(null);
  const [placementDiagnosticOpen, setPlacementDiagnosticOpen] = useState(false);

  const loadBillingData = useCallback(async () => {
    try {
      const [coursesRes, teachersRes] = await Promise.all([
        apiJson<ApiCourseDto[]>('/api/v1/courses'),
        apiJson<{ items: ApiTeacherDto[] }>('/api/v1/teachers'),
      ]);
      if (coursesRes.ok && coursesRes.data.length > 0) {
        const flattened = mapCoursesToPackages(coursesRes.data);
        if (flattened.length > 0) {
          setLivePackages(flattened);
          setHasLiveCatalog(true);
        }
      }
      if (teachersRes.ok) {
        setLiveTeachers(teachersRes.data.items);
      }
    } finally {
      setLoadingCatalog(false);
    }

    if (!getAccessToken()) return;

    const [invRes, ledgerRes, enrRes, matchRes, meRes] = await Promise.all([
      apiJson<ApiInvoiceDto[]>('/api/v1/invoices'),
      apiJson<ApiLedgerResponse>('/api/v1/ledger/me'),
      apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
      apiJson<ApiMatchedTeacherDto[]>('/api/v1/enrollments/match-teachers'),
      apiJson<{ currentCefr?: string; goal?: { goalType?: string } }>('/api/v1/students/me'),
    ]);

    if (invRes.ok) {
      setLiveInvoices(invRes.data.map((inv) => mapApiInvoiceToRecord(inv)));
    }
    if (ledgerRes.ok) {
      setLiveLedger({
        balance: ledgerRes.data.balance,
        entries: mapApiLedgerEntries(ledgerRes.data),
      });
    }
    if (enrRes.ok) {
      setLiveEnrollments(enrRes.data);
    }
    if (matchRes.ok) {
      setMatchedTeachers(matchRes.data);
    }
    if (meRes.ok && meRes.data) {
      setStudentProfile(meRes.data);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let socket: Socket | null = null;
    void loadBillingData();
    const token = getAccessToken();
    if (token) {
      socket = io('/', { auth: { token }, transports: ['websocket', 'polling'] });
      socket.on('teachers:availability-updated', () => {
        if (!cancelled) void loadBillingData();
      });
    }
    return () => {
      cancelled = true;
      socket?.disconnect();
    };
  }, [loadBillingData]);

  const matchByTeacherId = useMemo(
    () => new Map(matchedTeachers.map((m) => [m.teacherUserId, m])),
    [matchedTeachers],
  );

  const orderedTeachers = useMemo(() => {
    const rankOrder = { paired_with_you: 0, available: 1, occupied: 2 } as const;
    return [...liveTeachers].sort((a, b) => {
      const ra = rankOrder[a.occupancyStatus ?? 'available'];
      const rb = rankOrder[b.occupancyStatus ?? 'available'];
      if (ra !== rb) return ra - rb;
      const sa = matchByTeacherId.get(a.userId)?.score ?? a.ratingAvg * 10;
      const sb = matchByTeacherId.get(b.userId)?.score ?? b.ratingAvg * 10;
      return sb - sa;
    });
  }, [liveTeachers, matchByTeacherId]);

  useEffect(() => {
    if (orderedTeachers.length === 0) return;
    setSelectedTeacherId((prev) => {
      const requested = requestedTeacherId
        ? orderedTeachers.find(
            (t) => t.userId === requestedTeacherId && t.isAvailableForPairing !== false,
          )
        : undefined;
      if (requested) return requested.userId;
      const existingValid = orderedTeachers.find(
        (t) => t.userId === prev && t.isAvailableForPairing !== false,
      );
      if (existingValid) return existingValid.userId;
      const firstOpen = orderedTeachers.find((t) => t.isAvailableForPairing !== false);
      return firstOpen?.userId ?? '';
    });
  }, [orderedTeachers, requestedTeacherId]);

  const selectedTeacher = orderedTeachers.find((t) => t.userId === selectedTeacherId);
  const anyTeacherAvailable = orderedTeachers.some((t) => t.isAvailableForPairing !== false);
  const displayedInvoices: LiveInvoiceRecord[] = hasToken ? (liveInvoices ?? []) : invoices;
  const displayedLedger = hasToken ? (liveLedger ? liveLedger.entries : []) : ledger;
  const balance = hasToken ? (liveLedger ? liveLedger.balance : 0) : computeLedgerBalance(ledger);

  const handleEnrollLivePackage = async (pkg: CoursePackage, pkgIndex: number) => {
    const token = getAccessToken();
    if (!token) {
      pushToast({ tone: 'danger', title: 'Vui lòng đăng nhập lại để đăng ký gói học.' });
      return;
    }

    if (!selectedTeacherId || selectedTeacher?.isAvailableForPairing === false) {
      pushToast({
        tone: 'danger',
        title: 'Chưa chọn được giảng viên 1-1 còn trống',
        description:
          'Mỗi giảng viên chỉ nhận 1 học viên tại một thời điểm. Vui lòng chọn giảng viên đang còn trống.',
      });
      return;
    }

    setEnrollingPkgId(pkg.id);
    let targetPkgId = pkg.id;
    if (!hasLiveCatalog) {
      const coursesRes = await apiJson<ApiCourseDto[]>('/api/v1/courses');
      if (coursesRes.ok && coursesRes.data.length > 0) {
        const flattened = mapCoursesToPackages(coursesRes.data);
        if (flattened.length > 0) {
          setLivePackages(flattened);
          setHasLiveCatalog(true);
          const matched =
            flattened.find((p) => p.name === pkg.name) ??
            flattened[Math.min(pkgIndex, flattened.length - 1)];
          if (matched) targetPkgId = matched.id;
        }
      }
    }

    const res = await apiJson<{
      invoice: { invoiceCode: string; totalVnd: number };
      payment: { paymentMeta?: { vietQrImageUrl?: string; checkoutUrl?: string } };
    }>('/api/v1/enrollments', {
      method: 'POST',
      body: JSON.stringify({
        packageId: targetPkgId,
        teacherId: selectedTeacherId,
        couponCode: couponCode.trim() ? couponCode.trim().toUpperCase() : undefined,
        paymentMethod,
      }),
    });
    setEnrollingPkgId(null);

    if (res.ok) {
      pushToast({
        tone: 'success',
        title: `Đã tạo hoá đơn ${res.data.invoice.invoiceCode}`,
        description: `Đã giữ chỗ giảng viên ${selectedTeacher?.fullName ?? ''} · Cần thanh toán: ${formatVND(res.data.invoice.totalVnd)}`,
      });
      setCouponCode('');
      await loadBillingData();
    } else {
      pushToast({
        tone: 'danger',
        title: 'Không thể tạo đăng ký',
        description: res.message,
      });
      await loadBillingData();
    }
  };

  const handleCancelPendingHold = async (enrollmentId: string) => {
    setCancellingEnrollmentId(enrollmentId);
    const res = await apiJson(`/api/v1/enrollments/${enrollmentId}/cancel`, {
      method: 'POST',
    });
    setCancellingEnrollmentId(null);
    if (res.ok) {
      pushToast({
        tone: 'success',
        title: 'Đã huỷ đơn giữ chỗ & mở lại giảng viên',
      });
      await loadBillingData();
    } else {
      pushToast({
        tone: 'danger',
        title: 'Không thể huỷ giữ chỗ',
        description: res.message,
      });
    }
  };

  const handleCopy = (text: string) => {
    void navigator.clipboard?.writeText(text);
    pushToast({
      tone: 'success',
      title: lang === 'vi' ? 'Đã sao chép nội dung' : 'Copied to clipboard',
      description: text,
    });
  };

  return (
    <div className="space-y-6">
      <SectionBanner kind="finance">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-ink">
              {lang === 'vi' ? 'Gói học & học phí' : 'Session Ledger & Billing'}
            </h1>
            <p className="text-sm text-ink-secondary mt-0.5">
              {lang === 'vi'
                ? 'Số buổi học còn lại luôn được tính trực tiếp từ lịch sử cộng/trừ/hoàn của sổ cái.'
                : 'Remaining session count is strictly computed from immutable ledger entries.'}
            </p>
          </div>
          <div className="px-4 py-2 rounded-[var(--radius-md)] bg-surface border border-hairline flex items-center gap-3">
            <span className="text-xs text-ink-secondary">Số dư hiện tại:</span>
            <span className="font-mono text-xl font-bold text-ink tabular-nums">
              {balance} buổi
            </span>
          </div>
        </div>
      </SectionBanner>
      {/* 0. Entry Placement Check Status Banner */}
      {hasToken && !studentProfile?.currentCefr ? (
        <div className="p-4 sm:p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-950 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-bold text-sm">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
              <span>
                {lang === 'vi'
                  ? 'Bạn chưa kiểm tra trình độ đầu vào'
                  : 'Entry Placement Test Required'}
              </span>
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed">
              {lang === 'vi'
                ? 'Hoàn thành bài đánh giá trước khi đăng ký. Kết quả được lưu vào hồ sơ và dùng để xây dựng lộ trình, lựa chọn khoá học và giáo viên phù hợp.'
                : 'Complete an assessment before enrolling. Your recorded result is used to plan learning and match suitable courses and teachers.'}
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setPlacementDiagnosticOpen(true)}
            className="shrink-0 font-bold"
          >
            <span>
              {lang === 'vi' ? 'Làm kiểm tra đầu vào ngay →' : 'Take Diagnostic Test Now →'}
            </span>
          </Button>
        </div>
      ) : hasToken && studentProfile?.currentCefr ? (
        <div className="p-4 sm:p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-950 dark:text-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-bold text-sm">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <span>
                {lang === 'vi'
                  ? `Đã xác định trình độ đầu vào: CEFR ${studentProfile.currentCefr} · Mục tiêu: ${(studentProfile.goal?.goalType ?? '1-1').toUpperCase()}`
                  : `Diagnostic Complete: CEFR ${studentProfile.currentCefr}`}
              </span>
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed">
              {lang === 'vi'
                ? 'Hệ thống đã đề xuất gói học và gợi ý giảng viên 1-1 phù hợp nhất với năng lực của bạn bên dưới.'
                : 'Recommended course package and matched 1-on-1 teacher have been pre-highlighted below.'}
            </p>
          </div>
          <Link to="/student/path">
            <Button variant="secondary" size="sm" className="shrink-0 font-medium">
              <span>{lang === 'vi' ? 'Xem lại lộ trình học →' : 'View Full Roadmap →'}</span>
            </Button>
          </Link>
        </div>
      ) : null}

      {/* Invoices */}
      <Panel>
        <h2 className="text-base font-bold text-ink mb-3">
          {lang === 'vi' ? 'Hoá đơn & Thanh toán chuyển khoản' : 'Invoices & Bank Transfers'}
        </h2>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-hairline text-ink-muted">
                <th className="py-2.5 pr-4 font-semibold">Mã hoá đơn</th>
                <th className="py-2.5 pr-4 font-semibold">Gói học</th>
                <th className="py-2.5 pr-4 font-semibold">Số tiền</th>
                <th className="py-2.5 pr-4 font-semibold">Trạng thái</th>
                <th className="py-2.5 text-right font-semibold">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {displayedInvoices.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-5 text-center text-ink-muted">
                    Chưa có hoá đơn đăng ký nào. Hãy chọn giảng viên 1-1 và gói học bên dưới.
                  </td>
                </tr>
              )}
              {displayedInvoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-3 pr-4 font-mono font-semibold text-ink">{inv.code}</td>
                  <td className="py-3 pr-4">
                    <p className="font-medium text-ink">{inv.packageName}</p>
                    <p className="text-ink-muted font-mono">
                      {inv.sessionsCount > 0 ? `+${inv.sessionsCount} buổi` : ''}
                      {inv.teacherName ? ` · GV: ${inv.teacherName}` : ''}
                    </p>
                  </td>
                  <td className="py-3 pr-4 font-mono font-bold text-ink tabular-nums">
                    {formatVND(inv.amountVnd)}
                  </td>
                  <td className="py-3 pr-4">
                    {inv.invoiceRawStatus === 'refunded' ? (
                      <Badge tone="neutral">Đã hoàn tiền</Badge>
                    ) : inv.invoiceRawStatus === 'void' ? (
                      <Badge tone="neutral">Đã huỷ / Hết giữ chỗ</Badge>
                    ) : inv.status === 'paid' ? (
                      <Badge tone="completed">Đã xác nhận · Đã cộng sổ cái</Badge>
                    ) : inv.status === 'pending_verification' ? (
                      <Badge tone="confirmed">Chờ Admin đối soát</Badge>
                    ) : (
                      <Badge tone="proposed">Chưa chuyển khoản · Đang giữ GV</Badge>
                    )}
                  </td>
                  <td className="py-3 text-right">
                    {inv.invoiceRawStatus === 'void' || inv.invoiceRawStatus === 'refunded' ? (
                      <span className="font-mono text-ink-muted">{inv.createdAtLabel}</span>
                    ) : inv.status !== 'paid' ? (
                      <div className="inline-flex flex-wrap items-center justify-end gap-2">
                        {inv.checkoutUrl && (
                          <a href={inv.checkoutUrl} target="_blank" rel="noreferrer">
                            <Button variant="primary" size="sm">
                              VNPay Sandbox
                            </Button>
                          </a>
                        )}
                        <Button variant="accent" size="sm" onClick={() => setQrInvoice(inv)}>
                          <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{lang === 'vi' ? 'Mở mã VietQR' : 'Pay via VietQR'}</span>
                        </Button>
                        {inv.isLiveApi && inv.enrollmentId && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={cancellingEnrollmentId === inv.enrollmentId}
                            onClick={() => void handleCancelPendingHold(inv.enrollmentId!)}
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Huỷ giữ chỗ</span>
                          </Button>
                        )}
                      </div>
                    ) : (
                      <span className="font-mono text-ink-muted">{inv.createdAtLabel}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* Immutable Ledger Audit Table */}
      <Panel>
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-base font-bold text-ink">
            {lang === 'vi'
              ? 'Nhật ký Buổi học đã đăng ký (sessionLedger)'
              : 'Session Ledger Journal'}
          </h2>
          <Badge tone="neutral" className="font-mono">
            {displayedLedger.length} giao dịch
          </Badge>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-hairline text-ink-muted">
                <th className="py-2 pr-4 font-semibold">Thời gian</th>
                <th className="py-2 pr-4 font-semibold">Loại</th>
                <th className="py-2 pr-4 font-semibold">Diễn giải</th>
                <th className="py-2 pr-4 font-semibold">Người thực hiện</th>
                <th className="py-2 text-right font-semibold">Biến động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {displayedLedger.map((row) => (
                <tr key={row.id}>
                  <td className="py-2.5 pr-4 font-mono text-ink-muted whitespace-nowrap">
                    {row.occurredAt}
                  </td>
                  <td className="py-2.5 pr-4">
                    <Badge
                      tone={
                        row.type === 'credit' || row.type === 'refund' ? 'completed' : 'neutral'
                      }
                    >
                      {row.type}
                    </Badge>
                  </td>
                  <td className="py-2.5 pr-4 text-ink">{row.reason}</td>
                  <td className="py-2.5 pr-4 text-ink-secondary">{row.actor}</td>
                  <td
                    className={`py-2.5 text-right font-mono font-bold tabular-nums ${
                      row.delta > 0 ? 'text-[var(--status-completed-text)]' : 'text-ink'
                    }`}
                  >
                    {row.delta > 0 ? `+${row.delta}` : row.delta}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* Active 1-1 Enrollments Summary */}
      {hasToken && liveEnrollments.some((e) => e.status === 'active' || e.status === 'paused') && (
        <Panel className="space-y-2.5 border-emerald-200/80 dark:border-emerald-800/60">
          <h2 className="text-sm font-bold text-ink flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            <span>Gói học 1-1 &amp; Giảng viên đang đồng hành</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {liveEnrollments
              .filter((e) => e.status === 'active' || e.status === 'paused')
              .map((enr) => (
                <div
                  key={enr.id}
                  className="p-3 rounded-[var(--radius-md)] bg-subtle border border-hairline text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-bold text-ink">
                      {enr.courseTitle ?? 'Khóa học 1-1'} · {enr.packageName ?? ''}
                    </p>
                    <p className="text-ink-secondary mt-0.5">
                      Giảng viên 1-1:{' '}
                      <strong className="text-ink">{enr.teacherName ?? 'Đã phân công'}</strong> ·{' '}
                      {enr.durationMinutes
                        ? `${enr.durationMinutes} phút/buổi`
                        : 'Chưa có thời lượng'}
                    </p>
                  </div>
                  <Badge tone="completed" className="font-mono">
                    Còn {enr.remainingSessions}/{enr.purchasedSessions} buổi
                  </Badge>
                </div>
              ))}
          </div>
        </Panel>
      )}

      <Panel className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-ink">Kế hoạch học của bạn</h2>
          <p className="text-sm text-ink-secondary">
            Xem lộ trình được xây dựng từ mục tiêu và kết quả đánh giá trước khi chọn gói học.
          </p>
        </div>
        <Link to="/student/path?tab=roadmap" className="workspace-button">
          Xem lộ trình học
        </Link>
      </Panel>

      {/* Step 1 Teacher Pairing + Step 2 Course Packages */}
      <Panel className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-ink">
              {lang === 'vi'
                ? 'Đăng ký khóa học & Chọn giảng viên 1-1 độc quyền'
                : 'Select 1-on-1 Teacher & Course Package'}
            </h2>
            <p className="text-xs text-ink-secondary">
              {lang === 'vi'
                ? 'Quy tắc 1-1: Mỗi giảng viên chỉ nhận 1 học viên tại một thời điểm. Giảng viên đã có học viên đăng ký sẽ tự động khóa.'
                : '1-on-1 rule: Each teacher pairs with 1 active student at a time.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={paymentMethod}
              onChange={(e) =>
                setPaymentMethod(e.target.value as 'manual_bank_transfer' | 'vnpay_sandbox')
              }
              aria-label="Phương thức thanh toán"
              className="h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
            >
              <option value="manual_bank_transfer">Chuyển khoản VietQR</option>
              <option value="vnpay_sandbox">VNPay Sandbox</option>
            </select>
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder="Mã giảm giá (vd: WEBENGLISH10)"
              aria-label="Mã giảm giá"
              className="h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs font-mono text-ink"
            />
          </div>
        </div>

        {orderedTeachers.length > 0 && (
          <div className="space-y-2.5 pt-1">
            <p className="text-xs font-semibold text-ink-secondary">
              Bước 1 · Chọn giảng viên 1-1 phụ trách suốt khóa học:
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {orderedTeachers.map((teacher) => {
                const status = teacher.occupancyStatus ?? 'available';
                const isOccupied = teacher.isAvailableForPairing === false || status === 'occupied';
                const isSelected = selectedTeacherId === teacher.userId && !isOccupied;
                const match = matchByTeacherId.get(teacher.userId);
                return (
                  <button
                    key={teacher.userId}
                    type="button"
                    disabled={isOccupied}
                    onClick={() => setSelectedTeacherId(teacher.userId)}
                    className={`p-3 rounded-[var(--radius-md)] border text-left ui-transition ${
                      isOccupied
                        ? 'bg-subtle/60 border-hairline opacity-65 cursor-not-allowed'
                        : isSelected
                          ? 'bg-accent-soft/80 border-accent shadow-2xs cursor-pointer'
                          : 'bg-surface border-hairline hover:bg-subtle cursor-pointer'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ink truncate">{teacher.fullName}</p>
                        <p className="text-[11px] text-ink-muted truncate mt-0.5">
                          {teacher.specialties.map((s) => s.toUpperCase()).join(' · ') ||
                            '1-1 Coach'}
                        </p>
                      </div>
                      {status === 'paired_with_you' ? (
                        <Badge tone="completed" className="shrink-0">
                          Giảng viên của bạn
                        </Badge>
                      ) : isOccupied ? (
                        <Badge tone="alert" className="shrink-0">
                          <Lock className="h-3 w-3 mr-0.5 inline" aria-hidden="true" />
                          Đã kín lịch 1-1
                        </Badge>
                      ) : (
                        <Badge tone="confirmed" className="shrink-0">
                          Còn trống
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-ink-muted mt-1.5">
                      {teacher.reviewsCount > 0
                        ? teacher.ratingAvg.toFixed(1) + '/5'
                        : 'Chưa có đánh giá'}{' '}
                      · {teacher.timezone}
                      {match ? ` · ${match.score}% hợp` : ''}
                    </p>
                  </button>
                );
              })}
            </div>
            {!anyTeacherAvailable && (
              <div className="p-3 rounded-[var(--radius-md)] border border-[var(--status-alert-border)] bg-[var(--status-alert-bg)] text-xs text-[var(--status-alert-text)]">
                Hiện tại tất cả giảng viên đều đã kín lịch kèm 1-1. Vui lòng quay lại khi có giảng
                viên trống hoặc liên hệ quản trị viên.
              </div>
            )}
          </div>
        )}

        <div className="space-y-2 pt-2 border-t border-hairline">
          <p className="text-xs font-semibold text-ink-secondary">
            Bước 2 · Chọn gói buổi học
            {selectedTeacher ? ` (đồng hành cùng ${selectedTeacher.fullName})` : ''}:
          </p>
          <div id="packages-grid" className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {livePackages.map((pkg, pkgIndex) => {
              const isSelectedPkg = Boolean(requestedPkgCode && pkg.id === requestedPkgCode);

              return (
                <div
                  key={pkg.id}
                  className={`p-4 rounded-[var(--radius-md)] border flex flex-col justify-between gap-3 ui-transition ${
                    isSelectedPkg
                      ? 'border-accent bg-accent-soft/30 shadow-xs'
                      : 'border-hairline bg-surface'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-ink">{pkg.name}</p>
                      {isSelectedPkg && (
                        <Badge tone="confirmed" className="shrink-0 text-[10px]">
                          <Sparkles className="h-3 w-3 mr-0.5 inline" /> Gói bạn đã chọn
                        </Badge>
                      )}
                    </div>
                    <p className="font-mono text-lg font-bold text-accent tabular-nums">
                      {formatVND(pkg.priceVnd)}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {pkg.subtitle} · {pkg.sessionsCount} buổi × {pkg.durationMinutes} phút
                    </p>
                  </div>
                  <Button
                    variant={isSelectedPkg ? 'primary' : 'secondary'}
                    size="sm"
                    disabled={
                      enrollingPkgId === pkg.id ||
                      loadingCatalog ||
                      (hasToken &&
                        (!selectedTeacherId || selectedTeacher?.isAvailableForPairing === false))
                    }
                    onClick={() => void handleEnrollLivePackage(pkg, pkgIndex)}
                  >
                    {enrollingPkgId === pkg.id ? 'Đang tạo đơn...' : 'Đăng ký & Tạo VietQR'}
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      </Panel>

      {/* VietQR Modal */}
      <Modal
        open={Boolean(qrInvoice)}
        onClose={() => setQrInvoice(null)}
        title={`Chuyển khoản VietQR · ${qrInvoice?.code ?? ''}`}
        subtitle={qrInvoice?.packageName}
      >
        {qrInvoice && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-[auto_minmax(0,1fr)] gap-5 items-center">
              <VietQrGraphic invoice={qrInvoice} />

              <div className="space-y-2.5 text-xs">
                <div>
                  <span className="text-ink-muted">Ngân hàng</span>
                  <p className="font-semibold text-ink">{qrInvoice.bankInfo.bankName}</p>
                </div>
                <div>
                  <span className="text-ink-muted">Số tài khoản</span>
                  <div className="flex items-center gap-2">
                    <p className="font-mono font-bold text-sm text-ink">
                      {qrInvoice.bankInfo.accountNumber}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopy(qrInvoice.bankInfo.accountNumber)}
                      aria-label="Sao chép số tài khoản"
                      className="p-1 text-accent hover:bg-subtle rounded cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div>
                  <span className="text-ink-muted">Số tiền chính xác</span>
                  <p className="font-mono font-bold text-base text-accent tabular-nums">
                    {formatVND(qrInvoice.amountVnd)}
                  </p>
                </div>
                <div>
                  <span className="text-ink-muted">Nội dung chuyển khoản</span>
                  <div className="flex items-center gap-2">
                    <p className="font-mono font-semibold text-ink">
                      {qrInvoice.bankInfo.transferNote}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopy(qrInvoice.bankInfo.transferNote)}
                      aria-label="Sao chép nội dung chuyển khoản"
                      className="p-1 text-accent hover:bg-subtle rounded cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-[var(--radius-md)] bg-subtle text-xs text-ink-secondary flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Sau khi nhấn &ldquo;Tôi đã chuyển khoản&rdquo;, Admin có thể xác nhận ngay tại màn
                hình Tuyển sinh &amp; Thanh toán để cộng +{qrInvoice.sessionsCount} buổi vào sổ cái.
              </span>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setQrInvoice(null)}>
                Đóng
              </Button>
              {!qrInvoice.isLiveApi && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    markTransferSent(qrInvoice.id);
                    pushToast({
                      tone: 'success',
                      title: 'Đã gửi xác nhận chuyển khoản',
                      description: 'Vào vai trò Admin → Tuyển sinh & Thanh toán để duyệt ngay.',
                    });
                    setQrInvoice(null);
                  }}
                >
                  Tôi đã chuyển khoản
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Placement Diagnostic Modal (Admin Google Docs + Form) */}
      <PlacementDiagnosticModal
        isOpen={placementDiagnosticOpen}
        onClose={() => setPlacementDiagnosticOpen(false)}
        targetGoal={(studentProfile?.goal?.goalType as GoalType) || 'all'}
        onGradedSuccess={() => {
          void loadBillingData();
        }}
      />
    </div>
  );
}
