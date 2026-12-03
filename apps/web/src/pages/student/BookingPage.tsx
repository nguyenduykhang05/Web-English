import { SectionBanner } from '@/components/ui/SectionBanner';
import { WorkspaceEmpty } from '@/components/ui/Workspace';
import { BookingTimePicker } from '@/components/ui/BookingOverview';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import {
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  Globe,
  LayoutGrid,
  List,
  Lock,
  Repeat,
  Search,
  Sparkles,
  Star,
  UserCheck,
  Video,
} from 'lucide-react';
const TEACHERS: TeacherProfile[] = [];
import {
  apiJson,
  computeSessionRoomState,
  downloadSessionIcsFile,
  ensureSessionAccessToken,
  getAccessToken,
  getStoredAuthUser,
  type ApiEnrollmentDto,
  type ApiLedgerResponse,
  type ApiMatchedTeacherDto,
  type ApiSessionDto,
  type ApiSlotDto,
  type ApiTeacherDto,
  type SessionRoomWindowState,
} from '@/lib/apiClient';
import { cn, computeLedgerBalance, formatLocalDateTime } from '@/lib/utils';
import { usePlatformStore } from '@/stores/usePlatformStore';
import { LessonContinuityPanel } from '@/components/continuity/LessonContinuityPanel';
import { useUIStore } from '@/stores/useUIStore';
import type { TeacherProfile } from '@/types/domain';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Panel } from '@/components/ui/Panel';
import { EmptyState, ErrorNotice, LoadingSkeleton } from '@/components/ui/States';

type TutorFilter = 'all' | 'ielts' | 'communication' | 'pronunciation' | 'native' | 'bilingual';

const FILTER_OPTIONS: { id: TutorFilter; labelVi: string; labelEn: string }[] = [
  { id: 'all', labelVi: 'Tất cả', labelEn: 'All' },
  { id: 'ielts', labelVi: 'IELTS', labelEn: 'IELTS' },
  { id: 'communication', labelVi: 'Giao tiếp & Công sở', labelEn: 'Communication' },
  { id: 'pronunciation', labelVi: 'Phát âm IPA', labelEn: 'Pronunciation' },
  { id: 'native', labelVi: 'Dạy bằng tiếng Anh', labelEn: 'English speaking' },
  { id: 'bilingual', labelVi: 'Hỗ trợ tiếng Việt', labelEn: 'Vietnamese support' },
];

interface BookingTeacher extends TeacherProfile {
  isLiveApi?: boolean;
  maxStudents?: number;
  activeStudentsCount?: number;
  isAvailableForPairing?: boolean;
  isPairedWithViewer?: boolean;
  occupancyStatus?: 'available' | 'paired_with_you' | 'occupied';
}

interface BookingSlotView {
  id: string;
  dateIso: string;
  dateLabel: string;
  timeSlot: string;
  endTimeSlot: string;
  teacherLocalLabel?: string;
  teacherTimezone?: string;
  studentTimezone?: string;
  startAtUtc?: string;
}

interface ScheduledSessionView {
  id: string;
  teacherId?: string;
  title: string;
  startAtIso?: string;
  endAtIso?: string;
  roomCode?: string;
  teacherJoinedAt?: string;
  studentJoinedAt?: string;
  roomState?: SessionRoomWindowState;
  dateIso?: string;
  dateLabel: string;
  timeRange: string;
  teacherName: string;
  durationMinutes?: number;
  rescheduleCount?: number;
  status: string;
  isLiveApi?: boolean;
}

type ScheduleFilter = 'upcoming' | 'completed' | 'cancelled' | 'all';
type BookingPageView = 'both' | 'schedule' | 'book' | 'continuity';

function mapApiTeacher(t: ApiTeacherDto, matched?: ApiMatchedTeacherDto): BookingTeacher {
  const parts = t.fullName.trim().split(/\s+/);
  const initials =
    parts
      .slice(-2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'TC';
  const status = t.occupancyStatus ?? matched?.occupancyStatus ?? 'available';
  const isAvailable =
    t.isAvailableForPairing ?? matched?.isAvailableForPairing ?? status !== 'occupied';
  const isPaired =
    t.isPairedWithViewer ?? matched?.isPairedWithViewer ?? status === 'paired_with_you';
  return {
    id: t.userId,
    name: t.fullName,
    title: matched?.reasons?.length
      ? matched.reasons.slice(0, 2).join(' · ')
      : t.specialties.map((s) => s.toUpperCase()).join(' · ') || 'English 1-1 Coach',
    avatarInitials: initials,
    sourceTimezone: t.timezone,
    tier: 'unspecified',
    rating: t.ratingAvg,
    reviewsCount: t.reviewsCount,
    lessonsCompleted: t.completedSessions ?? 0,
    cefrFocus: t.cefrLevels,
    specialties: t.specialties,
    languages: t.languages ?? [],
    matchScore: matched?.score ?? 0,
    bio: t.bio,
    ratePerSessionVnd: 0,
    weeklyHoursPreview: [],
    availableSlots: [],
    isLiveApi: true,
    maxStudents: t.maxStudents,
    activeStudentsCount: t.activeStudentsCount,
    isAvailableForPairing: isAvailable,
    isPairedWithViewer: isPaired,
    occupancyStatus: status,
  };
}

export default function BookingPage() {
  const { lang, pushToast } = useUIStore();
  const { ledger, sessions, settings, bookSlot, cancelSession, rescheduleSession } =
    usePlatformStore();

  const hasToken = Boolean(getAccessToken());
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<TutorFilter>('all');
  const [liveTeachers, setLiveTeachers] = useState<BookingTeacher[] | null>(null);

  const slotRequest = useRef(0);
  const [slotState, setSlotState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [scheduleState, setScheduleState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [liveSlots, setLiveSlots] = useState<BookingSlotView[]>([]);
  const [teacherSlotOccupied, setTeacherSlotOccupied] = useState(false);
  const [liveEnrollments, setLiveEnrollments] = useState<ApiEnrollmentDto[]>([]);
  const [liveBalance, setLiveBalance] = useState<number | null>(null);
  const [liveSessions, setLiveSessions] = useState<ScheduledSessionView[] | null>(null);
  const [scheduleFilter, setScheduleFilter] = useState<ScheduleFilter>('upcoming');
  const [scheduleViewMode, setScheduleViewMode] = useState<'calendar' | 'list'>('calendar');
  const [viewParams, setViewParams] = useSearchParams();
  const pageView: BookingPageView = ['book', 'continuity'].includes(viewParams.get('view') ?? '')
    ? (viewParams.get('view') as BookingPageView)
    : 'schedule';
  const setPageView = (view: BookingPageView) => setViewParams({ view });
  const [bookAsTrial, setBookAsTrial] = useState(false);
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<ScheduledSessionView | null>(null);
  const rescheduleRequest = useRef(0);
  const [rescheduleState, setRescheduleState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [teacherLoadFailed, setTeacherLoadFailed] = useState(false);
  const [rescheduleSlots, setRescheduleSlots] = useState<BookingSlotView[]>([]);
  const [selectedReschedStartAt, setSelectedReschedStartAt] = useState('');
  const [reschedReason, setReschedReason] = useState('');
  const [rescheduling, setRescheduling] = useState(false);

  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [recurringWeekly, setRecurringWeekly] = useState(false);
  const [, setNowTick] = useState(() => Date.now());

  const userTz = getStoredAuthUser()?.timezone ?? 'Asia/Ho_Chi_Minh';

  const loadStudentBookingContext = useCallback(async () => {
    const token = getAccessToken() ?? (await ensureSessionAccessToken('student'));
    if (!token) {
      setScheduleState('error');
      setTeacherLoadFailed(true);
      return null;
    }
    const [teachersRes, matchedRes, enrRes, ledgerRes, sesRes] = await Promise.all([
      apiJson<{ items: ApiTeacherDto[] }>('/api/v1/teachers'),
      apiJson<ApiMatchedTeacherDto[]>('/api/v1/enrollments/match-teachers'),
      apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
      apiJson<ApiLedgerResponse>('/api/v1/ledger/me'),
      apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=50'),
    ]);

    const teacherNameById = new Map<string, string>();
    const matchMap = new Map(
      (matchedRes.ok ? matchedRes.data : []).map((m) => [m.teacherUserId, m]),
    );

    setTeacherLoadFailed(!teachersRes.ok);
    if (teachersRes.ok) {
      for (const t of teachersRes.data.items) {
        teacherNameById.set(t.userId, t.fullName);
      }
      const rankOrder = { paired_with_you: 0, available: 1, occupied: 2 } as const;
      const mapped = teachersRes.data.items
        .map((t) => mapApiTeacher(t, matchMap.get(t.userId)))
        .sort((a, b) => {
          const ra = rankOrder[a.occupancyStatus ?? 'available'];
          const rb = rankOrder[b.occupancyStatus ?? 'available'];
          if (ra !== rb) return ra - rb;
          return b.matchScore - a.matchScore;
        });
      setLiveTeachers(mapped);
      setSelectedTeacherId((prev) => {
        if (mapped.some((t) => t.id === prev)) return prev;
        const preferred =
          mapped.find((t) => t.isPairedWithViewer) ??
          mapped.find((t) => t.isAvailableForPairing !== false) ??
          mapped[0];
        return preferred?.id ?? '';
      });
    } else {
      setLiveTeachers([]);
    }
    if (enrRes.ok) {
      setLiveEnrollments(enrRes.data);
    }
    if (ledgerRes.ok) {
      setLiveBalance(ledgerRes.data.balance);
    }
    setScheduleState(sesRes.ok ? 'ready' : 'error');
    if (sesRes.ok) {
      const tz = getStoredAuthUser()?.timezone ?? 'Asia/Ho_Chi_Minh';
      setLiveSessions(
        sesRes.data.items.map((s) => {
          const localStart = formatLocalDateTime(s.startAt, s.studentTimezone ?? tz);
          const localEnd = formatLocalDateTime(s.endAt, s.studentTimezone ?? tz);
          return {
            id: s.id,
            teacherId: s.teacherId,
            title: s.title,
            startAtIso: s.startAt,
            endAtIso: s.endAt,
            roomCode: s.roomCode,
            teacherJoinedAt: s.teacherJoinedAt,
            studentJoinedAt: s.studentJoinedAt,
            roomState: computeSessionRoomState(s),
            dateIso: localStart.dateLabel,
            dateLabel: localStart.dateLabel,
            timeRange: `${localStart.timeLabel} – ${localEnd.timeLabel} (${s.durationMinutes}p)`,
            teacherName: s.teacherName ?? teacherNameById.get(s.teacherId) ?? s.teacherId,
            durationMinutes: s.durationMinutes,
            rescheduleCount: s.rescheduleCount,
            status: s.status,
            isLiveApi: true,
          };
        }),
      );
    }
    return token;
  }, []);

  useEffect(() => {
    let cancelled = false;
    let socket: Socket | null = null;
    const init = async () => {
      const token = await loadStudentBookingContext();
      if (cancelled || !token) return;
      socket = io('/', { auth: { token }, transports: ['websocket', 'polling'] });
      const handleSync = () => void loadStudentBookingContext();
      socket.on('classroom:session:updated', handleSync);
      socket.on('classroom:presence-changed', handleSync);
      socket.on('classroom:room-opened', handleSync);
      socket.on('teachers:availability-updated', handleSync);
      socket.on('booking:availability-changed', handleSync);
    };
    void init();
    const timer = window.setInterval(() => setNowTick(Date.now()), 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      socket?.disconnect();
    };
  }, [loadStudentBookingContext]);
  useEffect(() => {
    const sync = () => void loadStudentBookingContext();
    window.addEventListener('learning-updated', sync);
    return () => window.removeEventListener('learning-updated', sync);
  }, [loadStudentBookingContext]);

  const balance = hasToken ? (liveBalance ?? 0) : computeLedgerBalance(ledger);
  const sourceTeachers = useMemo<BookingTeacher[]>(
    () => (hasToken ? (liveTeachers ?? []) : TEACHERS),
    [hasToken, liveTeachers],
  );

  const filteredTeachers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sourceTeachers.filter((t) => {
      const matchesFilter =
        filter === 'all' ||
        (filter === 'native' && t.languages.includes('English')) ||
        (filter === 'bilingual' && t.languages.includes('Vietnamese')) ||
        (filter === 'ielts' &&
          (t.specialties.some((s) => /ielts/i.test(s)) || /ielts/i.test(t.title))) ||
        (filter === 'communication' &&
          t.specialties.some((s) =>
            /giao tiếp|speaking|công sở|nói|phỏng vấn|communication|business/i.test(s),
          )) ||
        (filter === 'pronunciation' && t.specialties.some((s) => /phát âm|ngữ âm|ipa/i.test(s)));

      if (!matchesFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.specialties.some((sp) => sp.toLowerCase().includes(q)) ||
        t.title.toLowerCase().includes(q)
      );
    });
  }, [query, filter, sourceTeachers]);

  const activePaidEnrollments = useMemo(
    () => liveEnrollments.filter((e) => e.status === 'active'),
    [liveEnrollments],
  );
  const assignedEnrollment = activePaidEnrollments.find((e) => e.teacherId);
  const assignedTeacherForCourse = useMemo(() => {
    if (!assignedEnrollment?.teacherId) return null;
    return sourceTeachers.find((t) => t.id === assignedEnrollment.teacherId) ?? null;
  }, [assignedEnrollment, sourceTeachers]);

  const activeTeacher =
    assignedTeacherForCourse ??
    filteredTeachers.find((t) => t.id === selectedTeacherId) ??
    filteredTeachers[0];

  useEffect(() => {
    if (assignedTeacherForCourse && selectedTeacherId !== assignedTeacherForCourse.id) {
      setSelectedTeacherId(assignedTeacherForCourse.id);
    }
  }, [assignedTeacherForCourse, selectedTeacherId]);
  const enrollmentForActiveTeacher = useMemo(
    () =>
      activePaidEnrollments.find(
        (e) =>
          e.teacherId === activeTeacher?.id && e.remainingSessions >= (recurringWeekly ? 4 : 1),
      ),
    [activePaidEnrollments, activeTeacher?.id, recurringWeekly],
  );
  const anyEnrollmentForActiveTeacher = useMemo(
    () => activePaidEnrollments.find((e) => e.teacherId === activeTeacher?.id),
    [activePaidEnrollments, activeTeacher?.id],
  );
  const effectiveDurationMinutes = bookAsTrial
    ? 25
    : (anyEnrollmentForActiveTeacher?.durationMinutes ?? 45);

  const loadTeacherLiveSlots = useCallback(async (teacherId: string, duration = 45) => {
    const request = ++slotRequest.current;
    setSlotState('loading');
    setLiveSlots([]);
    const res = await apiJson<{
      teacherOccupied?: boolean;
      slots: ApiSlotDto[];
    }>(
      `/api/v1/sessions/available-slots?teacherId=${encodeURIComponent(teacherId)}&days=7&durationMinutes=${duration}`,
    );
    if (request !== slotRequest.current) return;
    setSlotState(res.ok ? 'ready' : 'error');
    if (res.ok) {
      setTeacherSlotOccupied(Boolean(res.data.teacherOccupied));
      const mapped: BookingSlotView[] = res.data.slots.map((s) => {
        const endLocal = formatLocalDateTime(s.endAt, s.studentTimezone);
        return {
          id: s.startAt,
          dateIso: s.studentLocalLabel.slice(0, 10),
          dateLabel: s.studentLocalLabel.slice(0, 10),
          timeSlot: s.studentLocalLabel.slice(11, 16),
          endTimeSlot: endLocal.timeLabel,
          teacherLocalLabel: s.teacherLocalLabel,
          teacherTimezone: s.teacherTimezone,
          studentTimezone: s.studentTimezone,
          startAtUtc: s.startAt,
        };
      });
      setLiveSlots(mapped);
      if (mapped.length > 0) {
        setSelectedSlotId((previous) =>
          mapped.some((slot) => slot.id === previous) ? previous : mapped[0].id,
        );
      }
    } else {
      setTeacherSlotOccupied(false);
      setLiveSlots([]);
    }
  }, []);

  const openRescheduleModal = async (ses: ScheduledSessionView) => {
    const request = ++rescheduleRequest.current;
    setRescheduleState('loading');
    setReschedReason('');
    setRescheduleTarget(ses);
    setRescheduleSlots([]);
    setSelectedReschedStartAt('');
    if (!ses.isLiveApi) {
      const matchedTeacher = TEACHERS.find((t) => t.id === ses.teacherId) ?? TEACHERS[0];
      const previewSlots: BookingSlotView[] = (matchedTeacher?.availableSlots ?? []).map(
        (slot) => ({
          id: slot.id,
          dateIso: slot.dateIso,
          dateLabel: slot.dateLabel,
          timeSlot: slot.timeSlot,
          endTimeSlot: slot.endTimeSlot,
          studentTimezone: 'Asia/Ho_Chi_Minh',
          startAtUtc: slot.id,
        }),
      );
      setRescheduleSlots(previewSlots);
      setRescheduleState('ready');
      return;
    }
    if (!ses.teacherId) {
      setRescheduleState('error');
      return;
    }
    const res = await apiJson<{ slots: ApiSlotDto[] }>(
      `/api/v1/sessions/available-slots?teacherId=${encodeURIComponent(ses.teacherId)}&days=14&durationMinutes=${ses.durationMinutes ?? 45}`,
    );
    if (request !== rescheduleRequest.current) return;
    setRescheduleState(res.ok ? 'ready' : 'error');
    if (res.ok) {
      const mapped: BookingSlotView[] = res.data.slots.map((s) => ({
        id: s.startAt,
        dateIso: s.studentLocalLabel.slice(0, 10),
        dateLabel: s.studentLocalLabel.slice(0, 10),
        timeSlot: s.studentLocalLabel.slice(11, 16),
        endTimeSlot: formatLocalDateTime(s.endAt, s.studentTimezone).timeLabel,
        teacherLocalLabel: s.teacherLocalLabel,
        teacherTimezone: s.teacherTimezone,
        studentTimezone: s.studentTimezone,
        startAtUtc: s.startAt,
      }));
      setRescheduleSlots(mapped);
    }
  };

  const handleConfirmReschedule = async () => {
    if (!rescheduleTarget || !selectedReschedStartAt) return;
    if (!rescheduleTarget.isLiveApi) {
      const chosenSlot = rescheduleSlots.find((s) => s.startAtUtc === selectedReschedStartAt);
      if (chosenSlot) {
        rescheduleSession(
          rescheduleTarget.id,
          chosenSlot.dateLabel,
          `${chosenSlot.timeSlot} – ${chosenSlot.endTimeSlot}`,
        );
        pushToast({
          tone: 'success',
          title: 'Đã đổi lịch buổi học 1-1 thành công',
          description: `Chuyển sang ${chosenSlot.dateLabel} · ${chosenSlot.timeSlot} GMT+7`,
        });
      }
      setRescheduleTarget(null);
      return;
    }
    setRescheduling(true);
    const res = await apiJson(`/api/v1/sessions/${rescheduleTarget.id}/reschedule`, {
      method: 'POST',
      body: JSON.stringify({
        newStartAt: selectedReschedStartAt,
        reason: reschedReason.trim() || undefined,
      }),
    });
    setRescheduling(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Không thể đổi lịch', description: res.message });
      return;
    }
    pushToast({ tone: 'success', title: 'Đã đổi lịch buổi học 1-1 thành công' });
    setRescheduleTarget(null);
    await loadStudentBookingContext();
    if (activeTeacher?.isLiveApi) {
      await loadTeacherLiveSlots(activeTeacher.id, effectiveDurationMinutes);
    }
  };

  useEffect(() => {
    if (activeTeacher?.isLiveApi) {
      void loadTeacherLiveSlots(activeTeacher.id, effectiveDurationMinutes);
    }
  }, [activeTeacher?.id, activeTeacher?.isLiveApi, effectiveDurationMinutes, loadTeacherLiveSlots]);

  const displayedSlots: BookingSlotView[] = activeTeacher?.isLiveApi
    ? liveSlots
    : (activeTeacher?.availableSlots ?? []);

  const activeSlot = displayedSlots.find((s) => s.id === selectedSlotId) ?? displayedSlots[0];

  const activeTeacherOccupied =
    Boolean(activeTeacher) &&
    (activeTeacher.isAvailableForPairing === false ||
      activeTeacher.occupancyStatus === 'occupied' ||
      teacherSlotOccupied);

  const handleConfirmBooking = async () => {
    if (!activeTeacher || !activeSlot) return false;

    if (activeTeacher.isLiveApi) {
      if (!activeSlot.startAtUtc) return false;
      if (activeTeacherOccupied) {
        pushToast({
          tone: 'danger',
          title: 'Giảng viên đã kín lịch 1-1',
          description:
            'Mỗi giảng viên chỉ kèm 1 học viên. Vui lòng chọn giảng viên đang còn trống.',
        });
        return false;
      }

      if (!bookAsTrial && !enrollmentForActiveTeacher) {
        pushToast({
          tone: 'danger',
          title: 'Chưa có gói học 1-1 với giảng viên này',
          description:
            activePaidEnrollments.length > 0
              ? 'Gói học của bạn đang ghép với giảng viên khác. Hãy đặt với đúng giảng viên của gói hoặc bật Học thử (nếu còn).'
              : 'Hãy bật "Đặt buổi học thử miễn phí" hoặc chọn khóa & đăng ký giảng viên này ở mục Học phí.',
        });
        return false;
      }

      setSubmittingBooking(true);
      const res = await apiJson<{ sessions: ApiSessionDto[] }>('/api/v1/sessions', {
        method: 'POST',
        body: JSON.stringify({
          teacherId: activeTeacher.id,
          enrollmentId: bookAsTrial ? undefined : enrollmentForActiveTeacher?.id,
          startAt: activeSlot.startAtUtc,
          durationMinutes: effectiveDurationMinutes,
          isTrial: bookAsTrial,
          recurringCount: !bookAsTrial && recurringWeekly ? 4 : 1,
        }),
      });
      setSubmittingBooking(false);

      if (!res.ok) {
        pushToast({
          tone: 'danger',
          title: 'Không thể giữ lịch học',
          description: res.message,
        });
        await Promise.all([
          loadStudentBookingContext(),
          loadTeacherLiveSlots(activeTeacher.id, effectiveDurationMinutes),
        ]);
        return false;
      }

      pushToast({
        tone: 'success',
        title: `Đã đặt thành công ${res.data.sessions.length} buổi học 1-1`,
        description: `${activeSlot.dateLabel} · ${activeSlot.timeSlot} với ${activeTeacher.name}`,
      });
      await Promise.all([
        loadStudentBookingContext(),
        loadTeacherLiveSlots(activeTeacher.id, effectiveDurationMinutes),
      ]);
      return true;
    }

    const ok = bookSlot(activeTeacher, activeSlot.id, recurringWeekly);
    if (!ok) {
      pushToast({
        tone: 'danger',
        title: lang === 'vi' ? 'Không đủ số buổi trong sổ cái' : 'Insufficient session balance',
      });
      return false;
    }
    pushToast({
      tone: 'success',
      title:
        lang === 'vi' ? 'Đã đặt lịch 1-1 thành công (-1 buổi)' : 'Booked 1-on-1 slot (-1 session)',
      description: `${activeSlot.dateLabel} · ${activeSlot.timeSlot} GMT+7 · ${activeTeacher.name}`,
    });
    return true;
  };

  const rawStudentSessions: ScheduledSessionView[] = hasToken
    ? (liveSessions ?? [])
    : (liveSessions ??
      sessions.map((s) => ({
        id: s.id,
        teacherId: s.teacherId,
        title: s.title,
        roomCode: s.roomCode,
        dateIso: s.dateLabel,
        dateLabel: s.dateLabel,
        timeRange: s.timeRange,
        teacherName: s.teacherName,
        rescheduleCount: 0,
        status: s.status,
        isLiveApi: false,
      })));

  const allStudentSessions: ScheduledSessionView[] = rawStudentSessions.map((ses) => ({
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

  const isUpcomingStatus = (st: string) => st === 'scheduled' || st === 'in_progress';
  const isCancelledStatus = (st: string) =>
    st === 'cancelled' || st.startsWith('cancelled_by_') || st === 'late_cancel' || st.startsWith('no_show');

  const upcomingSessions = allStudentSessions
    .filter((s) => isUpcomingStatus(s.status))
    .filter((s) => !s.endAtIso || Date.parse(s.endAtIso) > Date.now() || s.status === 'in_progress')
    .sort(
      (a, b) =>
        Number(Boolean(b.roomState?.isOpen)) - Number(Boolean(a.roomState?.isOpen)) ||
        (a.startAtIso ?? a.dateIso ?? '').localeCompare(b.startAtIso ?? b.dateIso ?? ''),
    );
  const openReadySession = upcomingSessions.find((s) => s.roomState?.isOpen);
  const completedSessions = allStudentSessions.filter((s) => s.status === 'completed');
  const cancelledSessions = allStudentSessions.filter((s) => isCancelledStatus(s.status));

  const filteredScheduleSessions =
    scheduleFilter === 'upcoming'
      ? upcomingSessions
      : scheduleFilter === 'completed'
        ? completedSessions
        : scheduleFilter === 'cancelled'
          ? cancelledSessions
          : allStudentSessions;

  const weekDays = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(now.getTime() + i * 86_400_000);
      const dateKey = formatLocalDateTime(d.toISOString(), userTz).dateLabel;
      const weekdayLabel = new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en-US', {
        timeZone: userTz,
        weekday: 'short',
      }).format(d);
      const shortDate = new Intl.DateTimeFormat('vi-VN', {
        timeZone: userTz,
        day: '2-digit',
        month: '2-digit',
      }).format(d);
      return {
        dateKey,
        label: i === 0 ? `Hôm nay (${shortDate})` : `${weekdayLabel} ${shortDate}`,
      };
    });
  }, [lang, userTz]);

  return (
    <div className="space-y-6 booking-page">
      <div className="learning-stack">
        {(scheduleState === 'error' ||
          teacherLoadFailed ||
          (pageView === 'book' && slotState === 'error')) && (
          <ErrorNotice
            message="Chưa tải được dữ liệu lịch học hoặc giáo viên. Vui lòng thử lại."
            onRetry={() => void loadStudentBookingContext()}
          />
        )}
        {scheduleState === 'loading' && <LoadingSkeleton rows={2} />}
        <SectionBanner kind="schedule">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-ink">
                {lang === 'vi' ? 'Lịch học' : '1-on-1 Schedule & Booking'}
              </h1>
              <p className="text-sm text-ink-secondary mt-0.5">
                {lang === 'vi'
                  ? `Múi giờ: ${userTz}`
                  : `View your weekly timetable, session history, and book new teachers in ${userTz}.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex p-1 rounded-full bg-subtle border border-hairline gap-1">
                {[
                  { id: 'schedule' as const, label: `Lịch học (${upcomingSessions.length})` },
                  { id: 'book' as const, label: 'Đặt lịch' },
                  { id: 'continuity' as const, label: 'Học dài hạn' },
                ].map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setPageView(v.id)}
                    className={cn(
                      'px-3 py-1 rounded-full text-xs font-semibold cursor-pointer ui-transition',
                      pageView === v.id
                        ? 'bg-accent text-white shadow-xs'
                        : 'text-ink-muted hover:text-ink',
                    )}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <Badge tone="neutral" className="font-mono">
                Còn {balance} buổi
              </Badge>
              <Badge tone="confirmed" className="font-mono">
                Huỷ trước {settings.cancelFreeHours}h
              </Badge>
            </div>
          </div>
        </SectionBanner>

        {/* Reference IELTS Fighter LMS Style: Khóa học của tôi Overview Card */}
        {hasToken && assignedEnrollment && (
          <details className="workspace-disclosure">
            <summary>Gói học đang dùng</summary>
            <div className="rounded-2xl border border-hairline bg-surface p-4 sm:p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="px-2.5 py-1 rounded-md bg-accent-soft text-accent font-mono text-xs font-bold"></span>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-ink">
                      {assignedEnrollment?.packageName ?? 'Gói học đã đăng ký'}
                    </h3>
                    <p className="text-xs text-ink-muted">
                      Trực tuyến 1 kèm 1 · Giảng viên cố định trọn khóa:{' '}
                      {assignedTeacherForCourse?.name ?? 'Chưa phân công giáo viên'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="completed" className="px-2.5 py-1 text-xs font-semibold">
                    ● Đang học
                  </Badge>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-2.5 rounded-xl bg-subtle border border-hairline">
                  <span className="text-ink-muted block text-[11px]">Giảng viên phụ trách:</span>
                  <span className="font-bold text-ink truncate block">
                    {assignedTeacherForCourse?.name ?? 'Chưa phân công giáo viên'}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-subtle border border-hairline">
                  <span className="text-ink-muted block text-[11px]">Tiến độ lớp học:</span>
                  <span className="font-bold text-ink">
                    {completedSessions.length} / {completedSessions.length + (balance ?? 0)} buổi
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-subtle border border-hairline">
                  <span className="text-ink-muted block text-[11px]">Sổ cái còn:</span>
                  <span className="font-bold text-accent font-mono">{balance ?? 0} buổi</span>
                </div>
                <div className="p-2.5 rounded-xl bg-subtle border border-hairline">
                  <span className="text-ink-muted block text-[11px]">Tỷ lệ chuyên cần:</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                    {completedSessions.length +
                      allStudentSessions.filter((session) => session.status === 'no_show_student')
                        .length >
                    0
                      ? Math.round(
                          (completedSessions.length /
                            (completedSessions.length +
                              allStudentSessions.filter(
                                (session) => session.status === 'no_show_student',
                              ).length)) *
                            100,
                        ) + '%'
                      : 'Chưa có dữ liệu'}
                  </span>
                </div>
              </div>
            </div>
          </details>
        )}

        {/* Section 1: My 1-on-1 Schedule (Weekly Timetable + Session History) */}
        {pageView === 'continuity' && <LessonContinuityPanel />}
        {(pageView === 'schedule' || pageView === 'both') && (
          <Panel className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-ink flex items-center gap-2">
                  <CalendarDays className="h-4 w-4 text-accent" aria-hidden="true" />
                  <span>{lang === 'vi' ? 'Lịch của tôi' : 'My 1-on-1 Timetable'}</span>
                </h2>
                <p className="text-xs text-ink-muted mt-0.5"></p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* View Switcher: Calendar vs List (IELTS Fighter Style) */}
                <div className="flex items-center gap-1 bg-subtle p-0.5 rounded-lg border border-hairline">
                  <button
                    type="button"
                    onClick={() => setScheduleViewMode('calendar')}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer ui-transition',
                      scheduleViewMode === 'calendar'
                        ? 'bg-surface text-ink shadow-xs border border-hairline font-bold'
                        : 'text-ink-muted hover:text-ink',
                    )}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span>{lang === 'vi' ? 'Lịch' : 'Calendar'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleViewMode('list')}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer ui-transition',
                      scheduleViewMode === 'list'
                        ? 'bg-surface text-ink shadow-xs border border-hairline font-bold'
                        : 'text-ink-muted hover:text-ink',
                    )}
                  >
                    <List className="h-3.5 w-3.5" />
                    <span>{lang === 'vi' ? 'Danh sách' : 'List'}</span>
                  </button>
                </div>

                {scheduleViewMode === 'list' && (
                  <div
                    className="flex flex-wrap gap-1.5"
                    role="group"
                    aria-label="Lọc trạng thái buổi học"
                  >
                    {(
                      [
                        { id: 'upcoming', label: `Sắp tới (${upcomingSessions.length})` },
                        { id: 'completed', label: `Đã học (${completedSessions.length})` },
                        { id: 'cancelled', label: `Đã huỷ (${cancelledSessions.length})` },
                        { id: 'all', label: `Tất cả (${allStudentSessions.length})` },
                      ] as { id: ScheduleFilter; label: string }[]
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        aria-pressed={scheduleFilter === tab.id}
                        onClick={() => setScheduleFilter(tab.id)}
                        className={cn(
                          'px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer ui-transition',
                          scheduleFilter === tab.id
                            ? 'bg-accent-soft border-accent-border text-accent font-semibold'
                            : 'bg-subtle border-hairline text-ink-secondary hover:text-ink',
                        )}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Live Open Classroom Callout ONLY when session time has arrived and room is actively open */}
            {openReadySession && openReadySession.roomState?.isOpen && (
              <section
                aria-label="Buổi học đã mở"
                className="rounded-2xl border-2 border-emerald-500/80 bg-gradient-to-r from-emerald-500/15 via-teal-500/10 to-surface p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-xs font-bold">
                      <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                      <span>
                        {openReadySession.status === 'in_progress'
                          ? 'Buổi học đang diễn ra'
                          : 'Phòng học đã mở'}
                      </span>
                    </span>
                    {openReadySession.roomCode && (
                      <span className="font-mono text-xs text-ink-muted">
                        Mã phòng: {openReadySession.roomCode}
                      </span>
                    )}
                  </div>
                  <p className="text-base font-extrabold text-ink truncate">
                    {openReadySession.title}
                  </p>
                  {openReadySession.teacherJoinedAt && <p role="status">Giáo viên đã vào lớp</p>}
                  <p className="text-xs text-ink-secondary font-mono">
                    {openReadySession.dateLabel} · {openReadySession.timeRange} · Giảng viên:{' '}
                    <span className="font-semibold text-ink">{openReadySession.teacherName}</span>
                  </p>
                </div>
                <Link to={`/classroom/${openReadySession.id}`} className="workspace-button">
                  <Video className="h-4 w-4" aria-hidden="true" />
                  <span>Vào phòng học</span>
                </Link>
              </section>
            )}

            {/* 7-Day Calendar Grid (IELTS Fighter Timetable style) */}
            {scheduleViewMode === 'calendar' &&
              upcomingSessions.length === 0 &&
              scheduleState !== 'loading' && (
                <WorkspaceEmpty title="Chưa có lịch học" to="?view=book" action="Đặt lịch" />
              )}
            {scheduleViewMode === 'calendar' && upcomingSessions.length > 0 && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                  {weekDays.map((day, idx) => {
                    const daySessions = upcomingSessions.filter((s) => s.dateIso === day.dateKey);
                    return (
                      <div
                        key={day.dateKey}
                        className={cn(
                          'rounded-[var(--radius-md)] border p-2.5 min-h-[110px] flex flex-col gap-1.5',
                          idx === 0
                            ? 'border-accent/40 bg-accent-soft/20'
                            : 'border-hairline bg-subtle/30',
                        )}
                      >
                        <div className="flex items-center justify-between border-b border-hairline/60 pb-1">
                          <p className="text-[11px] font-bold text-ink truncate">{day.label}</p>
                          {idx === 0 && (
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-accent text-white">
                              Hôm nay
                            </span>
                          )}
                        </div>

                        {daySessions.length === 0 ? (
                          <p className="text-[11px] text-ink-muted italic mt-2 text-center">
                            Trống
                          </p>
                        ) : (
                          daySessions.map((ses) => {
                            const roomState = ses.roomState;
                            return roomState?.isOpen ? (
                              <Link
                                key={ses.id}
                                to={`/classroom/${ses.id}`}
                                className="block rounded-lg bg-emerald-500/15 border-2 border-emerald-500 p-2 hover:bg-emerald-500/25 ui-transition shadow-xs"
                              >
                                <span className="text-[10px] font-bold font-mono text-emerald-700 dark:text-emerald-300 block truncate">
                                  [] {ses.timeRange.split(' (')[0]}
                                </span>
                                <p className="text-[11px] font-bold text-ink truncate mt-0.5">
                                  {ses.teacherName}
                                </p>
                                <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                  <span>Vào phòng ngay →</span>
                                </p>
                              </Link>
                            ) : (
                              <div
                                key={ses.id}
                                className="block rounded-lg bg-surface border border-accent-border/40 p-2 shadow-xs hover:border-accent ui-transition"
                              >
                                <span className="text-[10px] font-bold font-mono text-accent block truncate">
                                  [] {ses.timeRange.split(' (')[0]}
                                </span>
                                <p className="text-[11px] font-semibold text-ink truncate mt-0.5">
                                  {ses.teacherName}
                                </p>
                                <p className="text-[10px] text-ink-muted mt-0.5">Đã lên lịch 1-1</p>
                              </div>
                            );
                          })
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Filtered Sessions Action List (Only when in List Mode) */}
            {scheduleViewMode === 'list' &&
              (filteredScheduleSessions.length === 0 ? (
                <EmptyState
                  title={
                    lang === 'vi' ? 'Chưa có buổi học nào ở mục này' : 'No sessions in this filter'
                  }
                  hint={
                    lang === 'vi'
                      ? 'Chọn khung giờ trống của giáo viên bên dưới để đặt buổi học 1-1 mới.'
                      : 'Select an available teacher slot below to schedule a lesson.'
                  }
                />
              ) : (
                <div className="divide-y divide-hairline pt-2 border-t border-hairline">
                  {filteredScheduleSessions.map((ses) => {
                    const upcoming = isUpcomingStatus(ses.status);
                    const completed = ses.status === 'completed';
                    const roomOpen = Boolean(ses.roomState?.isOpen);
                    return (
                      <div
                        key={ses.id}
                        data-session-id={ses.id}
                        className="booking-session-row py-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-ink">{ses.title}</p>
                            <Badge
                              tone={
                                completed
                                  ? 'completed'
                                  : roomOpen
                                    ? 'completed'
                                    : upcoming
                                      ? 'confirmed'
                                      : 'neutral'
                              }
                            >
                              {ses.roomState
                                ? lang === 'vi'
                                  ? ses.roomState.badgeLabelVi
                                  : ses.roomState.badgeLabelEn
                                : ses.status === 'in_progress'
                                  ? 'Đang học'
                                  : upcoming
                                    ? 'Sắp tới'
                                    : completed
                                      ? 'Đã hoàn thành'
                                      : 'Đã huỷ / Vắng'}
                            </Badge>
                          </div>
                          <p className="text-xs text-ink-secondary font-mono">
                            {ses.dateLabel} · {ses.timeRange} GMT+7 · {ses.teacherName}
                            {ses.roomCode ? ` · Phòng: ${ses.roomCode}` : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {upcoming ? (
                            <>
                              {roomOpen ? (
                                <Link to={`/classroom/${ses.id}`}>
                                  <Button variant="primary" size="sm">
                                    <Video className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Tham gia phòng</span>
                                  </Button>
                                </Link>
                              ) : (
                                <span className="px-2.5 py-1 rounded-md bg-subtle border border-hairline text-xs text-ink-muted font-medium">
                                  {ses.roomState?.badgeLabelVi ?? 'Mở phòng trước giờ học 10 phút'}
                                </span>
                              )}
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => void openRescheduleModal(ses)}
                              >
                                Đổi lịch
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  if (ses.isLiveApi && getAccessToken()) {
                                    void downloadSessionIcsFile(ses.id);
                                    return;
                                  }
                                  const icsBody = [
                                    'BEGIN:VCALENDAR',
                                    'VERSION:2.0',
                                    'PRODID:-//WebEnglish 1-1//VN',
                                    'BEGIN:VEVENT',
                                    `UID:${ses.id}@webenglish.local`,
                                    `SUMMARY:${ses.title} (${ses.teacherName})`,
                                    `DESCRIPTION:Lớp học tiếng Anh 1-1 WebEnglish (${ses.dateLabel} ${ses.timeRange})`,
                                    'END:VEVENT',
                                    'END:VCALENDAR',
                                  ].join('\r\n');
                                  const blob = new Blob([icsBody], {
                                    type: 'text/calendar;charset=utf-8',
                                  });
                                  const url = URL.createObjectURL(blob);
                                  const a = document.createElement('a');
                                  a.href = url;
                                  a.download = `${ses.id}.ics`;
                                  document.body.appendChild(a);
                                  a.click();
                                  a.remove();
                                  URL.revokeObjectURL(url);
                                  pushToast({
                                    tone: 'success',
                                    title: `Đã tải lịch ${ses.id}.ics`,
                                  });
                                }}
                              >
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>.ICS</span>
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={async () => {
                                  if (ses.isLiveApi && getAccessToken()) {
                                    const res = await apiJson<{
                                      ledgerEffect: string;
                                      remainingSessions: number;
                                    }>(`/api/v1/sessions/${ses.id}/cancel`, {
                                      method: 'POST',
                                      body: JSON.stringify({ reason: 'Học viên huỷ trên web' }),
                                    });
                                    if (!res.ok) {
                                      pushToast({
                                        tone: 'danger',
                                        title: 'Huỷ lịch thất bại',
                                        description: res.message,
                                      });
                                      return;
                                    }
                                    pushToast({
                                      tone: 'success',
                                      title: `Đã huỷ buổi (${res.data.ledgerEffect})`,
                                      description: `Số dư hiện tại: ${res.data.remainingSessions} buổi`,
                                    });
                                    await loadStudentBookingContext();
                                    if (activeTeacher?.isLiveApi) {
                                      await loadTeacherLiveSlots(activeTeacher.id);
                                    }
                                    return;
                                  }
                                  cancelSession(ses.id, true);
                                  pushToast({
                                    tone: 'success',
                                    title: 'Đã huỷ & hoàn +1 buổi vào sổ cái',
                                  });
                                }}
                              >
                                {lang === 'vi' ? 'Huỷ lịch' : 'Cancel'}
                              </Button>
                            </>
                          ) : (
                            <Link to="/student/progress">
                              <Button variant="secondary" size="sm">
                                Xem tiến độ &amp; sổ từ
                              </Button>
                            </Link>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
          </Panel>
        )}

        {/* Section 2: Cal.com-style Two-Column Booking Workbench */}
        {(pageView === 'book' || pageView === 'both') && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink">
                {lang === 'vi' ? 'Chọn giáo viên & giờ học' : 'Book a New 1-on-1 Slot'}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <Link to="/student/billing#roadmap-section">
                  <Button variant="secondary" size="sm" className="text-xs">
                    <Sparkles className="h-3.5 w-3.5 text-accent" />
                    <span>
                      {lang === 'vi'
                        ? 'Kiểm tra trình độ nền & Lộ trình WebEnglish →'
                        : 'Placement Test & Roadmap →'}
                    </span>
                  </Button>
                </Link>
                {hasToken && activePaidEnrollments.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <UserCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    <span className="text-ink-secondary">Gói 1-1 của bạn:</span>
                    {activePaidEnrollments.map((enr) => (
                      <Badge key={enr.id} tone="completed" className="font-mono">
                        {enr.teacherName ?? 'GV phụ trách'} · {enr.remainingSessions} buổi (
                        {enr.durationMinutes ?? 45}p)
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-5 items-start">
              {/* Left: Assigned Course Teacher (Locked) or Teacher Matcher */}
              {assignedTeacherForCourse ? (
                <Panel className="space-y-4 border-2 border-emerald-500/20 bg-emerald-50/10">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-hairline">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        {lang === 'vi'
                          ? 'Giảng viên phụ trách khóa học'
                          : 'Assigned Course Teacher'}
                      </span>
                    </div>
                    <Badge tone="completed" className="text-xs font-medium">
                      1 kèm 1 cố định
                    </Badge>
                  </div>

                  <div className="p-4 rounded-[var(--radius-lg)] bg-surface border border-hairline space-y-3">
                    <div className="flex items-start gap-3.5">
                      <div className="h-12 w-12 rounded-full bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 flex items-center justify-center font-mono text-base font-bold text-emerald-700 dark:text-emerald-300 shrink-0 shadow-sm">
                        {assignedTeacherForCourse.avatarInitials}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-bold text-ink">
                            {assignedTeacherForCourse.name}
                          </h3>
                          <Badge tone="neutral">
                            {assignedTeacherForCourse.languages.join(', ') ||
                              'Chưa cập nhật ngôn ngữ'}
                          </Badge>
                        </div>
                        <p className="text-xs text-ink-secondary mt-0.5">
                          {assignedTeacherForCourse.title}
                        </p>
                        <div className="mt-1 flex items-center gap-2 text-xs text-ink-muted">
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Star
                              className="h-3.5 w-3.5 text-amber-500 fill-amber-500"
                              aria-hidden="true"
                            />
                            <strong className="text-ink">
                              {assignedTeacherForCourse.reviewsCount
                                ? assignedTeacherForCourse.rating.toFixed(1)
                                : 'Chưa có đánh giá'}
                            </strong>
                            <span>({assignedTeacherForCourse.reviewsCount} đánh giá)</span>
                          </span>
                          <span>·</span>
                          <span>{assignedTeacherForCourse.lessonsCompleted} buổi đã dạy</span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-hairline text-xs text-ink-secondary leading-relaxed">
                      {assignedTeacherForCourse.bio}
                    </div>

                    {assignedEnrollment && (
                      <div className="p-2.5 rounded-[var(--radius-md)] bg-subtle border border-hairline space-y-1.5 text-xs">
                        <div className="flex justify-between items-center">
                          <span className="text-ink-muted">Khóa học:</span>
                          <span className="font-semibold text-ink">
                            {assignedEnrollment.courseTitle ?? 'IELTS 1 kèm 1'}
                          </span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-ink-muted">Gói học:</span>
                          <span className="font-medium text-ink">
                            {assignedEnrollment.packageName ?? 'Gói VIP'}
                          </span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-ink-muted">Số buổi còn lại:</span>
                          <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            {assignedEnrollment.remainingSessions} /{' '}
                            {assignedEnrollment.purchasedSessions} buổi ({effectiveDurationMinutes}
                            p/buổi)
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="p-3 rounded-[var(--radius-md)] bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/40 text-xs text-blue-900 dark:text-blue-200 space-y-1">
                    <p className="font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      Mô hình 1 Giảng viên xuyên suốt khóa học
                    </p>
                    <p className="text-blue-800/80 dark:text-blue-300/80 leading-relaxed">
                      Để đảm bảo tính liên tục của giáo án và cam kết đầu ra, bạn học cố định cùng{' '}
                      {assignedTeacherForCourse.name}. Hãy chọn ngày &amp; giờ trống bên phải để lên
                      lịch buổi tiếp theo.
                    </p>
                  </div>
                </Panel>
              ) : (
                <Panel className="space-y-4">
                  <div className="relative">
                    <Search
                      className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={
                        lang === 'vi'
                          ? 'Tìm theo tên giáo viên hoặc IELTS, Phát âm...'
                          : 'Filter by teacher or specialty...'
                      }
                      aria-label="Tìm giáo viên"
                      className="w-full h-9 pl-9 pr-3 rounded-[var(--radius-md)] bg-subtle border border-hairline text-sm text-ink placeholder:text-ink-muted"
                    />
                  </div>

                  <div
                    className="flex flex-wrap gap-1.5"
                    role="group"
                    aria-label="Lọc theo chuyên môn"
                  >
                    {FILTER_OPTIONS.map((opt) => {
                      const active = filter === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setFilter(opt.id)}
                          className={cn(
                            'px-2.5 py-1 rounded-[var(--radius-full)] text-xs font-medium border ui-transition cursor-pointer',
                            active
                              ? 'bg-accent-soft border-accent-border text-accent font-semibold'
                              : 'bg-subtle border-hairline text-ink-secondary hover:bg-hover hover:text-ink',
                          )}
                        >
                          {lang === 'vi' ? opt.labelVi : opt.labelEn}
                        </button>
                      );
                    })}
                  </div>

                  {hasToken && liveTeachers === null ? (
                    <div className="py-10 text-center text-sm text-ink-muted">
                      {lang === 'vi'
                        ? 'Đang tải danh sách giảng viên 1-1...'
                        : 'Loading 1-on-1 teachers...'}
                    </div>
                  ) : filteredTeachers.length === 0 ? (
                    <EmptyState
                      title={
                        lang === 'vi' ? 'Không tìm thấy giáo viên phù hợp' : 'No matching teachers'
                      }
                      hint={
                        lang === 'vi'
                          ? 'Xoá từ khoá hoặc đổi bộ lọc để xem toàn bộ giáo viên đang mở lịch.'
                          : 'Clear filters to see all available teachers.'
                      }
                      action={
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setQuery('');
                            setFilter('all');
                          }}
                        >
                          {lang === 'vi' ? 'Xem tất cả giáo viên' : 'Show all teachers'}
                        </Button>
                      }
                    />
                  ) : (
                    <div className="divide-y divide-hairline">
                      {filteredTeachers.map((teacher) => {
                        const selected = activeTeacher?.id === teacher.id;
                        const occStatus = teacher.occupancyStatus ?? 'available';
                        const isOccupied =
                          teacher.isAvailableForPairing === false || occStatus === 'occupied';
                        return (
                          <button
                            key={teacher.id}
                            type="button"
                            onClick={() => {
                              setSelectedTeacherId(teacher.id);
                              if (teacher.availableSlots[0]) {
                                setSelectedSlotId(teacher.availableSlots[0].id);
                              }
                            }}
                            className={`w-full text-left py-3.5 px-3 rounded-[var(--radius-md)] ui-transition cursor-pointer ${
                              selected
                                ? 'bg-accent-soft/70'
                                : isOccupied
                                  ? 'opacity-70 hover:bg-subtle/60'
                                  : 'hover:bg-subtle'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="h-9 w-9 rounded-full bg-surface border border-hairline flex items-center justify-center font-mono text-xs font-bold text-ink shrink-0">
                                  {teacher.avatarInitials}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <p className="text-sm font-bold text-ink truncate">
                                      {teacher.name}
                                    </p>
                                    <Badge tone="neutral">
                                      {teacher.languages.join(', ') || 'Chưa cập nhật ngôn ngữ'}
                                    </Badge>
                                    {occStatus === 'paired_with_you' ? (
                                      <Badge tone="completed">Giảng viên của bạn</Badge>
                                    ) : isOccupied ? (
                                      <Badge tone="alert">
                                        <Lock
                                          className="h-3 w-3 mr-0.5 inline"
                                          aria-hidden="true"
                                        />
                                        Đã kín lịch 1-1
                                      </Badge>
                                    ) : (
                                      <Badge tone="confirmed">Còn trống 1-1</Badge>
                                    )}
                                  </div>
                                  <p className="text-xs text-ink-secondary truncate">
                                    {teacher.title}
                                  </p>
                                </div>
                              </div>
                              <Badge tone="completed" className="font-mono shrink-0">
                                {teacher.matchScore > 0
                                  ? `${teacher.matchScore}% phù hợp`
                                  : 'Chưa có gợi ý cá nhân'}
                              </Badge>
                            </div>
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                              <span className="inline-flex items-center gap-1 font-mono">
                                <Star
                                  className="h-3.5 w-3.5 text-[var(--status-proposed-text)]"
                                  aria-hidden="true"
                                />
                                <strong className="text-ink">
                                  {teacher.reviewsCount
                                    ? teacher.rating.toFixed(1)
                                    : 'Chưa có đánh giá'}
                                </strong>
                                <span>
                                  ({teacher.reviewsCount}) · {teacher.lessonsCompleted} buổi
                                </span>
                              </span>
                              <span className="font-mono font-semibold text-ink">
                                Xem học phí trong gói học
                              </span>
                            </div>
                            <p className="mt-1 text-xs font-mono text-ink-muted flex items-center gap-1.5">
                              <Globe className="h-3 w-3" aria-hidden="true" />
                              Gốc: {teacher.sourceTimezone} ·{' '}
                              {teacher.isLiveApi
                                ? 'Đồng bộ thời gian thực'
                                : `${teacher.availableSlots.length} slot tuần này`}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </Panel>
              )}

              {/* Right: Slot Picker & Confirmation */}
              {activeTeacher && (
                <Panel className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-hairline">
                    <div>
                      <h2 className="text-base font-bold text-ink">{activeTeacher.name}</h2>
                      <p className="text-xs text-ink-secondary mt-0.5">{activeTeacher.bio}</p>
                    </div>
                    <Badge tone="neutral" className="font-mono">
                      {activeTeacher.isLiveApi
                        ? `${effectiveDurationMinutes} phút / buổi`
                        : '50 phút / buổi'}
                    </Badge>
                  </div>

                  {activeTeacherOccupied ? (
                    <EmptyState
                      title="Giảng viên này đã kín lịch 1-1 với học viên khác"
                      hint="Để đảm bảo mỗi giảng viên chỉ đồng hành 1 học viên tại một thời điểm, bạn không thể xem hoặc đặt lịch với giảng viên đang phụ trách học viên khác. Hãy chọn giảng viên đang Còn trống."
                    />
                  ) : (
                    <>
                      {hasToken && activeTeacher.isLiveApi && !enrollmentForActiveTeacher && (
                        <div className="p-3 rounded-[var(--radius-md)] bg-subtle border border-hairline text-xs flex flex-wrap items-center justify-between gap-2">
                          <span className="text-ink-secondary">
                            {activePaidEnrollments.length > 0
                              ? 'Gói học hiện tại của bạn đang ghép cố định với giảng viên 1-1 khác.'
                              : `Bạn chưa đăng ký khóa 1-1 cùng ${activeTeacher.name}.`}
                          </span>
                          <Link
                            to={`/student/billing?teacherId=${encodeURIComponent(activeTeacher.id)}`}
                            className="font-semibold text-accent hover:underline whitespace-nowrap"
                          >
                            Đăng ký gói với giảng viên này →
                          </Link>
                        </div>
                      )}

                      <div>
                        <p className="text-xs font-semibold text-ink-secondary mb-2.5">
                          {lang === 'vi'
                            ? `Chọn khung giờ trống (${userTz})`
                            : `Select available slot (${userTz})`}
                        </p>
                        {displayedSlots.length === 0 ? (
                          <EmptyState
                            title="Chưa có slot trống phù hợp"
                            hint="Giáo viên chưa mở ca rảnh trong 7 ngày tới (hoặc cách hiện tại < 6 giờ)."
                          />
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {displayedSlots.map((slot) => {
                              const isChosen = activeSlot?.id === slot.id;
                              return (
                                <button
                                  key={slot.id}
                                  type="button"
                                  aria-pressed={isChosen}
                                  onClick={() => setSelectedSlotId(slot.id)}
                                  className={`p-3 rounded-[var(--radius-md)] border text-left ui-transition cursor-pointer ${
                                    isChosen
                                      ? 'bg-[var(--ink-btn)] text-[var(--ink-btn-text)] border-transparent'
                                      : 'bg-surface border-hairline hover:bg-subtle text-ink'
                                  }`}
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="font-mono text-sm font-bold tabular-nums">
                                      {slot.timeSlot} – {slot.endTimeSlot}
                                    </span>
                                    <Clock className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                                  </div>
                                  <p
                                    className={`text-xs mt-1 ${isChosen ? 'opacity-85' : 'text-ink-muted'}`}
                                  >
                                    {slot.dateLabel} · {slot.studentTimezone ?? 'Asia/Ho_Chi_Minh'}
                                  </p>
                                  {slot.teacherLocalLabel && slot.teacherTimezone && (
                                    <p
                                      className={`text-[11px] font-mono mt-0.5 ${isChosen ? 'opacity-80' : 'text-ink-muted'}`}
                                    >
                                      GV: {slot.teacherLocalLabel} ({slot.teacherTimezone})
                                    </p>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {activeTeacher.isLiveApi && (
                        <label className="flex items-center justify-between gap-3 p-3 rounded-[var(--radius-md)] bg-subtle cursor-pointer">
                          <div>
                            <p className="text-xs font-semibold text-ink">
                              Đặt buổi học thử miễn phí (Trial 1 lần · 25 phút)
                            </p>
                            <p className="text-xs text-ink-muted">
                              Chỉ áp dụng với giảng viên đang trống lịch, không trừ vào sổ cái.
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            checked={bookAsTrial}
                            onChange={(e) => setBookAsTrial(e.target.checked)}
                            className="h-4 w-4 accent-[var(--accent)]"
                          />
                        </label>
                      )}

                      <label className="flex items-center justify-between gap-3 p-3 rounded-[var(--radius-md)] bg-subtle cursor-pointer">
                        <div className="flex items-center gap-2.5">
                          <Repeat className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
                          <div>
                            <p className="text-xs font-semibold text-ink">
                              {lang === 'vi'
                                ? 'Đặt cố định khung giờ này hằng tuần (Recurring)'
                                : 'Lock recurring weekly slot'}
                            </p>
                            <p className="text-xs text-ink-muted">
                              {lang === 'vi'
                                ? 'Giữ chỗ trước 4 tuần liên tiếp, trừ buổi theo từng buổi.'
                                : 'Reserves next 4 weeks while deducting 1 session per booking.'}
                            </p>
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={recurringWeekly}
                          onChange={(e) => setRecurringWeekly(e.target.checked)}
                          className="h-4 w-4 accent-[var(--accent)]"
                        />
                      </label>

                      {activeSlot && (
                        <div className="pt-3 border-t border-hairline flex flex-wrap items-center justify-between gap-3">
                          <div className="text-xs text-ink-secondary">
                            <p>
                              Đang chọn:{' '}
                              <span className="font-mono font-semibold text-ink">
                                {activeSlot.dateLabel} · {activeSlot.timeSlot}
                              </span>
                            </p>
                            <p className="text-xs text-ink-muted mt-0.5">
                              Kiểm tra trùng lịch trước khi đặt
                            </p>
                          </div>
                          <Button
                            variant="accent"
                            size="lg"
                            disabled={submittingBooking}
                            onClick={() => void handleConfirmBooking()}
                          >
                            <CalendarCheck className="h-4 w-4" aria-hidden="true" />
                            <span>
                              {submittingBooking
                                ? 'Đang giữ lịch...'
                                : bookAsTrial
                                  ? 'Xác nhận đặt học thử (0 buổi)'
                                  : lang === 'vi'
                                    ? 'Xác nhận giữ lịch (-1 buổi)'
                                    : 'Confirm booking (-1 session)'}
                            </span>
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </Panel>
              )}
            </div>
          </div>
        )}
      </div>
      <Modal
        open={Boolean(rescheduleTarget)}
        onClose={() => {
          if (!rescheduling) setRescheduleTarget(null);
        }}
        title={`Đổi lịch buổi học 1-1 · ${rescheduleTarget?.title ?? ''}`}
      >
        <div className="space-y-4">
          <p>{rescheduleTarget?.teacherName}</p>
          {rescheduleState === 'loading' ? (
            <LoadingSkeleton rows={2} />
          ) : rescheduleState === 'error' ? (
            <ErrorNotice
              message="Chưa tải được giờ trống."
              onRetry={() => rescheduleTarget && void openRescheduleModal(rescheduleTarget)}
            />
          ) : rescheduleSlots.length === 0 ? (
            <p>Giáo viên chưa có giờ trống để đổi.</p>
          ) : (
            <BookingTimePicker
              slots={rescheduleSlots}
              selectedId={selectedReschedStartAt}
              busy={rescheduling}
              onSelect={setSelectedReschedStartAt}
            />
          )}
          <details className="practice-picker">
            <summary>Thêm lý do đổi lịch (nếu có)</summary>
            <label className="study-note" htmlFor="resched-reason">
              Lý do đổi lịch
              <input
                id="resched-reason"
                value={reschedReason}
                onChange={(e) => setReschedReason(e.target.value)}
              />
            </label>
          </details>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={rescheduling}
              onClick={() => setRescheduleTarget(null)}
            >
              Huỷ
            </Button>
            <Button
              variant="accent"
              size="sm"
              disabled={!selectedReschedStartAt || rescheduling}
              onClick={() => void handleConfirmReschedule()}
            >
              {rescheduling ? 'Đang chuyển lịch...' : 'Xác nhận đổi lịch'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
