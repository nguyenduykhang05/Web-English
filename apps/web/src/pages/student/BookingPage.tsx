import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import {
  AlertTriangle,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  Lock,
  Video,
} from 'lucide-react';
import {
  apiJson,
  computeSessionRoomState,
  downloadSessionIcsFile,
  ensureSessionAccessToken,
  getAccessToken,
  getStoredAuthUser,
  type ApiBookedSlotDto,
  type ApiEnrollmentDto,
  type ApiLearningPathDto,
  type ApiLedgerResponse,
  type ApiMatchedTeacherDto,
  type ApiSessionDto,
  type ApiSessionMaterialDto,
  type ApiSlotDto,
  type ApiTeacherDto,
  type SessionRoomWindowState,
} from '@/lib/apiClient';
import {
  buildTimetableWeekDays,
  classifyDayPeriod,
  formatFriendlyCountdown,
  formatFriendlyDate,
  formatPackageOutcome,
  formatWeekRange,
  mergeTeacherSlots,
  resolveBookingWorkspaceMode,
  type DayPeriod,
  type UnifiedBookingSlot,
} from '@/lib/bookingHelpers';
import { cn, formatLocalDateTime } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import './bookingDesk.css';

interface BookingTeacherView {
  id: string;
  name: string;
  initials: string;
  specialties: string[];
  rating: number;
  isAvailableForPairing: boolean;
  isPairedWithViewer: boolean;
  occupancyStatus: 'available' | 'paired_with_you' | 'occupied';
}

interface ScheduledSessionView {
  id: string;
  teacherId?: string;
  title: string;
  startAtIso?: string;
  endAtIso?: string;
  dateIso: string;
  startTime: string;
  timeRange: string;
  period: DayPeriod;
  teacherName: string;
  durationMinutes: number;
  isTrial: boolean;
  status: string;
  roomCode?: string;
  teacherJoinedAt?: string;
  studentJoinedAt?: string;
  recordingUrl?: string;
  recordingNote?: string;
  materials?: ApiSessionMaterialDto[];
  roomState?: SessionRoomWindowState;
}

interface PendingLessonRequest {
  _id: string;
  action: string;
  status: string;
  startAt: string;
  durationMinutes: number;
  teacherId?: { _id: string; fullName: string };
}

type AutoPeriodOption = 'any' | 'morning' | 'afternoon' | 'evening';

const PERIOD_ROWS: { id: DayPeriod; label: string; hours: string }[] = [
  { id: 'morning', label: 'Sáng', hours: '06–12h' },
  { id: 'afternoon', label: 'Chiều', hours: '12–18h' },
  { id: 'evening', label: 'Tối', hours: '18–22h' },
];

function PeriodIcon({ period }: { period: DayPeriod }) {
  if (period === 'morning') {
    return (
      <span className="tt-period-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
          <g className="tt-sun-rays" stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round">
            <line x1="12" y1="2.5" x2="12" y2="5" />
            <line x1="12" y1="19" x2="12" y2="21.5" />
            <line x1="2.5" y1="12" x2="5" y2="12" />
            <line x1="19" y1="12" x2="21.5" y2="12" />
            <line x1="5.3" y1="5.3" x2="7.1" y2="7.1" />
            <line x1="16.9" y1="16.9" x2="18.7" y2="18.7" />
            <line x1="18.7" y1="5.3" x2="16.9" y2="7.1" />
            <line x1="7.1" y1="16.9" x2="5.3" y2="18.7" />
          </g>
          <circle cx="12" cy="12" r="4.5" fill="#fbbf24" />
        </svg>
      </span>
    );
  }
  if (period === 'afternoon') {
    return (
      <span className="tt-period-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
          <circle cx="9.5" cy="9" r="3.6" fill="#fb923c" />
          <path
            className="tt-cloud-float"
            d="M8.5 17.5h8.2a3.3 3.3 0 0 0 .4-6.58A4.6 4.6 0 0 0 8.2 10a3.4 3.4 0 0 0 .3 7.5Z"
            fill="#38bdf8"
          />
        </svg>
      </span>
    );
  }
  return (
    <span className="tt-period-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
        <path
          d="M16.8 14.9A6.6 6.6 0 0 1 9.1 7.2a6.6 6.6 0 1 0 7.7 7.7Z"
          fill="#818cf8"
        />
        <circle className="tt-star-twinkle" cx="18" cy="6" r="1.6" fill="#fde047" />
      </svg>
    </span>
  );
}

function FriendlyBuddy({ happy }: { happy: boolean }) {
  return (
    <span className={cn('tt-buddy', happy && 'is-happy')} aria-hidden="true">
      <svg viewBox="0 0 32 32" width="24" height="24" fill="none">
        <rect x="4" y="6" width="24" height="19" rx="7" fill="var(--primary)" />
        <path d="M12 24.5L9 28l6.5-3" fill="var(--primary)" />
        <circle className="tt-buddy-eye" cx="12.2" cy="14.2" r="1.7" fill="#ffffff" />
        <circle className="tt-buddy-eye" cx="19.8" cy="14.2" r="1.7" fill="#ffffff" />
        <path
          d="M12.2 18.4c1.1 1.4 2.3 2 3.8 2s2.7-.6 3.8-2"
          stroke="#ffffff"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    parts
      .slice(-2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'GV'
  );
}

function mapApiTeacher(t: ApiTeacherDto, matched?: ApiMatchedTeacherDto): BookingTeacherView {
  const status = t.occupancyStatus ?? matched?.occupancyStatus ?? 'available';
  return {
    id: t.userId,
    name: t.fullName,
    initials: getInitials(t.fullName),
    specialties: t.specialties,
    rating: t.ratingAvg,
    isAvailableForPairing:
      t.isAvailableForPairing ?? matched?.isAvailableForPairing ?? status !== 'occupied',
    isPairedWithViewer:
      t.isPairedWithViewer ?? matched?.isPairedWithViewer ?? status === 'paired_with_you',
    occupancyStatus: status,
  };
}

export default function BookingPage() {
  const { pushToast } = useUIStore();
  const pushToastRef = useRef(pushToast);
  pushToastRef.current = pushToast;
  const autoScheduledInitRef = useRef<Set<string>>(new Set());
  const hasToken = Boolean(getAccessToken());
  const userTz = getStoredAuthUser()?.timezone ?? 'Asia/Ho_Chi_Minh';

  const [loadingContext, setLoadingContext] = useState(hasToken);
  const [contextError, setContextError] = useState('');

  const [teachers, setTeachers] = useState<BookingTeacherView[]>([]);
  const [enrollments, setEnrollments] = useState<ApiEnrollmentDto[]>([]);
  const [ledgerBalance, setLedgerBalance] = useState<number | null>(null);
  const [sessions, setSessions] = useState<ScheduledSessionView[]>([]);
  const [learningPath, setLearningPath] = useState<ApiLearningPathDto | null>(null);
  const [pendingRequests, setPendingRequests] = useState<PendingLessonRequest[]>([]);

  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [weekOffset, setWeekOffset] = useState(0);

  const slotRequestSeq = useRef(0);
  const [slotState, setSlotState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [mergedSlots, setMergedSlots] = useState<UnifiedBookingSlot[]>([]);
  const [teacherSlotOccupied, setTeacherSlotOccupied] = useState(false);

  // Kid-friendly feedback animations
  const [buddyHappy, setBuddyHappy] = useState(false);
  const [freshSessionIds, setFreshSessionIds] = useState<string[]>([]);
  const [shakingSlotId, setShakingSlotId] = useState('');
  const [conflictWarning, setConflictWarning] = useState('');

  // Modal 1: Click open slot -> confirm booking
  const [bookingSlot, setBookingSlot] = useState<UnifiedBookingSlot | null>(null);
  const [recurringWeekly, setRecurringWeekly] = useState(false);
  const [submittingBooking, setSubmittingBooking] = useState(false);

  // Modal 2: Click my booked class -> inspect / join / reschedule / cancel
  const [activeClassModal, setActiveClassModal] = useState<ScheduledSessionView | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancellingBusy, setCancellingBusy] = useState(false);

  // Modal 3: Reschedule ONLY within the selected session's own period (or switch to timetable move mode)
  const rescheduleSeq = useRef(0);
  const [rescheduleTarget, setRescheduleTarget] = useState<ScheduledSessionView | null>(null);
  const [rescheduleState, setRescheduleState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [rescheduleSlots, setRescheduleSlots] = useState<UnifiedBookingSlot[]>([]);
  const [selectedReschedStartAt, setSelectedReschedStartAt] = useState('');
  const [reschedulingBusy, setReschedulingBusy] = useState(false);

  // Direct timetable move mode (when user opts "Chọn ngày/buổi khác")
  const [movingSession, setMovingSession] = useState<ScheduledSessionView | null>(null);
  const [pendingMoveSlot, setPendingMoveSlot] = useState<UnifiedBookingSlot | null>(null);

  // Modal 4: Auto-schedule remaining course sessions
  const [autoModalOpen, setAutoModalOpen] = useState(false);
  const [autoSessionsPerWeek, setAutoSessionsPerWeek] = useState<2 | 3>(2);
  const [autoPeriod, setAutoPeriod] = useState<AutoPeriodOption>('any');
  const [autoScheduling, setAutoScheduling] = useState(false);

  // Modal 5: History drawer/modal
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyTab, setHistoryTab] = useState<'completed' | 'cancelled'>('completed');
  const [matchReasonBusy, setMatchReasonBusy] = useState(false);
  const [matchReason, setMatchReason] = useState<{
    teacherId: string;
    summary: string;
    highlights: string[];
  } | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());

  const triggerCelebration = useCallback((newIds: string[]) => {
    setBuddyHappy(true);
    setFreshSessionIds(newIds);
    window.setTimeout(() => setBuddyHappy(false), 1400);
    window.setTimeout(() => setFreshSessionIds([]), 2800);
  }, []);

  const triggerTakenSlotWarning = useCallback(
    (slot: UnifiedBookingSlot, dayLabel: string) => {
      setShakingSlotId(slot.id);
      window.setTimeout(() => {
        setShakingSlotId((prev) => (prev === slot.id ? '' : prev));
      }, 450);

      const message =
        slot.status === 'student_conflict'
          ? `Giờ ${slot.timeSlot} (${dayLabel}) trùng với lịch học khác của em rồi!`
          : `Giờ ${slot.timeSlot} (${dayLabel}) đã có bạn khác đăng ký học với thầy/cô rồi! Em chọn giờ trống khác nhé.`;
      setConflictWarning(message);
      pushToast({
        tone: 'danger',
        title: 'Khung giờ này đã có người học',
        description: message,
      });
    },
    [pushToast],
  );

  useEffect(() => {
    if (!conflictWarning) return;
    const t = window.setTimeout(() => setConflictWarning(''), 5000);
    return () => window.clearTimeout(t);
  }, [conflictWarning]);

  const loadBookingContext = useCallback(async () => {
    const token = getAccessToken() ?? (await ensureSessionAccessToken('student'));
    if (!token) {
      setLoadingContext(false);
      return null;
    }

    const [teachersRes, matchedRes, enrRes, ledgerRes, sesRes, pathRes, reqRes] =
      await Promise.all([
        apiJson<{ items: ApiTeacherDto[] }>('/api/v1/teachers'),
        apiJson<ApiMatchedTeacherDto[]>('/api/v1/enrollments/match-teachers'),
        apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
        apiJson<ApiLedgerResponse>('/api/v1/ledger/me'),
        apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=100'),
        apiJson<ApiLearningPathDto | null>('/api/v1/learning-paths/me'),
        apiJson<PendingLessonRequest[]>('/api/v1/lesson-requests'),
      ]);

    const tz = getStoredAuthUser()?.timezone ?? 'Asia/Ho_Chi_Minh';
    const matchMap = new Map(
      (matchedRes.ok ? matchedRes.data : []).map((m) => [m.teacherUserId, m]),
    );
    const teacherNameMap = new Map<string, string>();

    setContextError(
      !teachersRes.ok && !sesRes.ok ? 'Chưa tải được lịch học. Vui lòng thử lại.' : '',
    );

    if (teachersRes.ok) {
      for (const t of teachersRes.data.items) teacherNameMap.set(t.userId, t.fullName);
      const rankOrder = { paired_with_you: 0, available: 1, occupied: 2 } as const;
      const mapped = teachersRes.data.items
        .map((t) => mapApiTeacher(t, matchMap.get(t.userId)))
        .sort(
          (a, b) =>
            rankOrder[a.occupancyStatus] - rankOrder[b.occupancyStatus] || b.rating - a.rating,
        );
      setTeachers(mapped);
      setSelectedTeacherId((prev) => {
        if (mapped.some((t) => t.id === prev)) return prev;
        return (
          mapped.find((t) => t.isPairedWithViewer)?.id ??
          mapped.find((t) => t.isAvailableForPairing)?.id ??
          mapped[0]?.id ??
          ''
        );
      });
    }

    if (enrRes.ok) setEnrollments(enrRes.data);
    if (ledgerRes.ok) setLedgerBalance(ledgerRes.data.balance);
    if (pathRes.ok) setLearningPath(pathRes.data);
    if (reqRes.ok) setPendingRequests(reqRes.data.filter((r) => r.status === 'pending'));

    const mapSessions = (items: ApiSessionDto[]) =>
      items.map((s) => {
        const localStart = formatLocalDateTime(s.startAt, s.studentTimezone ?? tz);
        const localEnd = formatLocalDateTime(s.endAt, s.studentTimezone ?? tz);
        return {
          id: s.id,
          teacherId: s.teacherId,
          title: s.title,
          startAtIso: s.startAt,
          endAtIso: s.endAt,
          dateIso: localStart.dateLabel,
          startTime: localStart.timeLabel,
          timeRange: `${localStart.timeLabel} – ${localEnd.timeLabel}`,
          period: classifyDayPeriod(localStart.timeLabel),
          teacherName: s.teacherName ?? teacherNameMap.get(s.teacherId) ?? 'Giáo viên 1-1',
          durationMinutes: s.durationMinutes,
          isTrial: Boolean(s.isTrial),
          status: s.status,
          roomCode: s.roomCode,
          teacherJoinedAt: s.teacherJoinedAt,
          studentJoinedAt: s.studentJoinedAt,
          recordingUrl: s.recordingUrl,
          recordingNote: s.recordingNote,
          materials: s.materials,
        };
      });

    if (sesRes.ok) {
      setSessions(mapSessions(sesRes.data.items));
    }

    if (enrRes.ok && sesRes.ok) {
      const candidate = enrRes.data.find((e) => {
        if (e.status !== 'active' || e.remainingSessions <= 0 || !e.teacherId) return false;
        if (autoScheduledInitRef.current.has(e.id)) return false;
        if (
          typeof window !== 'undefined' &&
          window.sessionStorage?.getItem('we-autoscheduled:' + e.id)
        ) {
          return false;
        }
        return true;
      });
      if (candidate) {
        autoScheduledInitRef.current.add(candidate.id);
        if (typeof window !== 'undefined') {
          window.sessionStorage?.setItem('we-autoscheduled:' + candidate.id, '1');
        }
        const autoRes = await apiJson<{
          scheduledCount: number;
          remainingSessions: number;
          sessions: { id: string }[];
        }>(`/api/v1/enrollments/${candidate.id}/auto-schedule`, {
          method: 'POST',
          body: JSON.stringify({ sessionsPerWeek: 2, preferredPeriod: 'any' }),
        });
        if (autoRes.ok && autoRes.data.scheduledCount > 0) {
          pushToastRef.current({
            tone: 'success',
            title: `Đã tự xếp sẵn ${autoRes.data.scheduledCount} buổi học!`,
            description: 'Em có thể bấm vào từng buổi để đổi giờ bất kỳ lúc nào.',
          });
          const [enrNext, ledgerNext, sesNext] = await Promise.all([
            apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
            apiJson<ApiLedgerResponse>('/api/v1/ledger/me'),
            apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=100'),
          ]);
          if (enrNext.ok) setEnrollments(enrNext.data);
          if (ledgerNext.ok) setLedgerBalance(ledgerNext.data.balance);
          if (sesNext.ok) setSessions(mapSessions(sesNext.data.items));
          window.dispatchEvent(new Event('learning-updated'));
        }
      }
    }

    setLoadingContext(false);
    return token;
  }, []);

  useEffect(() => {
    let cancelled = false;
    let socket: Socket | null = null;
    const init = async () => {
      const token = await loadBookingContext();
      if (cancelled || !token) return;
      socket = io('/', { auth: { token }, transports: ['websocket', 'polling'] });
      const sync = () => void loadBookingContext();
      socket.on('classroom:session:updated', sync);
      socket.on('classroom:presence-changed', sync);
      socket.on('classroom:room-opened', sync);
      socket.on('teachers:availability-updated', sync);
      socket.on('booking:availability-changed', sync);
    };
    void init();
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      socket?.disconnect();
    };
  }, [loadBookingContext]);

  useEffect(() => {
    const sync = () => void loadBookingContext();
    window.addEventListener('learning-updated', sync);
    return () => window.removeEventListener('learning-updated', sync);
  }, [loadBookingContext]);

  const liveSessions = useMemo(() => {
    void nowMs;
    return sessions.map((ses) => ({
      ...ses,
      roomState: computeSessionRoomState({
        startAt: ses.startAtIso,
        endAt: ses.endAtIso,
        status: ses.status,
        roomCode: ses.roomCode,
        teacherJoinedAt: ses.teacherJoinedAt,
        studentJoinedAt: ses.studentJoinedAt,
      }),
    }));
  }, [sessions, nowMs]);

  const isUpcomingStatus = (st: string) => st === 'scheduled' || st === 'in_progress';
  const isCancelledStatus = (st: string) =>
    st === 'cancelled' ||
    st.startsWith('cancelled_by_') ||
    st === 'late_cancel' ||
    st.startsWith('no_show');

  const upcomingSessions = useMemo(
    () =>
      liveSessions.filter(
        (s) =>
          isUpcomingStatus(s.status) &&
          (!s.endAtIso || Date.parse(s.endAtIso) > nowMs || s.status === 'in_progress'),
      ),
    [liveSessions, nowMs],
  );

  const pastDisplaySessions = useMemo(
    () =>
      liveSessions.filter(
        (s) =>
          s.status === 'completed' ||
          s.status === 'cancelled_by_student' ||
          s.status === 'no_show_student',
      ),
    [liveSessions],
  );

  const timetableSessions = useMemo(
    () =>
      [...upcomingSessions, ...pastDisplaySessions].sort((a, b) =>
        (a.startAtIso ?? '').localeCompare(b.startAtIso ?? ''),
      ),
    [upcomingSessions, pastDisplaySessions],
  );

  const hasUsedTrial = useMemo(
    () =>
      sessions.some(
        (s) =>
          s.isTrial &&
          ['scheduled', 'in_progress', 'completed', 'no_show_student'].includes(s.status),
      ),
    [sessions],
  );

  const { mode, activeEnrollment, exhaustedEnrollment } = useMemo(
    () =>
      resolveBookingWorkspaceMode({
        enrollments,
        hasUsedTrial,
        upcomingCount: upcomingSessions.length,
      }),
    [enrollments, hasUsedTrial, upcomingSessions.length],
  );

  const isTrialBooking = mode === 'trial_available';
  const canBookOnGrid = mode === 'active_package' || mode === 'trial_available';
  const showSlotsOnGrid = canBookOnGrid || Boolean(movingSession);
  const requiresFirstLessonApproval = activeEnrollment?.mentorshipStatus === 'pending';

  const assignedTeacher = useMemo(() => {
    const tid = activeEnrollment?.teacherId ?? exhaustedEnrollment?.teacherId;
    return tid ? teachers.find((t) => t.id === tid) ?? null : null;
  }, [activeEnrollment?.teacherId, exhaustedEnrollment?.teacherId, teachers]);

  const activeTeacher =
    (mode === 'active_package' || mode === 'fully_scheduled') && assignedTeacher
      ? assignedTeacher
      : teachers.find((t) => t.id === selectedTeacherId) ?? teachers[0] ?? null;

  useEffect(() => {
    if (
      (mode === 'active_package' || mode === 'fully_scheduled') &&
      assignedTeacher &&
      selectedTeacherId !== assignedTeacher.id
    ) {
      setSelectedTeacherId(assignedTeacher.id);
    }
  }, [mode, assignedTeacher, selectedTeacherId]);

  const effectiveDurationMinutes = isTrialBooking
    ? 25
    : (activeEnrollment?.durationMinutes ?? 45);

  const remainingSessions = activeEnrollment?.remainingSessions ?? ledgerBalance ?? 0;
  const canBookRecurring4 =
    mode === 'active_package' && !requiresFirstLessonApproval && remainingSessions >= 4;

  // Dynamic week navigation span covering past completed/missed and auto-scheduled sessions
  const minWeekOffset = useMemo(() => {
    const earliestMs = pastDisplaySessions.reduce((min, ses) => {
      const t = ses.startAtIso ? Date.parse(ses.startAtIso) : Infinity;
      return Number.isFinite(t) && t < min ? t : min;
    }, Infinity);
    if (!Number.isFinite(earliestMs)) return 0;
    const weeksBack = Math.floor((earliestMs - nowMs) / (7 * 86_400_000)) - 1;
    return Math.max(-12, Math.min(0, weeksBack));
  }, [pastDisplaySessions, nowMs]);

  const maxWeekOffset = useMemo(() => {
    const latestMs = upcomingSessions.reduce((max, ses) => {
      const t = ses.startAtIso ? Date.parse(ses.startAtIso) : 0;
      return t > max ? t : max;
    }, nowMs);
    const weeksAhead = Math.ceil((latestMs - nowMs) / (7 * 86_400_000));
    return Math.min(16, Math.max(3, weeksAhead + 1));
  }, [upcomingSessions, nowMs]);

  const loadTeacherSlots = useCallback(
    async (teacherId: string, duration: number, offsetWeeks = 0, excludeSessionId?: string) => {
      const seq = ++slotRequestSeq.current;
      setSlotState('loading');
      const fromParam =
        offsetWeeks > 0
          ? `&from=${encodeURIComponent(new Date(Date.now() + Math.max(0, offsetWeeks * 7 - 2) * 86_400_000).toISOString())}`
          : '';
      const excludeParam = excludeSessionId
        ? `&excludeSessionId=${encodeURIComponent(excludeSessionId)}`
        : '';
      const res = await apiJson<{
        teacherOccupied?: boolean;
        slots: ApiSlotDto[];
        bookedSlots?: ApiBookedSlotDto[];
      }>(
        `/api/v1/sessions/available-slots?teacherId=${encodeURIComponent(teacherId)}&days=28&durationMinutes=${duration}${fromParam}${excludeParam}`,
      );
      if (seq !== slotRequestSeq.current) return;
      if (!res.ok) {
        setSlotState('error');
        setMergedSlots([]);
        setTeacherSlotOccupied(false);
        return;
      }
      setTeacherSlotOccupied(Boolean(res.data.teacherOccupied));
      setMergedSlots(mergeTeacherSlots(res.data.slots, res.data.bookedSlots ?? [], userTz));
      setSlotState('ready');
    },
    [userTz],
  );

  useEffect(() => {
    const teacherId = movingSession?.teacherId ?? activeTeacher?.id;
    const duration = movingSession?.durationMinutes ?? effectiveDurationMinutes;
    if (!hasToken || !teacherId || !showSlotsOnGrid || weekOffset < 0) {
      if (weekOffset < 0) {
        setMergedSlots([]);
        setSlotState('ready');
      }
      return;
    }
    void loadTeacherSlots(teacherId, duration, weekOffset, movingSession?.id);
  }, [
    hasToken,
    activeTeacher?.id,
    movingSession?.id,
    movingSession?.teacherId,
    movingSession?.durationMinutes,
    effectiveDurationMinutes,
    showSlotsOnGrid,
    weekOffset,
    loadTeacherSlots,
  ]);

  const weekDays = useMemo(
    () => buildTimetableWeekDays(mergedSlots, weekOffset, userTz, new Date(nowMs)),
    [mergedSlots, weekOffset, userTz, nowMs],
  );

  const openSession = useMemo(
    () => upcomingSessions.find((s) => s.roomState?.isOpen) ?? null,
    [upcomingSessions],
  );

  const completedSessions = useMemo(
    () =>
      liveSessions
        .filter((s) => s.status === 'completed')
        .sort((a, b) => (b.startAtIso ?? '').localeCompare(a.startAtIso ?? '')),
    [liveSessions],
  );

  const cancelledSessions = useMemo(
    () =>
      liveSessions
        .filter((s) => isCancelledStatus(s.status))
        .sort((a, b) => (b.startAtIso ?? '').localeCompare(a.startAtIso ?? '')),
    [liveSessions],
  );

  const nextMilestone = useMemo(() => {
    const stages = learningPath?.milestones ?? [];
    return (
      stages.find((m) => m.status === 'in_progress') ??
      stages.find((m) => m.status === 'pending') ??
      null
    );
  }, [learningPath]);

  const outcomeTag = formatPackageOutcome(
    activeEnrollment?.courseTargetCefrRange,
    learningPath?.targetCefr,
  );

  const openBookingModal = (slot: UnifiedBookingSlot) => {
    setConflictWarning('');
    setBookingSlot(slot);
    setRecurringWeekly(false);
  };

  const handleConfirmBooking = async () => {
    if (!activeTeacher || !bookingSlot) return;
    setSubmittingBooking(true);

    if (mode === 'active_package' && activeEnrollment && requiresFirstLessonApproval) {
      const res = await apiJson('/api/v1/lesson-requests', {
        method: 'POST',
        body: JSON.stringify({
          enrollmentId: activeEnrollment.id,
          action: 'start',
          startAt: bookingSlot.startAtUtc,
          durationMinutes: effectiveDurationMinutes,
        }),
      });
      setSubmittingBooking(false);
      if (!res.ok) {
        pushToast({ tone: 'danger', title: 'Chưa gửi được lịch', description: res.message });
        return;
      }
      pushToast({ tone: 'success', title: 'Đã gửi lịch chờ thầy/cô xác nhận!' });
      setBookingSlot(null);
      await Promise.all([
        loadBookingContext(),
        loadTeacherSlots(activeTeacher.id, effectiveDurationMinutes, weekOffset),
      ]);
      window.dispatchEvent(new Event('learning-updated'));
      return;
    }

    const recurringCount = mode === 'active_package' && recurringWeekly && canBookRecurring4 ? 4 : 1;
    const res = await apiJson<{ sessions: ApiSessionDto[] }>('/api/v1/sessions', {
      method: 'POST',
      body: JSON.stringify({
        teacherId: activeTeacher.id,
        enrollmentId: isTrialBooking ? undefined : activeEnrollment?.id,
        startAt: bookingSlot.startAtUtc,
        durationMinutes: effectiveDurationMinutes,
        isTrial: isTrialBooking,
        recurringCount,
      }),
    });
    setSubmittingBooking(false);

    if (!res.ok) {
      const conflictMsg =
        res.code === 'SLOT_CONFLICT'
          ? 'Giờ này vừa có bạn khác đặt trước rồi! Em chọn giờ trống khác nhé.'
          : res.message;
      if (res.code === 'SLOT_CONFLICT') setConflictWarning(conflictMsg);
      pushToast({ tone: 'danger', title: 'Không thể đặt giờ này', description: conflictMsg });
      setBookingSlot(null);
      await Promise.all([
        loadBookingContext(),
        loadTeacherSlots(activeTeacher.id, effectiveDurationMinutes, weekOffset),
      ]);
      return;
    }

    const createdIds = res.data.sessions.map((s) => s.id);
    pushToast({
      tone: 'success',
      title: isTrialBooking
        ? 'Tuyệt vời! Đã đặt buổi học thử miễn phí'
        : `Tuyệt vời! Đã đặt ${res.data.sessions.length} buổi học`,
      description: `${formatFriendlyDate(bookingSlot.dateIso)} · ${bookingSlot.timeSlot} – ${bookingSlot.endTimeSlot}`,
    });
    setBookingSlot(null);
    setRecurringWeekly(false);
    triggerCelebration(createdIds);
    await Promise.all([
      loadBookingContext(),
      loadTeacherSlots(activeTeacher.id, effectiveDurationMinutes, weekOffset),
    ]);
    window.dispatchEvent(new Event('learning-updated'));
  };

  const handleAutoScheduleCourse = async () => {
    if (!activeEnrollment) return;
    setAutoScheduling(true);
    const res = await apiJson<{
      scheduledCount: number;
      remainingSessions: number;
      sessions: { id: string }[];
    }>(`/api/v1/enrollments/${activeEnrollment.id}/auto-schedule`, {
      method: 'POST',
      body: JSON.stringify({
        sessionsPerWeek: autoSessionsPerWeek,
        preferredPeriod: autoPeriod,
      }),
    });
    setAutoScheduling(false);
    if (!res.ok) {
      pushToast({
        tone: 'danger',
        title: 'Chưa tự xếp được lịch',
        description: res.message,
      });
      return;
    }
    setAutoModalOpen(false);
    const newIds = res.data.sessions.map((s) => s.id);
    triggerCelebration(newIds);
    pushToast({
      tone: 'success',
      title: `Đã tự xếp xong ${res.data.scheduledCount} buổi học!`,
      description: 'Em có thể bấm vào bất kỳ buổi nào chưa diễn ra để đổi giờ dễ dàng.',
    });
    await loadBookingContext();
    if (activeTeacher?.id && res.data.remainingSessions > 0) {
      await loadTeacherSlots(activeTeacher.id, effectiveDurationMinutes, weekOffset);
    }
    window.dispatchEvent(new Event('learning-updated'));
  };

  const handleConfirmCancel = async () => {
    if (!activeClassModal) return;
    setCancellingBusy(true);
    const res = await apiJson<{ ledgerEffect: string; remainingSessions: number }>(
      `/api/v1/sessions/${activeClassModal.id}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ reason: 'Học viên huỷ trên thời khóa biểu' }),
      },
    );
    setCancellingBusy(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chưa huỷ được buổi học', description: res.message });
      return;
    }
    if (activeEnrollment && typeof window !== 'undefined') {
      autoScheduledInitRef.current.add(activeEnrollment.id);
      window.sessionStorage?.setItem('we-autoscheduled:' + activeEnrollment.id, '1');
    }
    pushToast({
      tone: 'success',
      title: 'Đã huỷ buổi học',
      description: `Còn lại: ${res.data.remainingSessions} buổi chưa xếp`,
    });
    setActiveClassModal(null);
    setConfirmingCancel(false);
    await loadBookingContext();
    if (activeTeacher?.id) {
      await loadTeacherSlots(activeTeacher.id, effectiveDurationMinutes, weekOffset);
    }
    window.dispatchEvent(new Event('learning-updated'));
  };

  const handleCancelPendingRequest = async (req: PendingLessonRequest) => {
    const res = await apiJson(`/api/v1/lesson-requests/${req._id}/cancel`, { method: 'POST' });
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chưa huỷ được yêu cầu', description: res.message });
      return;
    }
    pushToast({ tone: 'success', title: 'Đã huỷ lịch chờ duyệt' });
    await loadBookingContext();
  };

  const openRescheduleModal = async (ses: ScheduledSessionView) => {
    setActiveClassModal(null);
    setConfirmingCancel(false);
    setMovingSession(null);
    setPendingMoveSlot(null);
    const seq = ++rescheduleSeq.current;
    setRescheduleTarget(ses);
    setRescheduleState('loading');
    setRescheduleSlots([]);
    setSelectedReschedStartAt('');

    if (!ses.teacherId) {
      setRescheduleState('error');
      return;
    }
    // Fetch strictly around THIS session's own day so the modal stays focused on this period only
    const dayStartUtc = new Date(`${ses.dateIso}T00:00:00Z`).getTime() - 12 * 3_600_000;
    const fromIso = new Date(Math.max(Date.now(), dayStartUtc)).toISOString();
    const res = await apiJson<{ slots: ApiSlotDto[]; bookedSlots?: ApiBookedSlotDto[] }>(
      `/api/v1/sessions/available-slots?teacherId=${encodeURIComponent(ses.teacherId)}&days=3&durationMinutes=${ses.durationMinutes || 45}&from=${encodeURIComponent(fromIso)}&excludeSessionId=${encodeURIComponent(ses.id)}`,
    );
    if (seq !== rescheduleSeq.current) return;
    if (!res.ok) {
      setRescheduleState('error');
      return;
    }
    const merged = mergeTeacherSlots(res.data.slots, res.data.bookedSlots ?? [], userTz).filter(
      (s) =>
        s.dateIso === ses.dateIso &&
        s.period === ses.period &&
        s.startAtUtc !== ses.startAtIso &&
        s.status !== 'booked_by_you',
    );
    setRescheduleSlots(merged);
    const firstOpen = merged.find((s) => s.status === 'available');
    setSelectedReschedStartAt(firstOpen?.startAtUtc ?? '');
    setRescheduleState('ready');
  };

  const executeReschedule = async (targetSession: ScheduledSessionView, newStartAt: string) => {
    setReschedulingBusy(true);
    const res = await apiJson<{ id?: string }>(`/api/v1/sessions/${targetSession.id}/reschedule`, {
      method: 'POST',
      body: JSON.stringify({ newStartAt }),
    });
    setReschedulingBusy(false);
    if (!res.ok) {
      const msg =
        res.code === 'SLOT_CONFLICT'
          ? 'Giờ này đã có bạn khác đăng ký rồi! Em hãy chọn giờ trống khác nhé.'
          : res.message;
      if (res.code === 'SLOT_CONFLICT') setConflictWarning(msg);
      pushToast({ tone: 'danger', title: 'Không thể đổi giờ', description: msg });
      return;
    }
    pushToast({ tone: 'success', title: 'Đã đổi giờ học thành công!' });
    if (res.data?.id) triggerCelebration([res.data.id]);
    setRescheduleTarget(null);
    setMovingSession(null);
    setPendingMoveSlot(null);
    await loadBookingContext();
    if (activeTeacher?.id && canBookOnGrid) {
      await loadTeacherSlots(activeTeacher.id, effectiveDurationMinutes, weekOffset);
    }
    window.dispatchEvent(new Event('learning-updated'));
  };

  const handleConfirmReschedule = async () => {
    if (!rescheduleTarget || !selectedReschedStartAt) return;
    await executeReschedule(rescheduleTarget, selectedReschedStartAt);
  };

  const periodViLabel = (period: DayPeriod) =>
    period === 'morning' ? 'Buổi sáng' : period === 'afternoon' ? 'Buổi chiều' : 'Buổi tối';

  const selectedReschedSlot = useMemo(
    () => rescheduleSlots.find((s) => s.startAtUtc === selectedReschedStartAt) ?? null,
    [rescheduleSlots, selectedReschedStartAt],
  );

  const weekLabel =
    weekOffset === 0
      ? `Tuần này · ${formatWeekRange(weekDays)}`
      : weekOffset === 1
        ? `Tuần sau · ${formatWeekRange(weekDays)}`
        : weekOffset === -1
          ? `Tuần trước · ${formatWeekRange(weekDays)}`
          : formatWeekRange(weekDays);

  const selectedCost = isTrialBooking ? 0 : recurringWeekly && canBookRecurring4 ? 4 : 1;

  return (
    <div className="tt-page">
      {contextError && (
        <ErrorNotice message={contextError} onRetry={() => void loadBookingContext()} />
      )}

      {openSession && (
        <div className="tt-live-bar" role="status">
          <span className="tt-live-left">
            <span className="tt-live-dot" aria-hidden="true" />
            <span>
              Phòng học đã mở · {openSession.timeRange} · {openSession.teacherName}
            </span>
          </span>
          <Link to={`/classroom/${openSession.id}`}>
            <Button variant="primary" size="sm">
              <Video size={14} aria-hidden="true" />
              <span>Vào lớp ngay</span>
            </Button>
          </Link>
        </div>
      )}

      {conflictWarning && (
        <div className="tt-conflict-alert" role="alert">
          <span className="tt-conflict-alert-left">
            <AlertTriangle size={16} color="var(--warning, #f59e0b)" aria-hidden="true" />
            <span>{conflictWarning}</span>
          </span>
          <button
            type="button"
            className="tt-conflict-close"
            onClick={() => setConflictWarning('')}
          >
            Đã hiểu
          </button>
        </div>
      )}

      {movingSession && (
        <div className="tt-move-bar" role="status">
          <span>
            Đang chuyển buổi{' '}
            <strong>
              {formatFriendlyDate(movingSession.dateIso)} ({movingSession.timeRange})
            </strong>{' '}
            — Bấm vào 1 giờ trống trên thời khóa biểu để chuyển sang
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setMovingSession(null);
              setPendingMoveSlot(null);
            }}
          >
            Huỷ đổi
          </Button>
        </div>
      )}

      {loadingContext ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <section className="tt-shell" aria-label="Thời khóa biểu học 1-1">
          {/* Single concise toolbar with friendly animated buddy */}
          <header className="tt-toolbar">
            <div className="tt-toolbar-left">
              <FriendlyBuddy happy={buddyHappy} />

              {(mode === 'active_package' || mode === 'fully_scheduled') && activeEnrollment ? (
                <>
                  <span className="tt-teacher-name">
                    {activeEnrollment.teacherName ?? activeTeacher?.name ?? 'Giáo viên 1-1'}
                  </span>
                  <span className="tt-meta-sep">·</span>
                  <span className="tt-meta-strong">
                    {mode === 'fully_scheduled'
                      ? `Đã học ${completedSessions.length} · Sắp học ${upcomingSessions.length} buổi`
                      : `Đã học ${completedSessions.length} · Còn ${activeEnrollment.remainingSessions} buổi chưa xếp`}
                  </span>
                  <span className="tt-meta-sep">·</span>
                  <span className="tt-meta-text">{effectiveDurationMinutes} phút</span>
                  {outcomeTag && <span className="tt-tag">{outcomeTag}</span>}
                </>
              ) : mode === 'trial_available' ? (
                <>
                  <select
                    aria-label="Chọn thầy cô"
                    className="tt-teacher-select"
                    value={activeTeacher?.id ?? ''}
                    onChange={(e) => setSelectedTeacherId(e.target.value)}
                  >
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <span className="tt-tag">Học thử miễn phí · 25 phút</span>
                </>
              ) : (
                <>
                  <span className="tt-teacher-name">
                    {exhaustedEnrollment?.teacherName ?? activeTeacher?.name ?? 'Lớp học 1-1'}
                  </span>
                  <span className="tt-meta-sep">·</span>
                  <span className="tt-meta-text">
                    {mode === 'exhausted_package' ? 'Đã hoàn thành gói học' : 'Cần chọn gói học'}
                  </span>
                </>
              )}
            </div>

            <div className="tt-toolbar-right">
              {mode === 'active_package' &&
                activeEnrollment &&
                remainingSessions > 0 &&
                !requiresFirstLessonApproval && (
                  <button
                    type="button"
                    className="tt-tool-btn is-primary"
                    onClick={() => setAutoModalOpen(true)}
                  >
                    <CalendarPlus size={13} aria-hidden="true" />
                    <span>Tự xếp lịch ({remainingSessions} buổi)</span>
                  </button>
                )}

              <div className="tt-week-nav" role="group" aria-label="Chuyển tuần">
                <button
                  type="button"
                  className="tt-week-arrow"
                  disabled={weekOffset <= minWeekOffset}
                  aria-label="Tuần trước"
                  onClick={() => setWeekOffset((w) => Math.max(minWeekOffset, w - 1))}
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                </button>
                <span className="tt-week-label">{weekLabel}</span>
                <button
                  type="button"
                  className="tt-week-arrow"
                  disabled={weekOffset >= maxWeekOffset}
                  aria-label="Tuần sau"
                  onClick={() => setWeekOffset((w) => Math.min(maxWeekOffset, w + 1))}
                >
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>

              {weekOffset !== 0 && (
                <button
                  type="button"
                  className="tt-tool-btn"
                  onClick={() => setWeekOffset(0)}
                >
                  Tuần này
                </button>
              )}

              {activeTeacher && (
                <button
                  type="button"
                  className="tt-tool-btn"
                  disabled={matchReasonBusy}
                  onClick={async () => {
                    if (matchReason?.teacherId === activeTeacher.id) {
                      setMatchReason(null);
                      return;
                    }
                    setMatchReasonBusy(true);
                    let res = await apiJson<{
                      summary: string;
                      result?: { highlights?: string[] };
                    }>('/api/v1/ai/matching-explanation', {
                      method: 'POST',
                      body: JSON.stringify({ teacherId: activeTeacher.id }),
                    });
                    if (!res.ok && res.status === 403) {
                      await apiJson('/api/v1/students/me', {
                        method: 'PATCH',
                        body: JSON.stringify({
                          consents: { dataPrivacyAccepted: true, aiProcessingAccepted: true },
                        }),
                      });
                      res = await apiJson<{
                        summary: string;
                        result?: { highlights?: string[] };
                      }>('/api/v1/ai/matching-explanation', {
                        method: 'POST',
                        body: JSON.stringify({ teacherId: activeTeacher.id }),
                      });
                    }
                    setMatchReasonBusy(false);
                    if (!res.ok) {
                      pushToast({
                        tone: 'danger',
                        title: 'Chưa xem được giải thích ghép đôi',
                        description: res.message,
                      });
                      return;
                    }
                    setMatchReason({
                      teacherId: activeTeacher.id,
                      summary: res.data.summary,
                      highlights: Array.isArray(res.data.result?.highlights)
                        ? res.data.result.highlights
                        : [],
                    });
                  }}
                >
                  <span>{matchReasonBusy ? 'Đang xem...' : 'Vì sao hợp?'}</span>
                </button>
              )}

              <button
                type="button"
                className="tt-tool-btn"
                onClick={() => setHistoryOpen(true)}
              >
                <History size={13} aria-hidden="true" />
                <span>Lịch sử ({completedSessions.length})</span>
              </button>

              <Link to="/student/billing" className="tt-tool-btn">
                Gói học
              </Link>
            </div>
          </header>

          {matchReason && matchReason.teacherId === activeTeacher?.id && (
            <div className="tt-notice-strip">
              <span>
                <strong>Phù hợp với thầy/cô {activeTeacher?.name}:</strong> {matchReason.summary}
                {matchReason.highlights.length > 0
                  ? ` (${matchReason.highlights.join(' · ')})`
                  : ''}
              </span>
              <button
                type="button"
                className="tt-conflict-close"
                onClick={() => setMatchReason(null)}
              >
                Đóng
              </button>
            </div>
          )}

          {/* Slim notice only when package exhausted / trial used */}
          {(mode === 'exhausted_package' || mode === 'need_package') && (
            <div className="tt-notice-strip">
              <span>
                <strong>
                  {mode === 'exhausted_package'
                    ? 'Em đã hoàn thành hết số buổi trong gói học.'
                    : 'Em đã dùng buổi học thử miễn phí.'}
                </strong>{' '}
                Đăng ký hoặc gia hạn gói để hệ thống tự xếp thời khóa biểu mới.
              </span>
              <Link to="/student/billing">
                <Button variant="primary" size="sm">
                  {mode === 'exhausted_package' ? 'Gia hạn gói' : 'Chọn gói học'}
                </Button>
              </Link>
            </div>
          )}

          {slotState === 'error' && (
            <div className="p-4">
              <ErrorNotice
                message="Chưa tải được khung giờ của thầy/cô."
                onRetry={() => {
                  if (activeTeacher?.id) {
                    void loadTeacherSlots(activeTeacher.id, effectiveDurationMinutes, weekOffset);
                  }
                }}
              />
            </div>
          )}

          {/* Visual Weekly School Timetable: Thứ 2 -> Chủ nhật × Sáng / Chiều / Tối */}
          <div className="tt-scroll">
            <table className="tt-table">
              <thead>
                <tr>
                  <th className="tt-corner-th">Buổi</th>
                  {weekDays.map((day) => (
                    <th
                      key={day.dateKey}
                      className={cn(
                        'tt-day-th',
                        day.isToday && 'is-today',
                        day.isPast && 'is-past',
                      )}
                    >
                      <span className="tt-day-name">{day.topLabel}</span>
                      <span className="tt-day-date">{day.dateShort}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody key={weekOffset}>
                {PERIOD_ROWS.map((row) => (
                  <tr key={row.id}>
                    <td className="tt-period-td">
                      <span className="tt-period-badge">
                        <PeriodIcon period={row.id} />
                        <span className="tt-period-name">{row.label}</span>
                        <span className="tt-period-hours">{row.hours}</span>
                      </span>
                    </td>
                    {weekDays.map((day) => {
                      const myClasses = timetableSessions.filter(
                        (s) => s.dateIso === day.dateKey && s.period === row.id,
                      );
                      const cellPending = pendingRequests.filter((req) => {
                        const local = formatLocalDateTime(req.startAt, userTz);
                        return (
                          local.dateLabel === day.dateKey &&
                          classifyDayPeriod(local.timeLabel) === row.id
                        );
                      });
                      // Once a class is booked in this (day, period), hide remaining hour buttons of that period!
                      const otherClassesInPeriod = movingSession
                        ? myClasses.filter((s) => s.id !== movingSession.id)
                        : myClasses;
                      const hasBookedPeriod = otherClassesInPeriod.length > 0 || cellPending.length > 0;
                      const cellSlots =
                        !hasBookedPeriod && showSlotsOnGrid && !teacherSlotOccupied && !day.isPast
                          ? mergedSlots.filter(
                              (s) =>
                                s.dateIso === day.dateKey &&
                                s.period === row.id &&
                                s.status !== 'booked_by_you' &&
                                s.startAtUtc !== movingSession?.startAtIso,
                            )
                          : [];

                      return (
                        <td
                          key={day.dateKey}
                          className={cn(
                            'tt-cell',
                            day.isToday && 'is-today',
                            day.isPast && 'is-past',
                          )}
                        >
                          <div className="tt-cell-stack">
                            {myClasses.map((ses) => {
                              const isFresh = freshSessionIds.includes(ses.id);
                              const isMovingThis = movingSession?.id === ses.id;
                              const isCompletedClass = ses.status === 'completed';
                              const isMissedClass =
                                ses.status === 'cancelled_by_student' ||
                                ses.status === 'no_show_student';
                              return (
                                <button
                                  key={ses.id}
                                  type="button"
                                  data-session-id={ses.id}
                                  className={cn(
                                    'tt-my-class',
                                    ses.roomState?.isOpen && 'is-open',
                                    isCompletedClass && 'is-completed',
                                    isMissedClass && 'is-missed',
                                    isFresh && 'is-fresh',
                                    isMovingThis && 'is-moving',
                                  )}
                                  onClick={() => {
                                    if (isMovingThis) return;
                                    setActiveClassModal(ses);
                                    setConfirmingCancel(false);
                                  }}
                                >
                                  {isFresh && (
                                    <span className="tt-celebrate-dots" aria-hidden="true">
                                      <span className="tt-celebrate-dot" />
                                      <span className="tt-celebrate-dot" />
                                      <span className="tt-celebrate-dot" />
                                      <span className="tt-celebrate-dot" />
                                    </span>
                                  )}
                                  <span className="tt-my-class-time">{ses.timeRange}</span>
                                  <span className="tt-my-class-sub">
                                    {isMovingThis
                                      ? 'Đang chuyển giờ…'
                                      : isCompletedClass
                                        ? 'Đã học'
                                        : isMissedClass
                                          ? 'Đã nghỉ'
                                          : ses.roomState?.isOpen
                                            ? 'Vào lớp ngay'
                                            : 'Lịch của em'}
                                  </span>
                                </button>
                              );
                            })}

                            {cellPending.map((req) => {
                              const local = formatLocalDateTime(req.startAt, userTz);
                              return (
                                <button
                                  key={req._id}
                                  type="button"
                                  className="tt-pending-class"
                                  title="Bấm để huỷ yêu cầu chờ duyệt"
                                  onClick={() => void handleCancelPendingRequest(req)}
                                >
                                  {local.timeLabel} · Chờ duyệt
                                </button>
                              );
                            })}

                            {cellSlots.length > 0 && (
                              <div className="tt-chip-grid">
                                {cellSlots.map((slot) => {
                                  const open = slot.status === 'available';
                                  const shaking = shakingSlotId === slot.id;
                                  return (
                                    <button
                                      key={slot.id}
                                      type="button"
                                      className={cn(
                                        'tt-chip',
                                        !open && 'is-booked',
                                        shaking && 'is-shaking',
                                      )}
                                      title={
                                        open
                                          ? `Đặt ${slot.timeSlot} – ${slot.endTimeSlot}`
                                          : 'Giờ này đã có bạn khác học'
                                      }
                                      onClick={() => {
                                        if (!open) {
                                          triggerTakenSlotWarning(slot, day.fullLabel);
                                          return;
                                        }
                                        if (movingSession) {
                                          setPendingMoveSlot(slot);
                                        } else {
                                          openBookingModal(slot);
                                        }
                                      }}
                                    >
                                      <span>{slot.timeSlot}</span>
                                      {!open && <Lock size={10} aria-hidden="true" />}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 1-line minimal legend footer */}
          <footer className="tt-footer">
            <div className="tt-legend">
              <span className="tt-legend-item">
                <span className="tt-swatch is-open" /> Bấm giờ để đặt
              </span>
              <span className="tt-legend-item">
                <span className="tt-swatch is-mine" /> Lịch của em (bấm để đổi giờ)
              </span>
              <span className="tt-legend-item">
                <span className="tt-swatch is-completed" /> Đã học
              </span>
              <span className="tt-legend-item">
                <span className="tt-swatch is-missed" /> Đã nghỉ
              </span>
              <span className="tt-legend-item">
                <span className="tt-swatch is-booked" /> Đã có bạn học
              </span>
            </div>
            {nextMilestone && (
              <Link to="/student/class?tab=plan" className="tt-footer-link">
                Bài kế tiếp: {nextMilestone.title} →
              </Link>
            )}
          </footer>
        </section>
      )}

      {/* Modal 1: Quick Booking Confirmation */}
      <Modal
        open={Boolean(bookingSlot)}
        onClose={() => setBookingSlot(null)}
        title="Đặt buổi học 1-1"
        maxWidthClass="max-w-md"
      >
        {bookingSlot && activeTeacher && (
          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-base font-bold text-ink">
                {formatFriendlyDate(bookingSlot.dateIso)} · {bookingSlot.timeSlot} –{' '}
                {bookingSlot.endTimeSlot}
              </p>
              <p className="text-sm text-ink-secondary">
                {activeTeacher.name} · {effectiveDurationMinutes} phút
              </p>
            </div>

            {mode === 'active_package' && !requiresFirstLessonApproval && (
              <div className="tt-rhythm-toggle" role="radiogroup" aria-label="Số buổi">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!recurringWeekly}
                  className={cn('tt-rhythm-btn', !recurringWeekly && 'is-active')}
                  onClick={() => setRecurringWeekly(false)}
                >
                  1 buổi (-1)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={recurringWeekly}
                  disabled={!canBookRecurring4}
                  className={cn('tt-rhythm-btn', recurringWeekly && 'is-active')}
                  onClick={() => setRecurringWeekly(true)}
                >
                  Cố định 4 tuần (-4)
                </button>
              </div>
            )}

            <p className="text-xs text-ink-muted">
              {isTrialBooking
                ? 'Miễn phí 1 buổi học thử 1 kèm 1.'
                : requiresFirstLessonApproval
                  ? 'Lịch buổi đầu sẽ gửi thầy/cô xác nhận trước khi trừ buổi.'
                  : 'Đổi hoặc huỷ trước 12 tiếng được hoàn lại buổi.'}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-hairline">
              <Button variant="secondary" onClick={() => setBookingSlot(null)}>
                Đóng
              </Button>
              <Button
                variant="primary"
                disabled={submittingBooking}
                onClick={() => void handleConfirmBooking()}
              >
                {submittingBooking
                  ? 'Đang đặt…'
                  : isTrialBooking
                    ? 'Đặt học thử miễn phí'
                    : requiresFirstLessonApproval
                      ? 'Gửi thầy/cô duyệt'
                      : selectedCost === 4
                        ? 'Đặt 4 buổi (-4)'
                        : 'Đặt lịch (-1 buổi)'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal 2: Auto-Schedule Full Course */}
      <Modal
        open={autoModalOpen}
        onClose={() => setAutoModalOpen(false)}
        title={`Tự xếp lịch ${remainingSessions} buổi`}
        subtitle="Hệ thống tự chọn giờ trống không trùng bạn khác. Em có thể đổi giờ từng buổi trước khi học."
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-ink-secondary">Số buổi mỗi tuần</p>
            <div className="tt-rhythm-toggle" role="radiogroup" aria-label="Số buổi mỗi tuần">
              <button
                type="button"
                role="radio"
                aria-checked={autoSessionsPerWeek === 2}
                className={cn('tt-rhythm-btn', autoSessionsPerWeek === 2 && 'is-active')}
                onClick={() => setAutoSessionsPerWeek(2)}
              >
                2 buổi / tuần
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={autoSessionsPerWeek === 3}
                className={cn('tt-rhythm-btn', autoSessionsPerWeek === 3 && 'is-active')}
                onClick={() => setAutoSessionsPerWeek(3)}
              >
                3 buổi / tuần
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-ink-secondary">Ưu tiên buổi học</p>
            <div className="tt-period-toggle" role="radiogroup" aria-label="Ưu tiên buổi học">
              {(
                [
                  ['any', 'Linh hoạt'],
                  ['morning', 'Sáng'],
                  ['afternoon', 'Chiều'],
                  ['evening', 'Tối'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={autoPeriod === id}
                  className={cn('tt-rhythm-btn', autoPeriod === id && 'is-active')}
                  onClick={() => setAutoPeriod(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-hairline">
            <Button variant="secondary" onClick={() => setAutoModalOpen(false)}>
              Đóng
            </Button>
            <Button
              variant="primary"
              disabled={autoScheduling}
              onClick={() => void handleAutoScheduleCourse()}
            >
              {autoScheduling ? 'Đang xếp lịch…' : `Xếp ngay ${remainingSessions} buổi`}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal 3: Click My Booked / Past Class on Timetable */}
      <Modal
        open={Boolean(activeClassModal)}
        onClose={() => {
          setActiveClassModal(null);
          setConfirmingCancel(false);
        }}
        title={
          activeClassModal?.status === 'completed'
            ? 'Buổi học đã hoàn thành'
            : activeClassModal &&
                (activeClassModal.status === 'cancelled_by_student' ||
                  activeClassModal.status === 'no_show_student')
              ? 'Buổi học đã nghỉ'
              : 'Buổi học của em'
        }
        maxWidthClass="max-w-md"
      >
        {activeClassModal && (
          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-base font-bold text-ink">
                {formatFriendlyDate(activeClassModal.dateIso)} · {activeClassModal.timeRange}
              </p>
              <p className="text-sm text-ink-secondary">
                {activeClassModal.teacherName} · {activeClassModal.durationMinutes} phút ·{' '}
                {activeClassModal.status === 'completed'
                  ? 'Đã hoàn thành buổi học'
                  : activeClassModal.status === 'cancelled_by_student' ||
                      activeClassModal.status === 'no_show_student'
                    ? 'Đã nghỉ / Đã huỷ buổi học'
                    : activeClassModal.roomState?.isOpen
                      ? 'Phòng học đã mở'
                      : formatFriendlyCountdown(activeClassModal.startAtIso, nowMs)}
              </p>
            </div>

            {activeClassModal.status === 'completed' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline">
                <Link to="/student/progress">
                  <Button variant="primary" size="sm">
                    Xem nhận xét &amp; tiến độ
                  </Button>
                </Link>
                <Button variant="secondary" size="sm" onClick={() => setActiveClassModal(null)}>
                  Đóng
                </Button>
              </div>
            ) : activeClassModal.status === 'cancelled_by_student' ||
              activeClassModal.status === 'no_show_student' ? (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-hairline">
                <span className="text-xs text-ink-muted">
                  Buổi học này đã được ghi nhận vào chuyên cần.
                </span>
                <Button variant="secondary" size="sm" onClick={() => setActiveClassModal(null)}>
                  Đóng
                </Button>
              </div>
            ) : confirmingCancel ? (
              <div className="space-y-3 pt-2 border-t border-hairline">
                <p className="text-xs text-ink-secondary">
                  Huỷ trước 12 tiếng sẽ được hoàn lại 1 buổi vào gói học. Em chắc chắn muốn huỷ buổi này?
                </p>
                <div className="flex items-center justify-end gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setConfirmingCancel(false)}>
                    Giữ lại
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={cancellingBusy}
                    onClick={() => void handleConfirmCancel()}
                  >
                    {cancellingBusy ? 'Đang huỷ…' : 'Xác nhận huỷ'}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-hairline">
                <Link to={`/classroom/${activeClassModal.id}`}>
                  <Button
                    variant={activeClassModal.roomState?.isOpen ? 'primary' : 'secondary'}
                    size="sm"
                  >
                    <Video size={14} aria-hidden="true" />
                    <span>{activeClassModal.roomState?.isOpen ? 'Vào lớp ngay' : 'Phòng học'}</span>
                  </Button>
                </Link>
                {activeClassModal.status === 'scheduled' && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void openRescheduleModal(activeClassModal)}
                    >
                      Đổi giờ
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setConfirmingCancel(true)}
                    >
                      Huỷ buổi
                    </Button>
                  </>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void downloadSessionIcsFile(activeClassModal.id)}
                >
                  <Download size={13} aria-hidden="true" />
                  <span>Lưu lịch</span>
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Modal 4: Focused Single-Period Reschedule Picker (ONLY shows this session's period!) */}
      <Modal
        open={Boolean(rescheduleTarget)}
        onClose={() => setRescheduleTarget(null)}
        title={
          rescheduleTarget
            ? `Đổi giờ · ${periodViLabel(rescheduleTarget.period)} (${formatFriendlyDate(rescheduleTarget.dateIso)})`
            : 'Đổi giờ học'
        }
        subtitle={
          rescheduleTarget ? `Giờ hiện tại: ${rescheduleTarget.timeRange}` : undefined
        }
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          {rescheduleState === 'loading' ? (
            <LoadingSkeleton rows={1} />
          ) : rescheduleState === 'error' ? (
            <p className="text-sm text-ink-secondary">Chưa tải được giờ trống của buổi này.</p>
          ) : rescheduleSlots.length === 0 ? (
            <p className="text-sm text-ink-secondary">
              Buổi này không còn giờ trống khác. Em có thể chuyển buổi học sang ngày hoặc buổi khác nhé.
            </p>
          ) : (
            <div className="tt-resched-chips">
              {rescheduleSlots.map((slot) => {
                const open = slot.status === 'available';
                const shaking = shakingSlotId === slot.id;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    className={cn(
                      'tt-resched-chip',
                      open && selectedReschedStartAt === slot.startAtUtc && 'is-active',
                      !open && 'is-booked',
                      shaking && 'is-shaking',
                    )}
                    onClick={() => {
                      if (open) setSelectedReschedStartAt(slot.startAtUtc);
                      else triggerTakenSlotWarning(slot, formatFriendlyDate(slot.dateIso));
                    }}
                  >
                    <span>{slot.timeSlot}</span>
                    {!open && <Lock size={10} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline">
            <button
              type="button"
              className="tt-footer-link"
              onClick={() => {
                if (!rescheduleTarget) return;
                setMovingSession(rescheduleTarget);
                setRescheduleTarget(null);
              }}
            >
              Chọn ngày/buổi khác →
            </button>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setRescheduleTarget(null)}>
                Đóng
              </Button>
              <Button
                variant="primary"
                disabled={!selectedReschedStartAt || reschedulingBusy}
                onClick={() => void handleConfirmReschedule()}
              >
                {reschedulingBusy
                  ? 'Đang đổi…'
                  : selectedReschedSlot
                    ? `Đổi sang ${selectedReschedSlot.timeSlot}`
                    : 'Xác nhận'}
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Modal 4b: Confirm Moving 1 Session to Another Day/Period Directly on Timetable */}
      <Modal
        open={Boolean(movingSession && pendingMoveSlot)}
        onClose={() => setPendingMoveSlot(null)}
        title="Xác nhận đổi lịch buổi này"
        maxWidthClass="max-w-sm"
      >
        {movingSession && pendingMoveSlot && (
          <div className="space-y-4">
            <div className="space-y-1.5 text-sm">
              <p className="text-ink-muted line-through">
                {formatFriendlyDate(movingSession.dateIso)} · {movingSession.timeRange}
              </p>
              <p className="text-base font-bold text-ink">
                → {formatFriendlyDate(pendingMoveSlot.dateIso)} · {pendingMoveSlot.timeSlot} –{' '}
                {pendingMoveSlot.endTimeSlot}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-hairline">
              <Button variant="secondary" onClick={() => setPendingMoveSlot(null)}>
                Chọn lại
              </Button>
              <Button
                variant="primary"
                disabled={reschedulingBusy}
                onClick={() => void executeReschedule(movingSession, pendingMoveSlot.startAtUtc)}
              >
                {reschedulingBusy ? 'Đang đổi…' : 'Xác nhận đổi'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal 5: Compact History Modal */}
      <Modal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Lịch sử buổi học"
        maxWidthClass="max-w-lg"
      >
        <div>
          <div className="tt-modal-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={historyTab === 'completed'}
              className="tt-modal-tab"
              onClick={() => setHistoryTab('completed')}
            >
              Đã học ({completedSessions.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={historyTab === 'cancelled'}
              className="tt-modal-tab"
              onClick={() => setHistoryTab('cancelled')}
            >
              Đã huỷ ({cancelledSessions.length})
            </button>
          </div>

          {historyTab === 'completed' ? (
            completedSessions.length === 0 ? (
              <p className="text-sm text-ink-secondary py-4">Chưa có buổi đã hoàn thành.</p>
            ) : (
              completedSessions.slice(0, 12).map((ses) => (
                <div key={ses.id} className="tt-history-row">
                  <div>
                    <div className="font-semibold text-ink">
                      {formatFriendlyDate(ses.dateIso)} · {ses.timeRange}
                    </div>
                    <div className="text-xs text-ink-muted">{ses.teacherName}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    {ses.recordingUrl && (
                      <a
                        href={ses.recordingUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="tt-footer-link"
                      >
                        Xem lại ↗
                      </a>
                    )}
                    <Link
                      to="/student/progress"
                      className="tt-footer-link"
                      onClick={() => setHistoryOpen(false)}
                    >
                      Nhận xét →
                    </Link>
                  </div>
                </div>
              ))
            )
          ) : cancelledSessions.length === 0 ? (
            <p className="text-sm text-ink-secondary py-4">Chưa có buổi bị huỷ.</p>
          ) : (
            cancelledSessions.slice(0, 12).map((ses) => (
              <div key={ses.id} className="tt-history-row">
                <div>
                  <div className="font-semibold text-ink">
                    {formatFriendlyDate(ses.dateIso)} · {ses.timeRange}
                  </div>
                  <div className="text-xs text-ink-muted">{ses.teacherName}</div>
                </div>
                <span className="text-xs text-ink-muted">Đã huỷ</span>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}
