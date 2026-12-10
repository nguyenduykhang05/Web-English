import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Clock,
  Video,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  apiJson,
  computeSessionRoomState,
  ensureSessionAccessToken,
  getStoredAuthUser,
  type ApiEnrollmentDto,
  type ApiHomeworkDto,
  type ApiLearningPathDto,
  type ApiSessionDto,
  type ApiStudentDashboardDto,
} from '@/lib/apiClient';
import { LearningJourney } from '@/components/roadmap/LearningJourney';
import { ErrorNotice } from '@/components/ui/States';
import './studentDashboard.css';

const RING_RADIUS = 48;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const DONUT_RADIUS = 46;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

const GOAL_TYPE_LABELS: Record<string, { short: string; label: string }> = {
  ielts: { short: 'IELTS', label: 'IELTS' },
  toeic: { short: 'TOEIC', label: 'TOEIC' },
  communication: { short: 'GT', label: 'Giao tiếp' },
  business: { short: 'BIZ', label: 'Tiếng Anh công việc' },
  kids: { short: 'KIDS', label: 'Tiếng Anh thiếu nhi' },
  interview: { short: 'PV', label: 'Phỏng vấn' },
  other: { short: '1-1', label: 'Tiếng Anh 1-1' },
};

interface AttendanceCardData {
  id: string;
  title: string;
  statusLabel: string;
  tone: 'active' | 'waiting' | 'done';
  attended: number;
  missed: number;
  notYet: number;
  total: number;
  pctAttended: number;
  pctMissed: number;
  pctNotYet: number;
}

function formatDayBadge(iso: string, timeZone: string): { day: string; month: string } {
  const date = new Date(iso);
  const parts = new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: 'numeric',
    timeZone,
  }).formatToParts(date);
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  return { day, month: month ? `thg ${month}` : '' };
}

function formatTimeRange(startIso: string, endIso: string, timeZone: string): string {
  const fmt = new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  });
  return `${fmt.format(new Date(startIso))} – ${fmt.format(new Date(endIso))}`;
}

function getSessionsForEnrollment(
  e: ApiEnrollmentDto,
  allSessions: ApiSessionDto[],
  validCount: number,
): ApiSessionDto[] {
  return allSessions.filter(
    (s) => s.enrollmentId === e.id || (validCount === 1 && !s.enrollmentId && !s.isTrial),
  );
}

function classifyEnrollmentStatus(
  e: ApiEnrollmentDto,
  matchedSessions: ApiSessionDto[],
): 'done' | 'waiting' | 'active' {
  const hasUpcoming = matchedSessions.some(
    (s) => s.status === 'scheduled' || s.status === 'in_progress',
  );
  if (
    e.status === 'completed' ||
    (e.status === 'active' && e.purchasedSessions > 0 && e.remainingSessions <= 0 && !hasUpcoming)
  ) {
    return 'done';
  }
  if (e.status === 'pending_payment' || (e.status === 'active' && e.mentorshipStatus === 'pending')) {
    return 'waiting';
  }
  return 'active';
}

const ENROLLMENT_STATUS_LABEL: Record<'done' | 'waiting' | 'active', string> = {
  active: 'Đang học',
  waiting: 'Chờ lớp',
  done: 'Hoàn thành',
};

function buildAttendanceItem(
  id: string,
  title: string,
  statusLabel: string,
  tone: 'active' | 'waiting' | 'done',
  matchedSessions: ApiSessionDto[],
  purchasedSessions: number,
): AttendanceCardData {
  const attended = matchedSessions.filter((s) => s.status === 'completed').length;
  const missed = matchedSessions.filter(
    (s) => s.status === 'no_show_student' || s.status === 'cancelled_by_student',
  ).length;
  const scheduled = matchedSessions.filter(
    (s) => s.status === 'scheduled' || s.status === 'in_progress',
  ).length;
  const total = Math.max(purchasedSessions, attended + missed + scheduled);
  const notYet = Math.max(0, total - attended - missed);
  const pctAttended = total > 0 ? Math.round((attended / total) * 100) : 0;
  const pctMissed =
    total > 0 ? Math.min(100 - pctAttended, Math.round((missed / total) * 100)) : 0;
  const pctNotYet = total > 0 ? Math.max(0, 100 - pctAttended - pctMissed) : 0;

  return {
    id,
    title,
    statusLabel,
    tone,
    attended,
    missed,
    notYet,
    total,
    pctAttended,
    pctMissed,
    pctNotYet,
  };
}

export default function StudentDashboardPage() {
  const [dashboard, setDashboard] = useState<ApiStudentDashboardDto | null>(null);
  const [homework, setHomework] = useState<ApiHomeworkDto[]>([]);
  const [path, setPath] = useState<ApiLearningPathDto | null>(null);
  const [enrollments, setEnrollments] = useState<ApiEnrollmentDto[]>([]);
  const [sessions, setSessions] = useState<ApiSessionDto[]>([]);
  const [attendanceIdx, setAttendanceIdx] = useState(0);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState({
    dash: false,
    work: false,
    plan: false,
    enrollments: false,
    sessions: false,
  });

  const user = getStoredAuthUser();
  const timeZone = user?.timezone || 'Asia/Ho_Chi_Minh';

  const load = useCallback(async () => {
    const token = await ensureSessionAccessToken('student');
    if (!token) {
      setError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
      return;
    }

    const [dash, work, plan, enr, ses] = await Promise.all([
      apiJson<ApiStudentDashboardDto>('/api/v1/dashboards/student'),
      apiJson<ApiHomeworkDto[]>('/api/v1/curriculum/homework'),
      apiJson<ApiLearningPathDto | null>('/api/v1/learning-paths/me'),
      apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
      apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=100'),
    ]);

    setError(
      !dash.ok
        ? dash.status === 401
          ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
          : dash.message
        : !work.ok || !plan.ok || !enr.ok || !ses.ok
          ? 'Một số thông tin chưa tải được. Vui lòng thử lại.'
          : '',
    );

    if (dash.ok) setDashboard(dash.data);
    if (work.ok) setHomework(work.data);
    if (plan.ok) setPath(plan.data);
    if (enr.ok) setEnrollments(enr.data);
    if (ses.ok) setSessions(ses.data.items ?? []);

    setLoaded((prev) => ({
      dash: prev.dash || dash.ok,
      work: prev.work || work.ok,
      plan: prev.plan || plan.ok,
      enrollments: prev.enrollments || enr.ok,
      sessions: prev.sessions || ses.ok,
    }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    let socket: ReturnType<typeof io> | undefined;
    void load();
    void ensureSessionAccessToken('student').then((token) => {
      if (cancelled || !token) return;
      socket = io('/', { auth: { token } });
      ['classroom:session:updated', 'notification:new', 'placement:graded'].forEach((event) =>
        socket?.on(event, () => void load()),
      );
    });
    const refresh = () => void load();
    window.addEventListener('focus', refresh);
    return () => {
      cancelled = true;
      socket?.disconnect();
      window.removeEventListener('focus', refresh);
    };
  }, [load]);

  const validEnrollments = useMemo(
    () => enrollments.filter((e) => !['cancelled', 'churned'].includes(e.status)),
    [enrollments],
  );

  const progressRings = useMemo(() => {
    const completedSessions = sessions.filter((s) => s.status === 'completed');
    const completedMinutes = completedSessions.reduce(
      (sum, s) => sum + (s.durationMinutes || 45),
      0,
    );
    const plannedMinutes = validEnrollments.reduce(
      (sum, e) => sum + (e.purchasedSessions || 0) * (e.durationMinutes || 45),
      0,
    );

    let timeNum = '—';
    let timeUnit = 'Giờ';
    if (loaded.sessions) {
      if (completedMinutes === 0) {
        timeNum = '0';
        timeUnit = 'Giờ';
      } else if (completedMinutes < 60) {
        timeNum = String(completedMinutes);
        timeUnit = 'Phút';
      } else {
        const hrs = completedMinutes / 60;
        timeNum = Number.isInteger(hrs) ? String(hrs) : hrs.toFixed(1);
        timeUnit = 'Giờ';
      }
    }
    const timePct = !loaded.sessions
      ? 0
      : plannedMinutes > 0
        ? Math.min(100, Math.round((completedMinutes / plannedMinutes) * 100))
        : completedMinutes > 0
          ? 100
          : 0;

    let activeCount = 0;
    let waitingCount = 0;
    let doneCount = 0;
    for (const e of validEnrollments) {
      const matched = getSessionsForEnrollment(e, sessions, validEnrollments.length);
      const kind = classifyEnrollmentStatus(e, matched);
      if (kind === 'done') doneCount += 1;
      else if (kind === 'waiting') waitingCount += 1;
      else activeCount += 1;
    }

    const totalCourses = Math.max(1, activeCount + waitingCount + doneCount);
    const coursePct = (count: number) =>
      !loaded.enrollments || count === 0
        ? 0
        : Math.max(14, Math.round((count / totalCourses) * 100));

    return [
      {
        key: 'time',
        label: 'Thời gian học',
        value: timeNum,
        unit: timeUnit,
        pct: timePct,
        icon: Clock,
      },
      {
        key: 'active',
        label: 'Đang học',
        value: loaded.enrollments ? String(activeCount) : '—',
        unit: 'khóa học',
        pct: coursePct(activeCount),
        icon: BookOpen,
      },
      {
        key: 'waiting',
        label: 'Chờ lớp',
        value: loaded.enrollments ? String(waitingCount) : '—',
        unit: 'khóa học',
        pct: coursePct(waitingCount),
        icon: CalendarClock,
      },
      {
        key: 'done',
        label: 'Hoàn thành',
        value: loaded.enrollments ? String(doneCount) : '—',
        unit: 'khóa học',
        pct: coursePct(doneCount),
        icon: CheckCircle2,
      },
    ];
  }, [validEnrollments, loaded.enrollments, loaded.sessions, sessions]);

  const targetGoal = useMemo(() => {
    if (!loaded.dash && !loaded.plan) {
      return {
        badgeTop: '—',
        badgeSub: 'MỤC TIÊU',
        headline: error ? 'Chưa có dữ liệu' : 'Đang tải...',
        subNote: '',
        needsSetup: false,
      };
    }

    const goal = dashboard?.goal;
    const meta = goal?.goalType ? GOAL_TYPE_LABELS[goal.goalType] : undefined;

    if (goal?.targetScore) {
      const suffix = meta?.short ?? '';
      return {
        badgeTop: goal.targetScore,
        badgeSub: suffix || 'MỤC TIÊU',
        headline: suffix ? `${goal.targetScore} ${suffix}` : goal.targetScore,
        subNote:
          dashboard?.currentCefr && path?.targetCefr
            ? `${dashboard.currentCefr} → ${path.targetCefr}`
            : '',
        needsSetup: false,
      };
    }

    if (path?.targetCefr) {
      return {
        badgeTop: path.targetCefr,
        badgeSub: 'CEFR',
        headline: `Mục tiêu ${path.targetCefr}`,
        subNote: dashboard?.currentCefr ? `${dashboard.currentCefr} → ${path.targetCefr}` : '',
        needsSetup: false,
      };
    }

    if (meta) {
      return {
        badgeTop: meta.short,
        badgeSub: 'MỤC TIÊU',
        headline: meta.label,
        subNote: dashboard?.currentCefr ? `Hiện tại: ${dashboard.currentCefr}` : '',
        needsSetup: false,
      };
    }

    return {
      badgeTop: '?',
      badgeSub: 'MỤC TIÊU',
      headline: 'Chưa thiết lập',
      subNote: '',
      needsSetup: true,
    };
  }, [dashboard?.currentCefr, dashboard?.goal, error, loaded.dash, loaded.plan, path?.targetCefr]);

  const attendanceItems = useMemo<AttendanceCardData[]>(() => {
    if (validEnrollments.length > 0) {
      return validEnrollments.map((e) => {
        const matched = getSessionsForEnrollment(e, sessions, validEnrollments.length);
        const tone = classifyEnrollmentStatus(e, matched);
        return buildAttendanceItem(
          e.id,
          e.courseTitle || e.packageName || 'Khóa học 1-1',
          ENROLLMENT_STATUS_LABEL[tone],
          tone,
          matched,
          e.purchasedSessions || 0,
        );
      });
    }

    if (sessions.length > 0) {
      return [buildAttendanceItem('all', 'Lớp học 1-1', 'Đang học', 'active', sessions, 0)];
    }

    return [];
  }, [validEnrollments, sessions]);

  const myCourseCards = useMemo(() => {
    const totalHw = homework.length;
    const doneHw = homework.filter((h) => h.status === 'submitted' || h.status === 'graded').length;

    return validEnrollments.map((e) => {
      const matched = getSessionsForEnrollment(e, sessions, validEnrollments.length);
      const attended = matched.filter((s) => s.status === 'completed').length;
      const missed = matched.filter(
        (s) => s.status === 'no_show_student' || s.status === 'cancelled_by_student',
      ).length;
      const purchased = e.purchasedSessions || 0;
      const tone = classifyEnrollmentStatus(e, matched);
      return {
        id: e.id,
        title: e.courseTitle || e.packageName || 'Khóa học 1-1',
        packageName: e.packageName ?? 'Gói học 1-1',
        durationMinutes: e.durationMinutes || 45,
        teacherName: e.teacherName ?? 'Đang sắp xếp',
        tone,
        statusLabel: ENROLLMENT_STATUS_LABEL[tone],
        purchased,
        attended,
        missed,
        doneHw,
        totalHw,
      };
    });
  }, [validEnrollments, sessions, homework]);

  const safeIdx =
    attendanceItems.length > 0 ? Math.min(attendanceIdx, attendanceItems.length - 1) : 0;
  const activeAtt = attendanceItems[safeIdx] ?? null;

  const upcomingSessions = dashboard?.upcomingSessions ?? [];
  const dailyTasks = dashboard?.personalizedPlan?.dailyTasks ?? [];
  const weakestSkills = dashboard?.personalizedPlan?.weakestSkills ?? [];
  const paceForecast = dashboard?.personalizedPlan?.paceForecast ?? null;

  return (
    <div className="sd-page dashboard-editorial">
      <svg
        width="0"
        height="0"
        aria-hidden="true"
        style={{ position: 'absolute', pointerEvents: 'none' }}
      >
        <defs>
          <linearGradient id="sd-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#0D8575" />
            <stop offset="100%" stopColor="#2DD4BF" />
          </linearGradient>
          <linearGradient id="sd-shield-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#0A6E61" />
            <stop offset="55%" stopColor="#0D8575" />
            <stop offset="100%" stopColor="#14B8A6" />
          </linearGradient>
        </defs>
      </svg>

      <header className="sd-header">
        <h1>{'Chào ' + (user?.fullName ?? 'bạn')}</h1>
        <span className="sd-date">
          {new Intl.DateTimeFormat('vi-VN', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            timeZone,
          }).format(new Date())}
        </span>
      </header>

      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      <div className="sd-hero-box">
        <LearningJourney />
      </div>

      <div className="sd-grid">
        <div className="sd-main">
          <section className="sd-section" aria-labelledby="sd-progress-heading">
            <div className="sd-section-head">
              <h2 id="sd-progress-heading">Quá trình học tập</h2>
            </div>
            <div className="sd-rings-strip">
              {progressRings.map((ring) => {
                const Icon = ring.icon;
                const dashOffset = RING_CIRCUMFERENCE * (1 - ring.pct / 100);
                return (
                  <div className="sd-ring-cell" key={ring.key}>
                    <div className="sd-ring-wrap">
                      <svg className="sd-ring-svg" viewBox="0 0 120 120" aria-hidden="true">
                        <circle className="sd-ring-track" cx="60" cy="60" r={RING_RADIUS} />
                        {ring.pct > 0 && (
                          <circle
                            className="sd-ring-arc"
                            cx="60"
                            cy="60"
                            r={RING_RADIUS}
                            stroke="url(#sd-ring-grad)"
                            strokeDasharray={RING_CIRCUMFERENCE}
                            strokeDashoffset={dashOffset}
                          />
                        )}
                      </svg>
                      <div className="sd-ring-center">
                        <Icon size={17} strokeWidth={1.8} className="sd-ring-icon" aria-hidden="true" />
                        <span className="sd-ring-val">
                          <strong>{ring.value}</strong>
                          <span>{ring.unit}</span>
                        </span>
                      </div>
                    </div>
                    <p className="sd-ring-label">{ring.label}</p>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="sd-section" aria-labelledby="sd-schedule-heading">
            <div className="sd-section-head">
              <h2 id="sd-schedule-heading">Lịch học tiếp theo</h2>
              <Link className="sd-see-all" to="/student/booking">
                Xem tất cả
                <ChevronRight size={15} aria-hidden="true" />
              </Link>
            </div>

            {!loaded.dash ? (
              !error && (
                <div className="sd-skeleton-stack" aria-busy="true" aria-label="Đang tải dữ liệu">
                  <div className="sd-skeleton-bar" />
                  <div className="sd-skeleton-bar" />
                </div>
              )
            ) : upcomingSessions.length === 0 ? (
              <div className="sd-schedule-empty">
                <p>Chưa có dữ liệu lịch học</p>
                <Link to="/student/booking?view=book">Đặt lịch học 1-1</Link>
              </div>
            ) : (
              <div className="sd-schedule-list">
                {upcomingSessions.slice(0, 3).map((ses) => {
                  const badge = formatDayBadge(ses.startAt, timeZone);
                  const room = computeSessionRoomState({
                    ...ses,
                    status: ses.status ?? 'scheduled',
                  });
                  return (
                    <article className="sd-session-row" key={ses.id}>
                      <div className="sd-session-date" aria-hidden="true">
                        <strong>{badge.day}</strong>
                        <span>{badge.month}</span>
                      </div>
                      <div className="sd-session-info">
                        <strong>{ses.title}</strong>
                        <span>
                          {formatTimeRange(ses.startAt, ses.endAt, timeZone)}
                          {ses.teacherName ? ` · ${ses.teacherName}` : ''}
                        </span>
                      </div>
                      {room.isOpen ? (
                        <Link className="sd-session-action is-live" to={`/classroom/${ses.id}`}>
                          <Video size={14} aria-hidden="true" />
                          Vào lớp ngay
                        </Link>
                      ) : (
                        <Link className="sd-session-action" to="/student/booking">
                          Sắp học
                        </Link>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {dailyTasks.length > 0 && (
            <section className="sd-section" aria-labelledby="sd-plan-heading">
              <div className="sd-section-head">
                <div>
                  <h2 id="sd-plan-heading">Luyện tập cá nhân hóa hôm nay</h2>
                  {weakestSkills.length > 0 && (
                    <p className="sd-section-sub">
                      Ưu tiên củng cố: {weakestSkills.join(' · ')}
                    </p>
                  )}
                </div>
                <Link className="sd-see-all" to="/student/vocab">
                  Mở ôn tập
                  <ChevronRight size={15} aria-hidden="true" />
                </Link>
              </div>
              <div className="sd-daily-list">
                {dailyTasks.map((task) => (
                  <Link key={task.id} to={task.href} className="sd-daily-row">
                    <span className="sd-daily-tag">
                      {task.kind === 'vocab'
                        ? 'Từ vựng'
                        : task.kind === 'grammar'
                          ? 'Ngữ pháp'
                          : 'Nghe & Nói'}
                    </span>
                    <div className="sd-daily-info">
                      <strong>{task.title}</strong>
                      <span>{task.reason}</span>
                    </div>
                    <span className="sd-daily-go">
                      Luyện ngay
                      <ChevronRight size={14} aria-hidden="true" />
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section className="sd-section" aria-labelledby="sd-courses-heading">
            <div className="sd-section-head">
              <h2 id="sd-courses-heading">Khóa học của tôi</h2>
              <Link className="sd-see-all" to="/student/path">
                Xem tất cả
                <ChevronRight size={15} aria-hidden="true" />
              </Link>
            </div>

            {!loaded.enrollments ? (
              !error && (
                <div className="sd-skeleton-stack" aria-busy="true" aria-label="Đang tải dữ liệu">
                  <div className="sd-skeleton-bar" />
                </div>
              )
            ) : myCourseCards.length === 0 ? (
              <div className="sd-schedule-empty">
                <p>Bạn chưa đăng ký khóa học nào</p>
                <Link to="/student/billing">Đăng ký khóa học 1-1</Link>
              </div>
            ) : (
              <div
                className="sd-courses-grid"
                data-count={Math.min(2, myCourseCards.length)}
              >
                {myCourseCards.map((course) => (
                  <Link
                    key={course.id}
                    to="/student/path"
                    className="sd-course-card"
                  >
                    <h3 className="sd-course-title">{course.title}</h3>
                    <div className="sd-course-meta">
                      <span>
                        <BookOpen size={14} aria-hidden="true" />
                        <span>
                          {course.packageName} · {course.durationMinutes} phút/buổi
                        </span>
                      </span>
                      <span>
                        <Video size={14} aria-hidden="true" />
                        <span>GV: {course.teacherName} · Trực tuyến 1-1</span>
                      </span>
                      <span>
                        <CheckCircle2 size={14} aria-hidden="true" />
                        <span>
                          Tình trạng:{' '}
                          <strong className={`sd-course-status is-${course.tone}`}>
                            {course.statusLabel}
                          </strong>
                        </span>
                      </span>
                    </div>

                    <div className="sd-course-metrics">
                      <div>
                        <span>Đã học</span>
                        <strong>
                          {course.attended} / {course.purchased}
                        </strong>
                      </div>
                      <div>
                        <span>Đã nghỉ</span>
                        <strong>{course.missed} buổi</strong>
                      </div>
                      <div>
                        <span>Bài tập</span>
                        <strong>
                          {course.totalHw > 0
                            ? `${course.doneHw} / ${course.totalHw}`
                            : '—'}
                        </strong>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="sd-aside-card" aria-label="Mục tiêu và chuyên cần">
          <div className="sd-goal-head">
            <div className="sd-goal-shield" aria-hidden="true">
              <svg viewBox="0 0 64 64">
                <path
                  d="M32 3 L59 22 L49 56 L15 56 L5 22 Z"
                  fill="url(#sd-shield-grad)"
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </svg>
              <div className="sd-goal-shield-text">
                <strong>{targetGoal.badgeTop}</strong>
                <span>{targetGoal.badgeSub}</span>
              </div>
            </div>
            <div className="sd-goal-info">
              <small>Mục tiêu của bạn</small>
              <strong>{targetGoal.headline}</strong>
              {targetGoal.subNote && <span className="sd-goal-note">{targetGoal.subNote}</span>}
              {targetGoal.needsSetup && (
                <Link className="sd-goal-sub" to="/student/path?tab=goal">
                  Thiết lập mục tiêu →
                </Link>
              )}
            </div>
          </div>

          <div className="sd-att-block">
            <div className="sd-att-head">
              <h3>Báo cáo chuyên cần</h3>
              {attendanceItems.length > 1 && (
                <span className="sd-att-pager">
                  {safeIdx + 1}/{attendanceItems.length}
                </span>
              )}
            </div>

            {!loaded.enrollments && !loaded.sessions ? (
              error ? (
                <p className="sd-att-empty-note">Chưa tải được dữ liệu chuyên cần.</p>
              ) : (
                <div className="sd-skeleton-stack" aria-busy="true" aria-label="Đang tải dữ liệu">
                  <div className="sd-skeleton-bar" />
                  <div className="sd-skeleton-bar" />
                </div>
              )
            ) : activeAtt ? (
              <>
                <div className="sd-att-row">
                  <div className="sd-att-donut">
                    <svg viewBox="0 0 120 120" aria-hidden="true">
                      <circle
                        cx="60"
                        cy="60"
                        r={DONUT_RADIUS}
                        fill="none"
                        stroke="var(--surface-hover)"
                        strokeWidth="11"
                      />
                      {activeAtt.total > 0 && activeAtt.attended > 0 && (
                        <circle
                          cx="60"
                          cy="60"
                          r={DONUT_RADIUS}
                          fill="none"
                          stroke="url(#sd-ring-grad)"
                          strokeWidth="11"
                          strokeLinecap={activeAtt.missed === 0 ? 'round' : 'butt'}
                          strokeDasharray={`${(activeAtt.attended / activeAtt.total) * DONUT_CIRCUMFERENCE} ${DONUT_CIRCUMFERENCE}`}
                          strokeDashoffset={0}
                        />
                      )}
                      {activeAtt.total > 0 && activeAtt.missed > 0 && (
                        <circle
                          cx="60"
                          cy="60"
                          r={DONUT_RADIUS}
                          fill="none"
                          stroke="var(--error)"
                          strokeWidth="11"
                          strokeLinecap={activeAtt.attended === 0 ? 'round' : 'butt'}
                          strokeDasharray={`${(activeAtt.missed / activeAtt.total) * DONUT_CIRCUMFERENCE} ${DONUT_CIRCUMFERENCE}`}
                          strokeDashoffset={
                            -((activeAtt.attended / activeAtt.total) * DONUT_CIRCUMFERENCE)
                          }
                        />
                      )}
                    </svg>
                    <div className="sd-att-center">
                      <span className="sd-att-course">{activeAtt.title}</span>
                      <span
                        className={
                          'sd-att-status' +
                          (activeAtt.tone === 'waiting'
                            ? ' is-waiting'
                            : activeAtt.tone === 'done'
                              ? ' is-done'
                              : '')
                        }
                      >
                        {activeAtt.statusLabel}
                      </span>
                    </div>
                  </div>

                  <ul className="sd-att-legend">
                    <li>
                      <span className="sd-att-swatch is-attended" aria-hidden="true" />
                      <span>Đã tham gia</span>
                    </li>
                    <li>
                      <span className="sd-att-swatch is-missed" aria-hidden="true" />
                      <span>Đã nghỉ</span>
                    </li>
                    <li>
                      <span className="sd-att-swatch is-pending" aria-hidden="true" />
                      <span>Chưa tham gia</span>
                    </li>
                  </ul>
                </div>

                <div className="sd-att-stats">
                  <p>
                    Đã tham gia{' '}
                    <strong className="is-attended">
                      {activeAtt.attended} buổi ({activeAtt.pctAttended}%)
                    </strong>
                  </p>
                  <p>
                    Đã nghỉ{' '}
                    <strong className="is-missed">
                      {activeAtt.missed} buổi ({activeAtt.pctMissed}%)
                    </strong>
                  </p>
                  <p>
                    Chưa tham gia{' '}
                    <strong className="is-pending">
                      {activeAtt.notYet} buổi ({activeAtt.pctNotYet}%)
                    </strong>
                  </p>
                </div>
              </>
            ) : (
              <>
                <div className="sd-att-row">
                  <div className="sd-att-donut">
                    <svg viewBox="0 0 120 120" aria-hidden="true">
                      <circle
                        cx="60"
                        cy="60"
                        r={DONUT_RADIUS}
                        fill="none"
                        stroke="var(--surface-hover)"
                        strokeWidth="11"
                      />
                    </svg>
                    <div className="sd-att-center">
                      <span className="sd-att-course">Chưa có khóa học</span>
                      <span className="sd-att-status">0 buổi</span>
                    </div>
                  </div>
                  <ul className="sd-att-legend">
                    <li>
                      <span className="sd-att-swatch is-attended" aria-hidden="true" />
                      <span>Đã tham gia</span>
                    </li>
                    <li>
                      <span className="sd-att-swatch is-missed" aria-hidden="true" />
                      <span>Đã nghỉ</span>
                    </li>
                    <li>
                      <span className="sd-att-swatch is-pending" aria-hidden="true" />
                      <span>Chưa tham gia</span>
                    </li>
                  </ul>
                </div>
                <p className="sd-att-empty-note">
                  Đăng ký lộ trình hoặc gói học để theo dõi chuyên cần.{' '}
                  <Link to="/student/billing">Xem gói học →</Link>
                </p>
              </>
            )}

            {attendanceItems.length > 1 && (
              <div className="sd-att-actions">
                <button
                  type="button"
                  className="sd-att-btn"
                  disabled={safeIdx <= 0}
                  onClick={() => setAttendanceIdx((idx) => Math.max(0, idx - 1))}
                >
                  Quay lại
                </button>
                <button
                  type="button"
                  className="sd-att-btn"
                  disabled={safeIdx >= attendanceItems.length - 1}
                  onClick={() =>
                    setAttendanceIdx((idx) => Math.min(attendanceItems.length - 1, idx + 1))
                  }
                >
                  Xem tiếp
                </button>
              </div>
            )}
          </div>

          {paceForecast && (
            <div className="sd-pace-block">
              <h3>Dự báo tiến độ mục tiêu</h3>
              <div className="sd-pace-rows">
                <div>
                  <span>Nhịp độ kế hoạch</span>
                  <strong>{paceForecast.sessionsPerWeek} buổi/tuần</strong>
                </div>
                <div>
                  <span>Ước tính còn lại</span>
                  <strong>{paceForecast.estimatedRemainingSessions} buổi 1-1</strong>
                </div>
                {paceForecast.projectedDateIso && (
                  <div>
                    <span>Dự kiến đạt mục tiêu</span>
                    <strong>
                      {new Intl.DateTimeFormat('vi-VN', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        timeZone,
                      }).format(new Date(paceForecast.projectedDateIso))}
                    </strong>
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
