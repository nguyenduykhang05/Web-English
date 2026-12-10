import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  QrCode,
  Receipt,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  apiJson,
  getAccessToken,
  getStoredAuthUser,
  mapApiInvoiceToRecord,
  mapApiLedgerEntries,
  type ApiCourseDto,
  type ApiEnrollmentDto,
  type ApiInvoiceDto,
  type ApiLedgerResponse,
  type ApiMatchedTeacherDto,
  type ApiSessionDto,
  type ApiTeacherDto,
  type LiveInvoiceRecord,
} from '@/lib/apiClient';
import {
  COURSE_TRACKS,
  getTrackByGoalType,
  getTrackById,
  resolveUnlockedLevelIndex,
  type CourseTrackId,
} from '@/lib/courseTracksCatalog';
import { formatFriendlyTimezone } from '@/lib/bookingHelpers';
import { computeLedgerBalance, formatVND } from '@/lib/utils';
import { usePlatformStore } from '@/stores/usePlatformStore';
import { useUIStore } from '@/stores/useUIStore';
import type { CoursePackage, GoalType, LedgerEntry, LedgerEntryType } from '@/types/domain';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DashboardDesk, DeskSection } from '@/components/ui/DashboardDesk';
import { Modal } from '@/components/ui/Modal';
import { LoadingSkeleton } from '@/components/ui/States';
import { WorkspaceHeading } from '@/components/ui/Workspace';
import { PlacementDiagnosticModal } from '@/components/placement/PlacementDiagnosticModal';
import './billing.css';

interface BillingPackageItem extends CoursePackage {
  code: string;
  courseId: string;
  courseTitle: string;
}

type BillingTab = 'packages' | 'invoices' | 'history';
type ModalStep = 'closed' | 'checkout' | 'qr_proof';

const MAX_PROOF_BYTES = 5 * 1024 * 1024;

const LEDGER_TYPE_LABELS: Record<LedgerEntryType | string, string> = {
  credit: 'Cộng buổi',
  debit: 'Trừ buổi',
  refund: 'Hoàn buổi',
  penalty: 'Khấu trừ',
  adjustment: 'Điều chỉnh',
  expire: 'Hết hạn',
};

function VietQrGraphic({ invoice }: { invoice: LiveInvoiceRecord }) {
  return invoice.vietQrImageUrl && /^https?:/.test(invoice.vietQrImageUrl) ? (
    <div className="billing-qr-img-wrap">
      <img
        src={invoice.vietQrImageUrl}
        alt={'VietQR thanh toán hóa đơn ' + invoice.code}
        width={216}
        height={216}
      />
    </div>
  ) : (
    <p className="rounded-lg border border-hairline p-4 text-xs text-ink-secondary">
      Chưa có mã QR thanh toán tự động. Vui lòng chuyển khoản theo thông tin tài khoản hoặc liên hệ
      Admin để cấu hình ngân hàng.
    </p>
  );
}

function mapCoursesToPackages(courses: ApiCourseDto[]): BillingPackageItem[] {
  return courses
    .filter((c) => c.isPublished !== false)
    .flatMap((c) => {
      const courseId = c.id ?? c._id ?? c.slug;
      const active = c.packages.filter((p) => p.isActive !== false);
      const official = active.filter((p) => !/^PKG_TEST_/i.test(p.code));
      const scoped = official.length > 0 ? official : active;

      return [...scoped]
        .sort((a, b) => a.sessionsCount - b.sessionsCount)
        .map((p) => ({
          id: p.id ?? p._id ?? p.code,
          code: p.code,
          courseId,
          courseTitle: c.title,
          name: p.name,
          subtitle: p.subtitle ?? c.title,
          goalType: c.goalType,
          sessionsCount: p.sessionsCount,
          durationMinutes: p.durationMinutes,
          validityDays: p.validityDays,
          priceVnd: p.priceVnd,
          originalPriceVnd: p.originalPriceVnd,
          features: p.features,
        }));
    });
}

function fileToBase64Payload(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Không thể đọc tệp đã chọn'));
    reader.readAsDataURL(file);
  });
}

export default function BillingPage() {
  const [searchParams] = useSearchParams();
  const { lang, pushToast } = useUIStore();
  const { ledger, invoices, markTransferSent } = usePlatformStore();
  const hasToken = Boolean(getAccessToken());
  const requestedTeacherId = searchParams.get('teacherId') ?? '';
  const requestedPkgCode = searchParams.get('packageCode') ?? searchParams.get('pkg') ?? '';
  const requestedTrackParam = searchParams.get('track') ?? '';
  const requestedLevelParam = searchParams.get('level') ?? '';
  const requestedTab = searchParams.get('tab');

  const [activeTab, setActiveTab] = useState<BillingTab>(() =>
    requestedTab === 'invoices' || requestedTab === 'history' ? requestedTab : 'packages',
  );
  const [selectedTrackOverride, setSelectedTrackOverride] = useState<CourseTrackId | ''>('');
  const [selectedLevelOverride, setSelectedLevelOverride] = useState<string>('');
  const [showAllHistory, setShowAllHistory] = useState(false);
  const appliedPkgCodeRef = useRef<string>('');

  // Modal state: 'closed' -> 'checkout' (step 1) -> 'qr_proof' (step 2)
  const [modalStep, setModalStep] = useState<ModalStep>('closed');
  const [checkoutTarget, setCheckoutTarget] = useState<{
    pkg: BillingPackageItem;
    pkgIndex: number;
  } | null>(null);
  const [qrInvoice, setQrInvoice] = useState<LiveInvoiceRecord | null>(null);

  // Checkout & Payment Proof form state (inside modal only)
  const [couponCode, setCouponCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'manual_bank_transfer' | 'vnpay_sandbox'>(
    'manual_bank_transfer',
  );
  const [payerName, setPayerName] = useState('');
  const [payerPhone, setPayerPhone] = useState('');
  const [receiptEmail, setReceiptEmail] = useState('');
  const [transactionRef, setTransactionRef] = useState('');
  const [proofFileUrl, setProofFileUrl] = useState('');
  const [proofFileName, setProofFileName] = useState('');
  const [proofPreviewUrl, setProofPreviewUrl] = useState('');
  const [needOfficialReceipt, setNeedOfficialReceipt] = useState(false);
  const [receiptEntityName, setReceiptEntityName] = useState('');
  const [taxOrIdNumber, setTaxOrIdNumber] = useState('');
  const [proofNotes, setProofNotes] = useState('');
  const [uploadingProof, setUploadingProof] = useState(false);
  const [submittingProof, setSubmittingProof] = useState(false);

  const [livePackages, setLivePackages] = useState<BillingPackageItem[]>([]);
  const [liveTeachers, setLiveTeachers] = useState<ApiTeacherDto[]>([]);
  const [matchedTeachers, setMatchedTeachers] = useState<ApiMatchedTeacherDto[]>([]);
  const [liveEnrollments, setLiveEnrollments] = useState<ApiEnrollmentDto[]>([]);
  const [liveSessions, setLiveSessions] = useState<ApiSessionDto[]>([]);
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(requestedTeacherId);
  const [liveInvoices, setLiveInvoices] = useState<LiveInvoiceRecord[] | null>(null);
  const [liveLedger, setLiveLedger] = useState<{ balance: number; entries: LedgerEntry[] } | null>(
    null,
  );
  const [creatingEnrollment, setCreatingEnrollment] = useState(false);
  const [cancellingEnrollmentId, setCancellingEnrollmentId] = useState<string | null>(null);
  const [hasLiveCatalog, setHasLiveCatalog] = useState(false);
  const [loadingCatalog, setLoadingCatalog] = useState(() => Boolean(getAccessToken()));
  const [studentProfile, setStudentProfile] = useState<{
    currentCefr?: string;
    goal?: { goalType?: string };
  } | null>(null);
  const [placementDiagnosticOpen, setPlacementDiagnosticOpen] = useState(false);

  useEffect(() => {
    if (requestedTab === 'invoices' || requestedTab === 'history' || requestedTab === 'packages') {
      setActiveTab(requestedTab);
    }
  }, [requestedTab]);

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

    const [invRes, ledgerRes, enrRes, matchRes, meRes, sesRes] = await Promise.all([
      apiJson<ApiInvoiceDto[]>('/api/v1/invoices'),
      apiJson<ApiLedgerResponse>('/api/v1/ledger/me'),
      apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
      apiJson<ApiMatchedTeacherDto[]>('/api/v1/enrollments/match-teachers'),
      apiJson<{ currentCefr?: string; goal?: { goalType?: string } }>('/api/v1/students/me'),
      apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=100'),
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
    if (sesRes.ok) {
      setLiveSessions(sesRes.data.items ?? []);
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

  useEffect(() => {
    if (!requestedPkgCode || loadingCatalog || livePackages.length === 0) return;
    if (appliedPkgCodeRef.current !== requestedPkgCode) {
      appliedPkgCodeRef.current = requestedPkgCode;
      const matched = livePackages.find(
        (p) => p.id === requestedPkgCode || p.code === requestedPkgCode,
      );
      setActiveTab('packages');
      if (matched) {
        const matchedTrack = getTrackByGoalType(matched.goalType);
        if (matchedTrack) setSelectedTrackOverride(matchedTrack.id);
      }
    }
    const el = document.getElementById('packages-grid');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [requestedPkgCode, loadingCatalog, livePackages]);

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
  const displayedInvoices: LiveInvoiceRecord[] = useMemo(
    () => (hasToken ? (liveInvoices ?? []) : invoices),
    [hasToken, liveInvoices, invoices],
  );
  const displayedLedger = useMemo(
    () => (hasToken ? (liveLedger ? liveLedger.entries : []) : ledger),
    [hasToken, liveLedger, ledger],
  );
  const balance = hasToken ? (liveLedger ? liveLedger.balance : 0) : computeLedgerBalance(ledger);

  const activeTrack = useMemo(() => {
    if (selectedTrackOverride) return getTrackById(selectedTrackOverride);
    if (requestedTrackParam) return getTrackById(requestedTrackParam);
    if (requestedPkgCode) {
      const matched = livePackages.find(
        (p) => p.id === requestedPkgCode || p.code === requestedPkgCode,
      );
      const fromPkg = getTrackByGoalType(matched?.goalType);
      if (fromPkg) return fromPkg;
    }
    const fromGoal = getTrackByGoalType(studentProfile?.goal?.goalType);
    return fromGoal ?? COURSE_TRACKS[0];
  }, [
    selectedTrackOverride,
    requestedTrackParam,
    requestedPkgCode,
    livePackages,
    studentProfile?.goal?.goalType,
  ]);

  const activeEnrollments = useMemo(
    () => liveEnrollments.filter((e) => e.status === 'active' || e.status === 'paused'),
    [liveEnrollments],
  );

  const upcomingScheduledCount = useMemo(
    () =>
      liveSessions.filter((s) => s.status === 'scheduled' || s.status === 'in_progress').length,
    [liveSessions],
  );

  const trackPackages = useMemo(
    () => livePackages.filter((pkg) => pkg.goalType === activeTrack.goalType),
    [livePackages, activeTrack.goalType],
  );

  const hasEnrolledInActiveTrack = useMemo(
    () =>
      activeEnrollments.some((enr) =>
        trackPackages.some((pkg) => pkg.courseId === enr.courseId),
      ),
    [activeEnrollments, trackPackages],
  );

  const activeLevel = useMemo(() => {
    const candidateId = selectedLevelOverride || requestedLevelParam;
    if (candidateId) {
      const found = activeTrack.levels.find((lv) => lv.id === candidateId);
      if (found) return found;
    }
    const unlockedIdx = resolveUnlockedLevelIndex(
      activeTrack,
      studentProfile?.currentCefr,
      hasEnrolledInActiveTrack,
    );
    return activeTrack.levels[unlockedIdx >= 0 ? unlockedIdx : 0] ?? activeTrack.levels[0];
  }, [
    activeTrack,
    selectedLevelOverride,
    requestedLevelParam,
    studentProfile?.currentCefr,
    hasEnrolledInActiveTrack,
  ]);

  const courseGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        courseId: string;
        courseTitle: string;
        durationMinutes: number;
        packages: BillingPackageItem[];
      }
    >();
    for (const pkg of trackPackages) {
      const existing = map.get(pkg.courseId);
      if (existing) {
        existing.packages.push(pkg);
      } else {
        map.set(pkg.courseId, {
          courseId: pkg.courseId,
          courseTitle: pkg.courseTitle,
          durationMinutes: pkg.durationMinutes,
          packages: [pkg],
        });
      }
    }
    return Array.from(map.values());
  }, [trackPackages]);

  const pendingInvoices = useMemo(
    () =>
      displayedInvoices.filter(
        (inv) =>
          inv.status !== 'paid' &&
          inv.invoiceRawStatus !== 'void' &&
          inv.invoiceRawStatus !== 'refunded',
      ),
    [displayedInvoices],
  );

  const visibleLedgerRows = useMemo(
    () => (showAllHistory ? displayedLedger : displayedLedger.slice(0, 8)),
    [displayedLedger, showAllHistory],
  );

  const resetModalState = () => {
    setModalStep('closed');
    setCheckoutTarget(null);
    setQrInvoice(null);
    setProofPreviewUrl('');
  };

  const openCheckoutForPackage = (pkg: BillingPackageItem, pkgIndex: number) => {
    if (!getAccessToken()) {
      pushToast({ tone: 'danger', title: 'Vui lòng đăng nhập lại để đăng ký gói học.' });
      return;
    }
    const user = getStoredAuthUser();
    if (!payerName && user?.fullName) setPayerName(user.fullName);
    if (!receiptEmail && user?.email) setReceiptEmail(user.email);
    setTransactionRef('');
    setProofFileUrl('');
    setProofFileName('');
    setProofPreviewUrl('');
    setProofNotes('');
    setCheckoutTarget({ pkg, pkgIndex });
    setModalStep('checkout');
  };

  const openProofModalForInvoice = (inv: LiveInvoiceRecord) => {
    const user = getStoredAuthUser();
    const proof = inv.paymentProof;
    setPayerName(proof?.payerName ?? user?.fullName ?? '');
    setPayerPhone(proof?.payerPhone ?? '');
    setReceiptEmail(proof?.receiptEmail ?? user?.email ?? '');
    setTransactionRef(proof?.transactionRef ?? '');
    setProofFileUrl(proof?.proofFileUrl ?? '');
    setProofFileName(proof?.proofFileName ?? '');
    setProofPreviewUrl('');
    setNeedOfficialReceipt(Boolean(proof?.needOfficialReceipt));
    setReceiptEntityName(proof?.receiptEntityName ?? '');
    setTaxOrIdNumber(proof?.taxOrIdNumber ?? '');
    setProofNotes('');
    setCheckoutTarget(null);
    setQrInvoice(inv);
    setModalStep('qr_proof');
  };

  const handleProceedToPaymentQr = async () => {
    if (!checkoutTarget) return;
    const { pkg, pkgIndex } = checkoutTarget;

    if (!getAccessToken()) {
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
    if (payerName.trim().length < 2) {
      pushToast({ tone: 'danger', title: 'Vui lòng nhập họ tên người thanh toán.' });
      return;
    }
    if (payerPhone.trim().length < 8) {
      pushToast({ tone: 'danger', title: 'Vui lòng nhập số điện thoại liên hệ hợp lệ.' });
      return;
    }
    if (!receiptEmail.trim().includes('@')) {
      pushToast({ tone: 'danger', title: 'Vui lòng nhập email nhận biên lai hợp lệ.' });
      return;
    }

    setCreatingEnrollment(true);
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
      enrollment: { id: string };
      invoice: { id: string; invoiceCode: string; totalVnd: number };
      payment: {
        id: string;
        paymentMeta?: {
          bankName?: string;
          accountNumber?: string;
          accountHolder?: string;
          transferNote?: string;
          vietQrImageUrl?: string;
          checkoutUrl?: string;
        };
      };
    }>('/api/v1/enrollments', {
      method: 'POST',
      body: JSON.stringify({
        packageId: targetPkgId,
        teacherId: selectedTeacherId,
        couponCode: couponCode.trim() ? couponCode.trim().toUpperCase() : undefined,
        paymentMethod,
        notes: `Lộ trình: ${activeTrack.tabLabel} - ${activeLevel.name} (${activeLevel.rangeLabel})`,
        autoSchedule: true,
        sessionsPerWeek: 2,
        preferredPeriod: 'any',
      }),
    });
    setCreatingEnrollment(false);

    if (!res.ok) {
      pushToast({
        tone: 'danger',
        title: 'Không thể tạo đăng ký',
        description: res.message,
      });
      await loadBillingData();
      return;
    }

    setCouponCode('');
    const invRes = await apiJson<ApiInvoiceDto[]>('/api/v1/invoices');
    let nextInvoice: LiveInvoiceRecord | null = null;
    if (invRes.ok) {
      const mapped = invRes.data.map((inv) => mapApiInvoiceToRecord(inv));
      setLiveInvoices(mapped);
      nextInvoice = mapped.find((inv) => inv.code === res.data.invoice.invoiceCode) ?? null;
    }
    if (!nextInvoice) {
      const meta = res.data.payment?.paymentMeta;
      nextInvoice = {
        id: res.data.invoice.id,
        code: res.data.invoice.invoiceCode,
        studentName: payerName.trim(),
        packageName: pkg.name,
        sessionsCount: pkg.sessionsCount,
        amountVnd: res.data.invoice.totalVnd,
        status: 'awaiting_transfer',
        invoiceRawStatus: 'unpaid',
        enrollmentId: res.data.enrollment.id,
        teacherName: selectedTeacher?.fullName,
        createdAtLabel: 'Chờ đối soát',
        bankInfo: {
          bankName: meta?.bankName || 'Chưa cấu hình ngân hàng',
          accountNumber: meta?.accountNumber || '',
          accountHolder: meta?.accountHolder || '',
          transferNote: meta?.transferNote ?? res.data.invoice.invoiceCode,
        },
        paymentId: res.data.payment?.id,
        isLiveApi: true,
        vietQrImageUrl: meta?.vietQrImageUrl,
        checkoutUrl: meta?.checkoutUrl,
      };
    }

    pushToast({
      tone: 'success',
      title: `Đã tạo đơn ${res.data.invoice.invoiceCode}`,
      description: 'Vui lòng quét mã QR thanh toán và tải lên ảnh bill để Admin kích hoạt khóa học.',
    });
    void loadBillingData();
    setQrInvoice(nextInvoice);
    setModalStep('qr_proof');
  };

  const handleProofFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_PROOF_BYTES) {
      pushToast({
        tone: 'danger',
        title: 'Tệp vượt quá dung lượng 5 MB',
        description: 'Vui lòng chọn ảnh chụp bill hoặc tệp PDF nhỏ hơn 5 MB.',
      });
      return;
    }

    setUploadingProof(true);
    try {
      const dataBase64 = await fileToBase64Payload(file);
      const uploadRes = await apiJson<{ url: string; originalName: string }>('/api/v1/storage/upload', {
        method: 'POST',
        body: JSON.stringify({
          folder: 'payment-proofs',
          fileName: file.name,
          mimeType: file.type || 'image/png',
          dataBase64,
        }),
      });
      if (uploadRes.ok) {
        setProofFileUrl(uploadRes.data.url);
        setProofFileName(uploadRes.data.originalName || file.name);
        if (file.type.startsWith('image/')) {
          setProofPreviewUrl(URL.createObjectURL(file));
        } else {
          setProofPreviewUrl('');
        }
        pushToast({
          tone: 'success',
          title: 'Đã tải lên ảnh bill thanh toán',
          description: uploadRes.data.originalName || file.name,
        });
      } else {
        pushToast({
          tone: 'danger',
          title: 'Không thể tải tệp bill',
          description: uploadRes.message,
        });
      }
    } catch {
      pushToast({
        tone: 'danger',
        title: 'Không thể đọc tệp đã chọn',
      });
    } finally {
      setUploadingProof(false);
    }
  };

  const handleSubmitPaymentProof = async () => {
    if (!qrInvoice) return;
    if (payerName.trim().length < 2) {
      pushToast({ tone: 'danger', title: 'Vui lòng nhập họ tên người chuyển khoản.' });
      return;
    }
    if (payerPhone.trim().length < 8) {
      pushToast({ tone: 'danger', title: 'Vui lòng nhập số điện thoại liên hệ hợp lệ.' });
      return;
    }
    if (!receiptEmail.trim().includes('@')) {
      pushToast({ tone: 'danger', title: 'Vui lòng nhập email nhận biên lai hợp lệ.' });
      return;
    }

    if (!qrInvoice.isLiveApi) {
      markTransferSent(qrInvoice.id);
      pushToast({
        tone: 'success',
        title: 'Đã gửi xác nhận chuyển khoản',
        description: 'Hồ sơ thanh toán đang chờ Admin đối soát.',
      });
      setActiveTab('invoices');
      resetModalState();
      return;
    }

    setSubmittingProof(true);
    const res = await apiJson<{ invoiceCode: string }>(`/api/v1/invoices/${qrInvoice.id}/proof`, {
      method: 'POST',
      body: JSON.stringify({
        payerName: payerName.trim(),
        payerPhone: payerPhone.trim(),
        receiptEmail: receiptEmail.trim(),
        transactionRef: transactionRef.trim() || undefined,
        proofFileUrl: proofFileUrl || undefined,
        proofFileName: proofFileName || undefined,
        needOfficialReceipt,
        receiptEntityName: needOfficialReceipt ? receiptEntityName.trim() || payerName.trim() : undefined,
        taxOrIdNumber: needOfficialReceipt ? taxOrIdNumber.trim() || undefined : undefined,
        notes: proofNotes.trim() || undefined,
      }),
    });
    setSubmittingProof(false);

    if (res.ok) {
      pushToast({
        tone: 'success',
        title: `Đã gửi bill & hồ sơ đơn ${qrInvoice.code}`,
        description: 'Admin sẽ đối soát chứng từ và kích hoạt khóa học cho bạn trong ít phút.',
      });
      await loadBillingData();
      setActiveTab('invoices');
      resetModalState();
    } else {
      pushToast({
        tone: 'danger',
        title: 'Chưa lưu được hồ sơ thanh toán',
        description: res.message,
      });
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
      if (qrInvoice?.enrollmentId === enrollmentId) {
        resetModalState();
      }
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

  const topPending = pendingInvoices[0];

  return (
    <div className="workspace-stack dashboard-editorial billing-page">
      <WorkspaceHeading
        title="Gói học & Học phí"
        description="Đăng ký gói 1-1, tự xếp lịch sẵn và theo dõi hóa đơn."
        action={
          hasToken ? (
            !studentProfile?.currentCefr ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setPlacementDiagnosticOpen(true)}
              >
                Làm kiểm tra đầu vào →
              </Button>
            ) : (
              <div className="billing-header-meta">
                <span className="billing-header-level">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>
                    CEFR {studentProfile.currentCefr} ·{' '}
                    {(studentProfile.goal?.goalType ?? '1-1').toUpperCase()}
                  </span>
                </span>
                <Link to="/student/path" className="billing-header-link">
                  Mở khóa học <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            )
          ) : undefined
        }
      />

      <DashboardDesk
        aside={
          <>
            <div className="billing-rail-balance">
              <span className="billing-rail-eyebrow">
                {balance === 0 && upcomingScheduledCount > 0 ? 'Buổi học đã xếp' : 'Số buổi còn lại'}
              </span>
              <strong className="billing-rail-number">
                {balance === 0 && upcomingScheduledCount > 0
                  ? `${upcomingScheduledCount} buổi`
                  : `${balance} buổi`}
              </strong>
              <p className="billing-rail-hint">
                Tự xếp lịch sẵn sau khi kích hoạt · Đổi giờ linh hoạt.
              </p>
              <div className="billing-rail-links">
                <Link to="/student/booking" className="billing-rail-link">
                  Xem &amp; đổi lịch →
                </Link>
                <Link to="/student/path" className="billing-rail-link">
                  Xem khóa học →
                </Link>
              </div>
            </div>

            <DeskSection title="Gói đang học">
              {hasToken && activeEnrollments.length > 0 ? (
                <div className="billing-rail-enrollments">
                  {activeEnrollments.map((enr) => {
                    const enrScheduled = liveSessions.filter(
                      (s) =>
                        (s.status === 'scheduled' || s.status === 'in_progress') &&
                        (s.enrollmentId === enr.id ||
                          (activeEnrollments.length === 1 && !s.enrollmentId && !s.isTrial)),
                    ).length;
                    return (
                      <div key={enr.id} className="billing-rail-enrollment">
                        <div className="billing-rail-enrollment-head">
                          <strong>{enr.courseTitle ?? 'Khóa học 1-1'}</strong>
                          <span className="billing-rail-enrollment-ratio">
                            {enr.remainingSessions === 0 && enrScheduled > 0
                              ? `Đã xếp ${enrScheduled} buổi`
                              : `${enr.remainingSessions}/${enr.purchasedSessions} buổi`}
                          </span>
                        </div>
                        <span className="billing-rail-enrollment-sub">
                          {enr.packageName ?? 'Gói 1-1'} · GV: {enr.teacherName ?? 'Đã phân công'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="desk-context-note">
                  Chưa có gói đang kích hoạt. Chọn một gói ở cột bên trái để mở khóa lộ trình 1-1.
                </p>
              )}
            </DeskSection>
          </>
        }
      >
        {topPending && (
          <div className="billing-pending-bar">
            <div className="billing-pending-info">
              <QrCode className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
              <span>
                Đơn <strong className="font-mono">{topPending.code}</strong> ({formatVND(topPending.amountVnd)}){' '}
                {topPending.status === 'pending_verification'
                  ? 'đã gửi bill · đang chờ Admin đối soát'
                  : 'đang chờ chuyển khoản & gửi bill'}
                {pendingInvoices.length > 1 ? ` (+${pendingInvoices.length - 1} đơn khác)` : ''}.
              </span>
            </div>
            <div className="billing-pending-actions">
              <Button
                variant="primary"
                size="sm"
                onClick={() => openProofModalForInvoice(topPending)}
              >
                {topPending.status === 'pending_verification' ? 'Xem QR / Cập nhật bill' : 'Thanh toán & Gửi bill'}
              </Button>
              {topPending.isLiveApi && topPending.enrollmentId && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={cancellingEnrollmentId === topPending.enrollmentId}
                  onClick={() => void handleCancelPendingHold(topPending.enrollmentId!)}
                >
                  Huỷ giữ chỗ
                </Button>
              )}
            </div>
          </div>
        )}

        <div className="billing-tabs" role="tablist" aria-label="Quản lý gói học và học phí">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'packages'}
            className={`billing-tab ${activeTab === 'packages' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('packages')}
          >
            <span>Đăng ký gói học</span>
            {livePackages.length > 0 && (
              <span className="billing-tab-count">{livePackages.length}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'invoices'}
            className={`billing-tab ${activeTab === 'invoices' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('invoices')}
          >
            <span>Lịch sử mua hàng</span>
            {displayedInvoices.length > 0 && (
              <span className="billing-tab-count">{displayedInvoices.length}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            className={`billing-tab ${activeTab === 'history' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('history')}
          >
            <span>Lịch sử buổi học</span>
            <span className="billing-tab-count">{displayedLedger.length}</span>
          </button>
        </div>

        {activeTab === 'packages' && (
          <div>
            <div className="billing-filter-bar">
              <div
                className="billing-course-filter"
                role="group"
                aria-label="Chọn chương trình đào tạo"
              >
                {COURSE_TRACKS.map((track) => (
                  <button
                    key={track.id}
                    type="button"
                    className={`billing-filter-btn ${activeTrack.id === track.id ? 'is-active' : ''}`}
                    onClick={() => {
                      setSelectedTrackOverride(track.id);
                      setSelectedLevelOverride('');
                    }}
                  >
                    {track.tabLabel}
                  </button>
                ))}
              </div>

              <label className="billing-level-select-wrap">
                <span>Bậc:</span>
                <select
                  className="billing-level-select"
                  value={activeLevel.id}
                  onChange={(e) => setSelectedLevelOverride(e.target.value)}
                  aria-label="Chọn bậc lộ trình"
                >
                  {activeTrack.levels.map((lv) => (
                    <option key={lv.id} value={lv.id}>
                      {lv.name} ({lv.rangeLabel}) · {lv.sessionsCount} buổi
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div id="packages-grid" className="billing-course-groups">
              {loadingCatalog && livePackages.length === 0 ? (
                <div className="py-4">
                  <LoadingSkeleton rows={4} />
                </div>
              ) : courseGroups.length === 0 ? (
                <p className="py-6 text-sm text-ink-muted">
                  Hiện chưa có gói học nào cho chương trình {activeTrack.tabLabel}.
                </p>
              ) : (
                courseGroups.map((group) => {
                  const hasSelectedInGroup = Boolean(
                    requestedPkgCode &&
                      group.packages.some(
                        (p) => p.id === requestedPkgCode || p.code === requestedPkgCode,
                      ),
                  );

                  return (
                    <section key={group.courseId} className="billing-course-group">
                      <header className="billing-course-group-head">
                        <h3>
                          {group.courseTitle} — {activeLevel.name}
                        </h3>
                        <span>{group.durationMinutes} phút/buổi</span>
                      </header>

                      <div
                        className="billing-tier-grid"
                        data-count={Math.min(3, group.packages.length)}
                      >
                        {group.packages.map((pkg, pkgIndex) => {
                          const isSelectedPkg = Boolean(
                            requestedPkgCode &&
                              (pkg.id === requestedPkgCode || pkg.code === requestedPkgCode),
                          );
                          const isFeatured =
                            !hasSelectedInGroup &&
                            ((group.packages.length === 2 && pkgIndex === 1) ||
                              (group.packages.length >= 3 && pkgIndex === 1));
                          const discountPct =
                            pkg.originalPriceVnd && pkg.originalPriceVnd > pkg.priceVnd
                              ? Math.round(
                                  ((pkg.originalPriceVnd - pkg.priceVnd) / pkg.originalPriceVnd) *
                                    100,
                                )
                              : 0;
                          const unitPriceVnd = Math.round(
                            pkg.priceVnd / Math.max(1, pkg.sessionsCount),
                          );
                          const hasDiscount = Boolean(
                            pkg.originalPriceVnd &&
                              pkg.originalPriceVnd > pkg.priceVnd &&
                              discountPct > 0,
                          );

                          return (
                            <article
                              key={pkg.id}
                              className={`billing-tier-card ${
                                isSelectedPkg ? 'is-selected' : isFeatured ? 'is-featured' : ''
                              }`}
                            >
                              {isSelectedPkg ? (
                                <span className="billing-tier-pill">Gói bạn đã chọn</span>
                              ) : isFeatured ? (
                                <span className="billing-tier-pill">Phổ biến nhất</span>
                              ) : null}

                              <h4 className="billing-tier-name">{pkg.name}</h4>

                              <div className="billing-tier-pricing">
                                {hasDiscount && pkg.originalPriceVnd && (
                                  <s className="billing-tier-old-price">
                                    {formatVND(pkg.originalPriceVnd)}
                                  </s>
                                )}
                                <strong className="billing-tier-price">
                                  {formatVND(pkg.priceVnd)}
                                </strong>
                                {hasDiscount && (
                                  <span className="billing-tier-savings">
                                    Tiết kiệm {discountPct}%
                                  </span>
                                )}
                              </div>

                              <ul className="billing-tier-features">
                                <li>
                                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                                  <span>
                                    {pkg.sessionsCount} buổi 1-1 ({pkg.durationMinutes}p ·{' '}
                                    {formatVND(unitPriceVnd)}/buổi)
                                  </span>
                                </li>
                                <li>
                                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                  <span>Tự xếp lịch sẵn · Đổi giờ linh hoạt</span>
                                </li>
                                <li>
                                  <Clock className="h-4 w-4" aria-hidden="true" />
                                  <span>Hạn dùng {pkg.validityDays} ngày</span>
                                </li>
                              </ul>

                              <div className="billing-tier-cta">
                                <Button
                                  variant={isSelectedPkg || isFeatured ? 'primary' : 'secondary'}
                                  size="sm"
                                  disabled={loadingCatalog}
                                  onClick={() => openCheckoutForPackage(pkg, pkgIndex)}
                                >
                                  Đăng ký gói này
                                </Button>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activeTab === 'invoices' && (
          <div className="billing-table-wrap">
            {displayedInvoices.length === 0 ? (
              <div className="billing-empty-orders">
                <div className="billing-empty-orders-icon">
                  <Receipt className="h-6 w-6" aria-hidden="true" />
                </div>
                <strong>Chưa có lịch sử mua hàng</strong>
                <p>
                  Các hóa đơn đăng ký, mã QR thanh toán và chứng từ biên lai của bạn sẽ hiển thị
                  tại đây.
                </p>
                <Button variant="primary" size="sm" onClick={() => setActiveTab('packages')}>
                  Xem các gói học 1-1
                </Button>
              </div>
            ) : (
              <table className="billing-table">
                <thead>
                  <tr>
                    <th>Mã đơn</th>
                    <th>Gói học</th>
                    <th>Số tiền</th>
                    <th>Trạng thái</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedInvoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="font-mono font-semibold text-ink">{inv.code}</td>
                      <td>
                        <p className="font-medium text-ink">{inv.packageName}</p>
                        <p className="text-ink-muted font-mono">
                          {inv.sessionsCount > 0 ? `+${inv.sessionsCount} buổi` : ''}
                          {inv.teacherName ? ` · GV: ${inv.teacherName}` : ''}
                        </p>
                        {inv.paymentProof?.proofSubmittedAt && (
                          <p className="text-[11px] text-ink-secondary mt-0.5">
                            Đã gửi bill: {inv.paymentProof.payerName} · {inv.paymentProof.payerPhone}
                            {inv.paymentProof.proofFileName
                              ? ` (${inv.paymentProof.proofFileName})`
                              : ''}
                          </p>
                        )}
                      </td>
                      <td className="font-mono font-bold text-ink tabular-nums">
                        {formatVND(inv.amountVnd)}
                      </td>
                      <td>
                        {inv.invoiceRawStatus === 'refunded' ? (
                          <Badge tone="neutral">Đã hoàn tiền</Badge>
                        ) : inv.invoiceRawStatus === 'void' ? (
                          <Badge tone="neutral">Đã huỷ</Badge>
                        ) : inv.status === 'paid' ? (
                          <Badge tone="completed">Đã kích hoạt</Badge>
                        ) : inv.status === 'pending_verification' ? (
                          <Badge tone="confirmed">Đã gửi bill · Chờ duyệt</Badge>
                        ) : (
                          <Badge tone="proposed">Chờ thanh toán</Badge>
                        )}
                      </td>
                      <td>
                        {inv.invoiceRawStatus === 'void' || inv.invoiceRawStatus === 'refunded' ? (
                          <span className="font-mono text-ink-muted">{inv.createdAtLabel}</span>
                        ) : inv.status !== 'paid' ? (
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            <Button
                              variant="accent"
                              size="sm"
                              onClick={() => openProofModalForInvoice(inv)}
                            >
                              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {inv.status === 'pending_verification'
                                  ? 'Cập nhật bill'
                                  : 'Thanh toán & Gửi bill'}
                              </span>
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
            )}
          </div>
        )}

        {activeTab === 'history' && (
          <div className="billing-table-wrap">
            <table className="billing-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Loại</th>
                  <th>Diễn giải</th>
                  <th>Biến động</th>
                </tr>
              </thead>
              <tbody>
                {visibleLedgerRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-ink-muted">
                      Chưa có lịch sử cộng hoặc trừ buổi học nào.
                    </td>
                  </tr>
                ) : (
                  visibleLedgerRows.map((row) => (
                    <tr key={row.id}>
                      <td className="font-mono text-ink-muted whitespace-nowrap">
                        {row.occurredAt}
                      </td>
                      <td>
                        <Badge
                          tone={
                            row.type === 'credit' || row.type === 'refund' ? 'completed' : 'neutral'
                          }
                        >
                          {LEDGER_TYPE_LABELS[row.type] ?? row.type}
                        </Badge>
                      </td>
                      <td className="text-ink">
                        <p>{row.reason}</p>
                        {row.actor && (
                          <p className="text-[11px] text-ink-muted">
                            {row.actor === 'SessionLedger API' ? 'Hệ thống WebEnglish' : row.actor}
                          </p>
                        )}
                      </td>
                      <td
                        className={`font-mono font-bold tabular-nums ${
                          row.delta > 0 ? 'text-[var(--status-completed-text)]' : 'text-ink'
                        }`}
                      >
                        {row.delta > 0 ? `+${row.delta}` : row.delta} buổi
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            {displayedLedger.length > 8 && (
              <div className="billing-history-more">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowAllHistory((prev) => !prev)}
                >
                  {showAllHistory
                    ? 'Thu gọn danh sách'
                    : `Xem tất cả (${displayedLedger.length} giao dịch)`}
                </Button>
              </div>
            )}
          </div>
        )}
      </DashboardDesk>

      {/* 2-Step Checkout & Payment Proof Modal */}
      <Modal
        open={modalStep !== 'closed'}
        onClose={resetModalState}
        maxWidthClass="max-w-3xl"
        title={
          modalStep === 'checkout'
            ? `Đăng ký · ${checkoutTarget?.pkg.name ?? ''}`
            : `Thanh toán QR & Gửi bill · ${qrInvoice?.code ?? ''}`
        }
        subtitle={
          modalStep === 'checkout'
            ? 'Bước 1/2: Chọn giảng viên 1-1 và điền thông tin người thanh toán để lấy mã QR.'
            : `Bước 2/2: Quét mã QR chuyển khoản ${qrInvoice?.packageName ?? ''} và tải lên ảnh bill.`
        }
      >
        {modalStep === 'checkout' && checkoutTarget && (
          <div className="billing-modal-form">
            <div className="billing-modal-summary">
              <div>
                <p className="billing-modal-summary-title">
                  {activeTrack.tabLabel} · Bậc {activeLevel.name} ({activeLevel.rangeLabel})
                </p>
                <p className="billing-modal-summary-sub">
                  {checkoutTarget.pkg.name} · {checkoutTarget.pkg.sessionsCount} buổi ×{' '}
                  {checkoutTarget.pkg.durationMinutes} phút · HSD {checkoutTarget.pkg.validityDays}{' '}
                  ngày
                </p>
              </div>
              <strong className="billing-modal-summary-price">
                {formatVND(checkoutTarget.pkg.priceVnd)}
              </strong>
            </div>

            <div className="billing-modal-grid">
              <div className="billing-field is-full">
                <label htmlFor="modal-teacher-select">Giảng viên đồng hành 1-1</label>
                <select
                  id="modal-teacher-select"
                  className="billing-select"
                  value={selectedTeacherId}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                  disabled={orderedTeachers.length === 0}
                >
                  {orderedTeachers.length === 0 ? (
                    <option value="">Đang tải danh sách giảng viên...</option>
                  ) : (
                    orderedTeachers.map((teacher) => {
                      const status = teacher.occupancyStatus ?? 'available';
                      const isOccupied =
                        teacher.isAvailableForPairing === false || status === 'occupied';
                      const match = matchByTeacherId.get(teacher.userId);
                      const statusText =
                        status === 'paired_with_you'
                          ? 'Đang đồng hành'
                          : isOccupied
                            ? 'Tạm đủ học viên'
                            : 'Còn trống';
                      const matchText = match ? ` · ${match.score}% hợp` : '';
                      return (
                        <option key={teacher.userId} value={teacher.userId} disabled={isOccupied}>
                          {teacher.fullName} ({statusText}
                          {matchText}) · {formatFriendlyTimezone(teacher.timezone)}
                        </option>
                      );
                    })
                  )}
                </select>
              </div>

              <div className="billing-field">
                <label htmlFor="modal-payment-method">Phương thức thanh toán</label>
                <select
                  id="modal-payment-method"
                  className="billing-select"
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as 'manual_bank_transfer' | 'vnpay_sandbox')
                  }
                >
                  <option value="manual_bank_transfer">Chuyển khoản QR ngân hàng</option>
                  <option value="vnpay_sandbox">VNPay Sandbox</option>
                </select>
              </div>

              <div className="billing-field">
                <label htmlFor="modal-coupon-input">Mã giảm giá (nếu có)</label>
                <input
                  id="modal-coupon-input"
                  type="text"
                  className="billing-input font-mono"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                  placeholder="vd: WEBENGLISH10"
                />
              </div>
            </div>

            {orderedTeachers.length > 0 && !anyTeacherAvailable && (
              <div className="billing-alert-note">
                Hiện tại tất cả giảng viên đều đã kín lịch kèm 1-1. Vui lòng quay lại khi có giảng
                viên trống hoặc liên hệ quản trị viên.
              </div>
            )}

            <div className="billing-modal-section">
              <span className="billing-modal-section-title">
                <FileText className="h-4 w-4" aria-hidden="true" />
                <span>Hồ sơ người thanh toán &amp; giấy tờ biên lai</span>
              </span>

              <div className="billing-modal-grid">
                <div className="billing-field">
                  <label htmlFor="modal-payer-name">Họ tên người thanh toán / Phụ huynh</label>
                  <input
                    id="modal-payer-name"
                    type="text"
                    className="billing-input"
                    value={payerName}
                    onChange={(e) => setPayerName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                  />
                </div>

                <div className="billing-field">
                  <label htmlFor="modal-payer-phone">Số điện thoại liên hệ</label>
                  <input
                    id="modal-payer-phone"
                    type="tel"
                    className="billing-input font-mono"
                    value={payerPhone}
                    onChange={(e) => setPayerPhone(e.target.value)}
                    placeholder="0901 234 567"
                  />
                </div>

                <div className="billing-field is-full">
                  <label htmlFor="modal-receipt-email">
                    Email nhận biên lai &amp; chứng từ học phí
                  </label>
                  <input
                    id="modal-receipt-email"
                    type="email"
                    className="billing-input"
                    value={receiptEmail}
                    onChange={(e) => setReceiptEmail(e.target.value)}
                    placeholder="email@example.com"
                  />
                </div>
              </div>

              <label className="billing-checkbox-row">
                <input
                  type="checkbox"
                  checked={needOfficialReceipt}
                  onChange={(e) => setNeedOfficialReceipt(e.target.checked)}
                />
                <span>Yêu cầu xuất phiếu thu / hóa đơn học phí điện tử (kèm CCCD/MST)</span>
              </label>

              {needOfficialReceipt && (
                <div className="billing-modal-grid">
                  <div className="billing-field">
                    <label htmlFor="modal-receipt-entity">Tên đơn vị / Phụ huynh xuất biên lai</label>
                    <input
                      id="modal-receipt-entity"
                      type="text"
                      className="billing-input"
                      value={receiptEntityName}
                      onChange={(e) => setReceiptEntityName(e.target.value)}
                      placeholder="Tên cá nhân hoặc công ty"
                    />
                  </div>
                  <div className="billing-field">
                    <label htmlFor="modal-tax-id">Số CCCD hoặc Mã số thuế</label>
                    <input
                      id="modal-tax-id"
                      type="text"
                      className="billing-input font-mono"
                      value={taxOrIdNumber}
                      onChange={(e) => setTaxOrIdNumber(e.target.value)}
                      placeholder="0790... hoặc MST"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="billing-modal-footer">
              <Button variant="secondary" size="sm" onClick={resetModalState}>
                Đóng
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={
                  creatingEnrollment ||
                  !selectedTeacherId ||
                  selectedTeacher?.isAvailableForPairing === false
                }
                onClick={() => void handleProceedToPaymentQr()}
              >
                {creatingEnrollment
                  ? 'Đang tạo mã QR...'
                  : 'Tiếp tục · Lấy mã QR thanh toán →'}
              </Button>
            </div>
          </div>
        )}

        {modalStep === 'qr_proof' && qrInvoice && (
          <div className="billing-modal-form">
            <div className="billing-qr-split">
              <div className="billing-qr-pane">
                <VietQrGraphic invoice={qrInvoice} />

                <div className="billing-qr-bank-rows">
                  <div className="billing-qr-bank-row">
                    <span className="text-ink-muted">Ngân hàng</span>
                    <strong className="text-ink text-right">{qrInvoice.bankInfo.bankName}</strong>
                  </div>
                  <div className="billing-qr-bank-row">
                    <span className="text-ink-muted">Số tài khoản</span>
                    <span className="inline-flex items-center gap-1.5">
                      <strong className="font-mono text-ink">
                        {qrInvoice.bankInfo.accountNumber || '—'}
                      </strong>
                      {qrInvoice.bankInfo.accountNumber && (
                        <button
                          type="button"
                          onClick={() => handleCopy(qrInvoice.bankInfo.accountNumber)}
                          aria-label="Sao chép số tài khoản"
                          className="p-1 text-accent hover:bg-subtle rounded cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </span>
                  </div>
                  <div className="billing-qr-bank-row">
                    <span className="text-ink-muted">Số tiền chính xác</span>
                    <strong className="font-mono text-sm text-accent tabular-nums">
                      {formatVND(qrInvoice.amountVnd)}
                    </strong>
                  </div>
                  <div className="billing-qr-bank-row">
                    <span className="text-ink-muted">Nội dung CK</span>
                    <span className="inline-flex items-center gap-1.5">
                      <strong className="font-mono text-ink">
                        {qrInvoice.bankInfo.transferNote}
                      </strong>
                      <button
                        type="button"
                        onClick={() => handleCopy(qrInvoice.bankInfo.transferNote)}
                        aria-label="Sao chép nội dung chuyển khoản"
                        className="p-1 text-accent hover:bg-subtle rounded cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                </div>

                {qrInvoice.checkoutUrl && (
                  <a href={qrInvoice.checkoutUrl} target="_blank" rel="noreferrer">
                    <Button variant="secondary" size="sm" className="w-full">
                      Mở cổng thanh toán VNPay Sandbox
                    </Button>
                  </a>
                )}
              </div>

              <div className="billing-modal-form">
                <div className="billing-upload-box">
                  <label htmlFor="proof-file-input">
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {uploadingProof
                        ? 'Đang tải ảnh bill...'
                        : 'Tải lên ảnh chụp bill / biên lai chuyển khoản'}
                    </span>
                  </label>
                  <input
                    id="proof-file-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    disabled={uploadingProof}
                    onChange={(e) => void handleProofFileChange(e)}
                    className="text-xs text-ink-secondary"
                  />
                  {(proofFileName || proofPreviewUrl) && (
                    <div className="billing-upload-preview">
                      {proofPreviewUrl && (
                        <img src={proofPreviewUrl} alt="Ảnh bill chuyển khoản đã tải lên" />
                      )}
                      <span className="text-xs font-mono text-ink truncate">
                        Đã đính kèm: {proofFileName || 'bill-thanh-toan'}
                      </span>
                    </div>
                  )}
                </div>

                <div className="billing-modal-grid">
                  <div className="billing-field">
                    <label htmlFor="proof-tx-ref">Mã giao dịch (nếu có)</label>
                    <input
                      id="proof-tx-ref"
                      type="text"
                      className="billing-input font-mono"
                      value={transactionRef}
                      onChange={(e) => setTransactionRef(e.target.value)}
                      placeholder="vd: FT241209..."
                    />
                  </div>
                  <div className="billing-field">
                    <label htmlFor="proof-payer-phone">Số điện thoại liên hệ</label>
                    <input
                      id="proof-payer-phone"
                      type="tel"
                      className="billing-input font-mono"
                      value={payerPhone}
                      onChange={(e) => setPayerPhone(e.target.value)}
                      placeholder="0901 234 567"
                    />
                  </div>
                  <div className="billing-field">
                    <label htmlFor="proof-payer-name">Họ tên người chuyển</label>
                    <input
                      id="proof-payer-name"
                      type="text"
                      className="billing-input"
                      value={payerName}
                      onChange={(e) => setPayerName(e.target.value)}
                    />
                  </div>
                  <div className="billing-field">
                    <label htmlFor="proof-receipt-email">Email nhận biên lai</label>
                    <input
                      id="proof-receipt-email"
                      type="email"
                      className="billing-input"
                      value={receiptEmail}
                      onChange={(e) => setReceiptEmail(e.target.value)}
                    />
                  </div>
                  <div className="billing-field is-full">
                    <label htmlFor="proof-notes">Ghi chú cho Admin đối soát</label>
                    <textarea
                      id="proof-notes"
                      rows={2}
                      className="billing-textarea"
                      value={proofNotes}
                      onChange={(e) => setProofNotes(e.target.value)}
                      placeholder="Thời điểm chuyển khoản hoặc yêu cầu khác..."
                    />
                  </div>
                </div>

                <label className="billing-checkbox-row">
                  <input
                    type="checkbox"
                    checked={needOfficialReceipt}
                    onChange={(e) => setNeedOfficialReceipt(e.target.checked)}
                  />
                  <span>Xuất phiếu thu / hóa đơn học phí điện tử</span>
                </label>

                {needOfficialReceipt && (
                  <div className="billing-modal-grid">
                    <div className="billing-field">
                      <label htmlFor="proof-entity-name">Tên đơn vị / Phụ huynh</label>
                      <input
                        id="proof-entity-name"
                        type="text"
                        className="billing-input"
                        value={receiptEntityName}
                        onChange={(e) => setReceiptEntityName(e.target.value)}
                      />
                    </div>
                    <div className="billing-field">
                      <label htmlFor="proof-tax-id">CCCD / Mã số thuế</label>
                      <input
                        id="proof-tax-id"
                        type="text"
                        className="billing-input font-mono"
                        value={taxOrIdNumber}
                        onChange={(e) => setTaxOrIdNumber(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="billing-modal-footer">
              <div className="inline-flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={resetModalState}>
                  Đóng
                </Button>
                {qrInvoice.isLiveApi && qrInvoice.enrollmentId && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={cancellingEnrollmentId === qrInvoice.enrollmentId}
                    onClick={() => void handleCancelPendingHold(qrInvoice.enrollmentId!)}
                  >
                    Huỷ giữ chỗ
                  </Button>
                )}
              </div>
              <Button
                variant="primary"
                size="sm"
                disabled={submittingProof || uploadingProof}
                onClick={() => void handleSubmitPaymentProof()}
              >
                {submittingProof
                  ? 'Đang gửi hồ sơ...'
                  : 'Gửi bill & Xác nhận đã chuyển khoản'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Placement Diagnostic Modal */}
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
