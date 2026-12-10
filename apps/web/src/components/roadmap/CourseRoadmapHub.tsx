import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  Check,
  Lock,
  Wallet,
} from 'lucide-react';
import {
  apiJson,
  ensureSessionAccessToken,
  getAccessToken,
  type ApiCourseDto,
  type ApiEnrollmentDto,
  type ApiLearningPathDto,
  type ApiPackageDto,
  type ApiSessionDto,
} from '@/lib/apiClient';
import {
  COURSE_TRACKS,
  getTrackByGoalType,
  resolveUnlockedLevelIndex,
  type CourseTrackId,
} from '@/lib/courseTracksCatalog';
import { cn, formatVND, SKILL_LABELS } from '@/lib/utils';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import './forumRoadmap.css';

function getCourseId(course: ApiCourseDto): string {
  return course.id ?? course._id ?? course.slug;
}

function getPackageId(pkg: ApiPackageDto): string {
  return pkg.id ?? pkg._id ?? pkg.code;
}

function computeDiscountPercent(priceVnd: number, originalPriceVnd?: number): number {
  if (!originalPriceVnd || originalPriceVnd <= priceVnd) return 0;
  return Math.round(((originalPriceVnd - priceVnd) / originalPriceVnd) * 100);
}

function formatDateVi(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

interface StageItem {
  id: string;
  order: number;
  eyebrow: string;
  title: string;
  subtitle: string;
  status: 'completed' | 'current' | 'unlocked' | 'locked';
  lockReason?: string;
  ctaLabel: string;
  href?: string;
  requiresUnlock?: boolean;
}

export function CourseRoadmapHub() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requestedTrackParam = params.get('track') ?? '';
  const requestedCourseParam = params.get('course') ?? '';
  const requestedLevelParam = params.get('level') ?? '';
  const unlockPanelRef = useRef<HTMLDivElement>(null);
  const autoScheduledRef = useRef<Set<string>>(new Set());

  const [courses, setCourses] = useState<ApiCourseDto[]>([]);
  const [enrollments, setEnrollments] = useState<ApiEnrollmentDto[]>([]);
  const [sessions, setSessions] = useState<ApiSessionDto[]>([]);
  const [learningPath, setLearningPath] = useState<ApiLearningPathDto | null>(null);
  const [studentProfile, setStudentProfile] = useState<{
    currentCefr?: string;
    goal?: { goalType?: string };
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedTrackOverride, setSelectedTrackOverride] = useState<CourseTrackId | ''>('');
  const [selectedLevelOverride, setSelectedLevelOverride] = useState<string>('');
  const [previewAllTracks, setPreviewAllTracks] = useState(false);
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    setError('');
    const hasToken = Boolean(getAccessToken() || (await ensureSessionAccessToken('student')));
    const [coursesRes, enrollmentsRes, pathRes, meRes, sesRes] = await Promise.all([
      apiJson<ApiCourseDto[]>('/api/v1/courses'),
      hasToken ? apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments') : Promise.resolve(null),
      hasToken ? apiJson<ApiLearningPathDto | null>('/api/v1/learning-paths/me') : Promise.resolve(null),
      hasToken
        ? apiJson<{ currentCefr?: string; goal?: { goalType?: string } }>('/api/v1/students/me')
        : Promise.resolve(null),
      hasToken
        ? apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=100')
        : Promise.resolve(null),
    ]);

    if (!coursesRes.ok) {
      setError(coursesRes.message || 'Chưa tải được danh sách khóa học.');
    } else {
      setCourses(coursesRes.data.filter((c) => c.isPublished !== false));
    }

    if (enrollmentsRes?.ok) setEnrollments(enrollmentsRes.data);
    if (pathRes?.ok) setLearningPath(pathRes.data);
    if (meRes?.ok && meRes.data) setStudentProfile(meRes.data);
    if (sesRes?.ok) setSessions(sesRes.data.items ?? []);
    setLoading(false);

    if (hasToken && enrollmentsRes?.ok) {
      const candidate = enrollmentsRes.data.find((e) => {
        if (e.status !== 'active' || e.remainingSessions <= 0 || !e.teacherId) return false;
        if (autoScheduledRef.current.has(e.id)) return false;
        if (
          typeof window !== 'undefined' &&
          window.sessionStorage?.getItem('we-autoscheduled:' + e.id)
        ) {
          return false;
        }
        return true;
      });
      if (candidate) {
        autoScheduledRef.current.add(candidate.id);
        if (typeof window !== 'undefined') {
          window.sessionStorage?.setItem('we-autoscheduled:' + candidate.id, '1');
        }
        const autoRes = await apiJson<{
          scheduledCount: number;
          remainingSessions: number;
        }>(`/api/v1/enrollments/${candidate.id}/auto-schedule`, {
          method: 'POST',
          body: JSON.stringify({ sessionsPerWeek: 2, preferredPeriod: 'any' }),
        });
        if (autoRes.ok && autoRes.data.scheduledCount > 0) {
          setNotice(
            `Đã tự xếp lịch sẵn ${autoRes.data.scheduledCount} buổi học. Bạn có thể bấm vào từng buổi ở mục Lớp học 1-1 để đổi giờ bất kỳ lúc nào.`,
          );
          const [enrNext, sesNext] = await Promise.all([
            apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
            apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=100'),
          ]);
          if (enrNext.ok) setEnrollments(enrNext.data);
          if (sesNext.ok) setSessions(sesNext.data.items ?? []);
          window.dispatchEvent(new Event('learning-updated'));
        }
      }
    }
  }, []);

  useEffect(() => {
    void loadData();
    const refresh = () => void loadData();
    window.addEventListener('learning-updated', refresh);
    return () => window.removeEventListener('learning-updated', refresh);
  }, [loadData]);

  // Map goalType -> live course & best active/completed enrollment
  const courseByGoalType = useMemo(() => {
    const map = new Map<string, ApiCourseDto>();
    for (const c of courses) {
      if (!map.has(c.goalType)) {
        map.set(c.goalType, c);
      }
    }
    return map;
  }, [courses]);

  const enrollmentByGoalType = useMemo(() => {
    const map = new Map<string, ApiEnrollmentDto>();
    const priority = (status: string) =>
      status === 'active' ? 3 : status === 'completed' ? 2 : status === 'paused' ? 1 : 0;

    for (const enr of enrollments) {
      if (!['active', 'completed', 'paused'].includes(enr.status)) continue;
      const course = courses.find((c) => getCourseId(c) === enr.courseId);
      const goalType = course?.goalType;
      if (!goalType) continue;
      const existing = map.get(goalType);
      if (!existing || priority(enr.status) > priority(existing.status)) {
        map.set(goalType, enr);
      }
    }
    return map;
  }, [enrollments, courses]);

  const enrolledTracks = useMemo(
    () => COURSE_TRACKS.filter((t) => enrollmentByGoalType.has(t.goalType)),
    [enrollmentByGoalType],
  );

  const visibleTracks = useMemo(
    () => (enrolledTracks.length > 0 && !previewAllTracks ? enrolledTracks : COURSE_TRACKS),
    [enrolledTracks, previewAllTracks],
  );

  // Show only enrolled track(s) unless zero enrollments + preview enabled
  const activeTrack = useMemo(() => {
    const allowedIds = new Set(visibleTracks.map((t) => t.id));
    if (selectedTrackOverride && allowedIds.has(selectedTrackOverride)) {
      return visibleTracks.find((t) => t.id === selectedTrackOverride) ?? visibleTracks[0];
    }
    if (requestedTrackParam && allowedIds.has(requestedTrackParam as CourseTrackId)) {
      return visibleTracks.find((t) => t.id === requestedTrackParam) ?? visibleTracks[0];
    }
    if (requestedCourseParam) {
      const matchedCourse = courses.find(
        (c) => getCourseId(c) === requestedCourseParam || c.slug === requestedCourseParam,
      );
      const trackFromCourse = getTrackByGoalType(matchedCourse?.goalType);
      if (trackFromCourse && allowedIds.has(trackFromCourse.id)) return trackFromCourse;
    }
    const trackFromGoal = getTrackByGoalType(studentProfile?.goal?.goalType);
    if (trackFromGoal && allowedIds.has(trackFromGoal.id)) return trackFromGoal;
    return visibleTracks[0] ?? COURSE_TRACKS[0];
  }, [
    visibleTracks,
    selectedTrackOverride,
    requestedTrackParam,
    requestedCourseParam,
    courses,
    studentProfile?.goal?.goalType,
  ]);

  const liveCourseForTrack = courseByGoalType.get(activeTrack.goalType) ?? null;
  const activeEnrollment = enrollmentByGoalType.get(activeTrack.goalType) ?? null;
  const hasTrackEnrollment = Boolean(activeEnrollment);

  const unlockedLevelIdx = useMemo(
    () => resolveUnlockedLevelIndex(activeTrack, studentProfile?.currentCefr, hasTrackEnrollment),
    [activeTrack, studentProfile?.currentCefr, hasTrackEnrollment],
  );

  const selectedLevelIdx = useMemo(() => {
    const candidateId = selectedLevelOverride || requestedLevelParam;
    if (candidateId) {
      const idx = activeTrack.levels.findIndex((lv) => lv.id === candidateId);
      if (idx >= 0) return idx;
    }
    return unlockedLevelIdx >= 0 ? unlockedLevelIdx : 0;
  }, [activeTrack, selectedLevelOverride, requestedLevelParam, unlockedLevelIdx]);

  const selectedLevel = activeTrack.levels[selectedLevelIdx] ?? activeTrack.levels[0];
  const isCurrentLevelUnlocked = hasTrackEnrollment && selectedLevelIdx === unlockedLevelIdx;
  const isLevelPassed = hasTrackEnrollment && selectedLevelIdx < unlockedLevelIdx;
  const isLevelLocked = !isCurrentLevelUnlocked && !isLevelPassed;

  const totalRemainingSessions = useMemo(
    () =>
      enrollments
        .filter((e) => e.status === 'active')
        .reduce((sum, e) => sum + Math.max(0, e.remainingSessions ?? 0), 0),
    [enrollments],
  );

  const scheduledForActiveEnrollment = useMemo(() => {
    if (!activeEnrollment) return 0;
    const activeCount = enrollments.filter((e) => e.status === 'active').length;
    return sessions.filter(
      (s) =>
        (s.status === 'scheduled' || s.status === 'in_progress') &&
        (s.enrollmentId === activeEnrollment.id ||
          (activeCount === 1 && !s.enrollmentId && !s.isTrial)),
    ).length;
  }, [activeEnrollment, enrollments, sessions]);

  const totalScheduledUpcoming = useMemo(
    () => sessions.filter((s) => s.status === 'scheduled' || s.status === 'in_progress').length,
    [sessions],
  );

  const activePackagesForTrack = useMemo(() => {
    if (!liveCourseForTrack) return [];
    const active = liveCourseForTrack.packages.filter((p) => p.isActive !== false);
    const official = active.filter((p) => !/^PKG_TEST_/i.test(p.code));
    const list = official.length > 0 ? official : active;
    return [...list].sort((a, b) => a.sessionsCount - b.sessionsCount);
  }, [liveCourseForTrack]);

  const maxDiscountForTrack = useMemo(
    () =>
      activePackagesForTrack.reduce(
        (max, pkg) => Math.max(max, computeDiscountPercent(pkg.priceVnd, pkg.originalPriceVnd)),
        0,
      ),
    [activePackagesForTrack],
  );

  const unlockedLevelsCountInTrack = hasTrackEnrollment
    ? Math.max(1, unlockedLevelIdx + 1)
    : 0;

  const levelStages: StageItem[] = useMemo(() => {
    // Use personalized 1-1 milestones when inspecting the active unlocked level of an enrolled track
    const matchingMilestones =
      isCurrentLevelUnlocked && learningPath && learningPath.goalType === activeTrack.goalType
        ? learningPath.milestones.filter((m) => m.status !== 'rejected')
        : [];

    const outOfSessions =
      Boolean(activeEnrollment) &&
      activeEnrollment?.status === 'active' &&
      (activeEnrollment?.remainingSessions ?? 0) <= 0 &&
      scheduledForActiveEnrollment === 0;

    if (matchingMilestones.length > 0 && activeEnrollment) {
      const firstNonCompletedIdx = matchingMilestones.findIndex((m) => m.status !== 'completed');

      return matchingMilestones.map((ms, idx) => {
        const isCompleted = ms.status === 'completed';
        const isCurrent =
          !outOfSessions &&
          (ms.status === 'in_progress' ||
            (firstNonCompletedIdx === idx && ms.status !== 'proposed'));
        const isLocked = outOfSessions && !isCompleted;

        const skillLabel = SKILL_LABELS[ms.skillFocus]?.vi ?? ms.skillFocus;
        const lockReason = isLocked
          ? 'Bạn đã dùng hết số buổi của gói. Đăng ký thêm gói để học tiếp.'
          : undefined;

        const status: StageItem['status'] = isCompleted
          ? 'completed'
          : isCurrent
            ? 'current'
            : isLocked
              ? 'locked'
              : 'unlocked';

        return {
          id: ms.id,
          order: idx + 1,
          eyebrow: isCompleted
            ? `ĐÃ HOÀN THÀNH · ${skillLabel.toUpperCase()}`
            : isCurrent
              ? `ĐANG HỌC · ${skillLabel.toUpperCase()}`
              : isLocked
                ? `CHẶNG ${String(idx + 1).padStart(2, '0')} · ${skillLabel.toUpperCase()}`
                : `ĐÃ MỞ KHÓA · ${skillLabel.toUpperCase()}`,
          title: ms.title,
          subtitle: `${ms.completedSessions}/${ms.plannedSessions} buổi · Mục tiêu ${ms.cefrTarget}`,
          status,
          lockReason,
          ctaLabel: isCompleted
            ? 'Xem nhận xét'
            : isCurrent
              ? 'Xem & đổi lịch'
              : isLocked
                ? 'Đăng ký thêm gói để mở khóa'
                : 'Xem lịch học',
          href: isCompleted
            ? '/student/progress'
            : isLocked
              ? `/student/billing?track=${activeTrack.id}&level=${selectedLevel.id}&packageCode=${encodeURIComponent(activeEnrollment.packageId)}#packages-grid`
              : '/student/booking',
          requiresUnlock: isLocked,
        };
      });
    }

    return selectedLevel.stages.map((st, idx) => {
      if (isLevelPassed) {
        return {
          id: `${selectedLevel.id}-stage-${idx}`,
          order: idx + 1,
          eyebrow: `ĐÃ HOÀN THÀNH · CHẶNG ${String(idx + 1).padStart(2, '0')}`,
          title: st.title,
          subtitle: `${selectedLevel.name} · ${st.focus}`,
          status: 'completed',
          ctaLabel: 'Xem nhận xét',
          href: '/student/progress',
        };
      }

      if (isLevelLocked || outOfSessions) {
        return {
          id: `${selectedLevel.id}-stage-${idx}`,
          order: idx + 1,
          eyebrow: `CHẶNG ${String(idx + 1).padStart(2, '0')} · ${st.focus.toUpperCase()}`,
          title: st.title,
          subtitle: `${selectedLevel.sessionsCount} buổi · ${st.focus}`,
          status: 'locked',
          lockReason: outOfSessions
            ? 'Bạn đã dùng hết số buổi của gói. Đăng ký thêm gói để học tiếp.'
            : `Chọn gói ${activeTrack.tabLabel} để mở khóa toàn bộ bậc ${selectedLevel.name}.`,
          ctaLabel: outOfSessions
            ? 'Đăng ký thêm gói để mở khóa'
            : `Đăng ký bậc ${selectedLevel.name} để mở khóa`,
          href: outOfSessions
            ? `/student/billing?track=${activeTrack.id}&level=${selectedLevel.id}#packages-grid`
            : undefined,
          requiresUnlock: true,
        };
      }

      const isCurrent = idx === 0;

      return {
        id: `${selectedLevel.id}-stage-${idx}`,
        order: idx + 1,
        eyebrow: isCurrent
          ? `ĐANG HỌC · CHẶNG ${String(idx + 1).padStart(2, '0')}`
          : `ĐÃ MỞ KHÓA · CHẶNG ${String(idx + 1).padStart(2, '0')}`,
        title: st.title,
        subtitle: `${selectedLevel.sessionsCount} buổi · ${st.focus}`,
        status: isCurrent ? 'current' : 'unlocked',
        ctaLabel: isCurrent ? 'Xem & đổi lịch' : 'Xem lịch học',
        href: '/student/booking',
        requiresUnlock: false,
      };
    });
  }, [
    isCurrentLevelUnlocked,
    isLevelPassed,
    isLevelLocked,
    learningPath,
    activeTrack,
    activeEnrollment,
    scheduledForActiveEnrollment,
    selectedLevel,
  ]);

  const handleSelectTrack = (trackId: CourseTrackId) => {
    setSelectedTrackOverride(trackId);
    setSelectedLevelOverride('');
    setNotice('');
    const next = new URLSearchParams(params);
    next.set('track', trackId);
    next.delete('course');
    next.delete('level');
    setParams(next, { replace: true });
  };

  const handleSelectLevel = (levelId: string) => {
    setSelectedLevelOverride(levelId);
    setNotice('');
    const next = new URLSearchParams(params);
    next.set('track', activeTrack.id);
    next.set('level', levelId);
    setParams(next, { replace: true });
  };

  const scrollToUnlockPanel = (message: string) => {
    setNotice(message);
    unlockPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const nextLevel = activeTrack.levels[selectedLevelIdx + 1];

  return (
    <div className="ff-roadmap">
      {/* 1. Hero Header with Independent Track Tabs */}
      <header className="ff-hero">
        <div className="ff-hero-copy">
          <span className="ff-eyebrow">
            <span className="ff-eyebrow-dot" aria-hidden="true" />
            <span>Khóa học &amp; Lộ trình 1-1</span>
          </span>
          <h1>{activeTrack.title}</h1>
          <p className="ff-hero-sub">{activeTrack.subtitle}</p>
        </div>

        <div className="ff-hero-right">
          <div className="ff-hero-utils">
            <Link to="/student/billing" className="ff-util-link">
              <Wallet size={14} />
              <span>+ Đăng ký thêm khóa học</span>
            </Link>
          </div>

          {visibleTracks.length > 1 && (
            <div className="ff-track-tabs" role="group" aria-label="Chọn chương trình đã đăng ký">
              {visibleTracks.map((track) => (
                <button
                  key={track.id}
                  type="button"
                  aria-pressed={activeTrack.id === track.id}
                  onClick={() => handleSelectTrack(track.id)}
                >
                  {track.tabLabel}
                </button>
              ))}
            </div>
          )}

          <div className="ff-stat-capsule" aria-label="Tổng quan lộ trình">
            <span>
              <strong>
                {unlockedLevelsCountInTrack}/{activeTrack.levels.length}
              </strong>{' '}
              bậc đã mở
            </span>
            <span className="ff-stat-divider" aria-hidden="true" />
            <span>
              {totalRemainingSessions > 0 ? (
                <>
                  <strong>{totalRemainingSessions}</strong> buổi chưa xếp
                </>
              ) : (
                <>
                  Đã xếp <strong>{totalScheduledUpcoming}</strong> buổi
                </>
              )}
            </span>
          </div>
        </div>
      </header>

      {error && <ErrorNotice message={error} onRetry={() => void loadData()} />}

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : enrolledTracks.length === 0 && !previewAllTracks ? (
        <div className="ff-empty-stage">
          <strong>Bạn chưa đăng ký khóa học nào</strong>
          <p>
            Đăng ký khóa học 1-1 phù hợp để mở khóa lộ trình từng bậc từ cơ bản đến nâng cao và bắt
            đầu đặt lịch học cùng giảng viên.
          </p>
          <div className="cr-banner-actions">
            <Link to="/student/billing" className="ff-skip-btn is-solid">
              <span>Đăng ký khóa học</span>
              <ArrowRight size={14} />
            </Link>
            <button
              type="button"
              className="ff-skip-btn"
              onClick={() => setPreviewAllTracks(true)}
            >
              <span>Xem trước lộ trình đào tạo</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="ff-layout">
          {/* 2. Left Sticky Level Progression Sidebar for the Active Program ONLY */}
          <aside
            className="ff-sidebar"
            aria-label={`Các cấp độ lộ trình ${activeTrack.tabLabel}`}
          >
            <div className="ff-sidebar-head">
              <span className="ff-sidebar-eyebrow">
                LỘ TRÌNH {activeTrack.tabLabel.toUpperCase()}
              </span>
              <h2>Chọn cấp độ</h2>
              <p>
                {activeTrack.levels.length} bậc từ đầu vào đến đầu ra
              </p>
            </div>

            <div className="ff-sidebar-list">
              {activeTrack.levels.map((level, idx) => {
                const isActive = level.id === selectedLevel.id;
                const passed = hasTrackEnrollment && idx < unlockedLevelIdx;
                const currentUnlocked = hasTrackEnrollment && idx === unlockedLevelIdx;
                const locked = !passed && !currentUnlocked;

                const progressPct = passed ? 100 : currentUnlocked ? 25 : 0;

                return (
                  <button
                    key={level.id}
                    type="button"
                    onClick={() => handleSelectLevel(level.id)}
                    className={cn(
                      'ff-side-item',
                      isActive && 'is-active',
                      locked && 'is-locked',
                    )}
                  >
                    <span className="ff-side-badge">{level.code}</span>
                    <span className="ff-side-meta">
                      <strong className="ff-side-title">{level.name}</strong>
                      <span className="ff-side-sub">
                        {level.rangeLabel} · {level.sessionsCount} buổi · {level.durationLabel}
                      </span>
                      <span className="ff-side-bar" aria-hidden="true">
                        <span style={{ width: `${progressPct}%` }} />
                      </span>
                    </span>
                    <span className="ff-side-tail">
                      {locked ? (
                        <span className="ff-tail-lock" title="Chưa mở khóa">
                          <Lock size={10} aria-hidden="true" />
                          <span>KHÓA</span>
                        </span>
                      ) : passed ? (
                        <span className="ff-tail-done" aria-label="Đã qua bậc này">
                          <Check size={12} />
                        </span>
                      ) : isActive ? (
                        <span className="ff-tail-arrow" aria-hidden="true">
                          <ArrowRight size={13} />
                        </span>
                      ) : (
                        <span className="ff-tail-code">MỞ</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* 3. Right Main Stage for the Selected Program Level */}
          <section
            className="ff-stage"
            aria-label={`${activeTrack.tabLabel} — ${selectedLevel.name}`}
          >
            <div className="ff-stage-head">
              <span className={cn('ff-stage-badge', isLevelLocked && 'is-locked')}>
                {isLevelLocked ? <Lock size={18} aria-hidden="true" /> : selectedLevel.code}
              </span>
              <div className="ff-stage-head-copy">
                <h2>
                  {selectedLevel.name} ({selectedLevel.rangeLabel})
                </h2>
                <p>
                  {selectedLevel.sessionsCount} buổi học 1-1 · {selectedLevel.durationLabel} ·{' '}
                  {isLevelPassed
                    ? 'Đã vượt qua trình độ này'
                    : isCurrentLevelUnlocked
                      ? 'Đang mở khóa theo gói hiện tại'
                      : 'Chưa mở khóa — Đăng ký để học'}
                </p>
              </div>
            </div>

            {/* Unlock / Active Level Banner */}
            <div
              ref={unlockPanelRef}
              id="course-unlock-panel"
              className="ff-skip-banner cr-banner"
            >
              {isCurrentLevelUnlocked && activeEnrollment ? (
                <>
                  <div className="ff-skip-copy">
                    <div className="ff-skip-title-row">
                      <strong>Đã mở khóa {selectedLevel.name}</strong>
                      <span className="ff-bypass-pill">
                        {scheduledForActiveEnrollment > 0 && activeEnrollment.remainingSessions === 0
                          ? `Đã xếp sẵn ${scheduledForActiveEnrollment}/${activeEnrollment.purchasedSessions} buổi`
                          : scheduledForActiveEnrollment > 0
                            ? `Đã xếp ${scheduledForActiveEnrollment} · Còn ${activeEnrollment.remainingSessions} buổi`
                            : `Còn ${activeEnrollment.remainingSessions}/${activeEnrollment.purchasedSessions} buổi`}
                      </span>
                    </div>
                    <p>
                      GV: <strong>{activeEnrollment.teacherName ?? 'Đã phân công'}</strong> ·{' '}
                      {activeEnrollment.durationMinutes ?? 45} phút/buổi
                      {activeEnrollment.expiresAt
                        ? ` · Hạn ${formatDateVi(activeEnrollment.expiresAt)}`
                        : ''}
                    </p>
                  </div>

                  <div className="cr-banner-actions">
                    <Link to="/student/booking" className="ff-skip-btn is-solid">
                      <CalendarDays size={15} />
                      <span>Xem &amp; đổi lịch</span>
                      <ArrowRight size={14} />
                    </Link>
                    {nextLevel && (
                      <Link
                        to={`/student/billing?track=${activeTrack.id}&level=${encodeURIComponent(
                          nextLevel.id,
                        )}&packageCode=${encodeURIComponent(activeEnrollment.packageId)}#packages-grid`}
                        className="ff-skip-btn"
                      >
                        <Wallet size={14} />
                        <span>Nâng lên {nextLevel.name}</span>
                      </Link>
                    )}
                  </div>
                </>
              ) : isLevelPassed ? (
                <>
                  <div className="ff-skip-copy">
                    <div className="ff-skip-title-row">
                      <strong>
                        Trình độ hiện tại của bạn đã vượt qua bậc {selectedLevel.name}
                      </strong>
                    </div>
                    <p>{selectedLevel.summary}</p>
                  </div>
                  <div className="cr-banner-actions">
                    <button
                      type="button"
                      className="ff-skip-btn is-solid"
                      onClick={() => {
                        const unlocked = activeTrack.levels[unlockedLevelIdx];
                        if (unlocked) handleSelectLevel(unlocked.id);
                      }}
                    >
                      <span>Đến bậc đang học ({activeTrack.levels[unlockedLevelIdx]?.name})</span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </>
              ) : (
                <div className="cr-unlock-wrap">
                  <div className="cr-unlock-head">
                    <div className="ff-skip-copy">
                      <div className="ff-skip-title-row">
                        <strong>
                          Đăng ký bậc {selectedLevel.name} ({selectedLevel.rangeLabel}) để mở khóa
                        </strong>
                        {maxDiscountForTrack > 0 && (
                          <span className="ff-bypass-pill">Ưu đãi đến -{maxDiscountForTrack}%</span>
                        )}
                      </div>
                      <p>Mở khóa toàn bộ chặng, tự xếp lịch sẵn và đổi giờ linh hoạt.</p>
                    </div>
                  </div>

                  {activePackagesForTrack.length > 0 ? (
                    <div className="cr-pkg-list" role="list" aria-label="Chọn gói để mở khóa">
                      {activePackagesForTrack.map((pkg) => {
                        const pkgId = getPackageId(pkg);
                        const discountPct = computeDiscountPercent(
                          pkg.priceVnd,
                          pkg.originalPriceVnd,
                        );
                        return (
                          <div key={pkgId} className="cr-pkg-row" role="listitem">
                            <div className="cr-pkg-main">
                              <div className="cr-pkg-title-row">
                                <strong>{pkg.name}</strong>
                                {discountPct > 0 && (
                                  <span className="cr-pkg-discount">Tiết kiệm {discountPct}%</span>
                                )}
                              </div>
                              <span className="cr-pkg-meta">
                                Áp dụng bậc {selectedLevel.name} · {pkg.sessionsCount} buổi 1-1 ×{' '}
                                {pkg.durationMinutes} phút · Hạn {pkg.validityDays} ngày
                              </span>
                            </div>

                            <div className="cr-pkg-side">
                              <div className="cr-pkg-price">
                                <strong>{formatVND(pkg.priceVnd)}</strong>
                                {pkg.originalPriceVnd && pkg.originalPriceVnd > pkg.priceVnd && (
                                  <s>{formatVND(pkg.originalPriceVnd)}</s>
                                )}
                              </div>
                              <Link
                                to={`/student/billing?track=${activeTrack.id}&level=${encodeURIComponent(
                                  selectedLevel.id,
                                )}&packageCode=${encodeURIComponent(pkgId)}#packages-grid`}
                                className="ff-skip-btn is-solid"
                              >
                                <span>Đăng ký mở khóa</span>
                                <ArrowRight size={14} />
                              </Link>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="cr-banner-actions">
                      <Link
                        to={`/student/billing?track=${activeTrack.id}&level=${encodeURIComponent(
                          selectedLevel.id,
                        )}#packages-grid`}
                        className="ff-skip-btn is-solid"
                      >
                        <span>Xem gói học {activeTrack.tabLabel}</span>
                        <ArrowRight size={14} />
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>

            {notice && (
              <div className="ff-notice" role="status">
                {notice}
              </div>
            )}

            {/* Serpentine Roadmap Stages */}
            <div className="ff-grammar-path">
              {levelStages.map((stage, idx) => {
                const locked = stage.status === 'locked';
                const completed = stage.status === 'completed';
                const current = stage.status === 'current';
                const unlocked = stage.status === 'unlocked';
                const isEven = idx % 2 === 1;

                return (
                  <div key={stage.id} className="ff-path-step">
                    <button
                      type="button"
                      onClick={() => {
                        setNotice('');
                        if (stage.href && !locked) {
                          navigate(stage.href);
                          return;
                        }
                        if (stage.requiresUnlock && isLevelLocked) {
                          scrollToUnlockPanel(
                            stage.lockReason ??
                              `Chọn gói ${activeTrack.tabLabel} ở trên để đăng ký và mở khóa bậc ${selectedLevel.name}.`,
                          );
                          return;
                        }
                        if (stage.href && stage.requiresUnlock) {
                          navigate(stage.href);
                          return;
                        }
                        setNotice(
                          stage.lockReason ??
                            'Hoàn thành chặng học trước để mở khóa chặng tiếp theo.',
                        );
                      }}
                      className={cn(
                        'ff-path-row',
                        isEven ? 'is-even' : 'is-odd',
                        current && 'is-current',
                        unlocked && 'is-unlocked',
                        completed && 'is-completed',
                        locked && 'is-locked',
                      )}
                    >
                      <span className="ff-node-orb">
                        <span className="ff-node-orb-inner">
                          {locked ? (
                            <Lock size={22} aria-label="Đang khóa" />
                          ) : completed ? (
                            <Check size={24} aria-label="Đã hoàn thành" />
                          ) : (
                            String(stage.order).padStart(2, '0')
                          )}
                        </span>
                      </span>

                      <span className="ff-node-connector" aria-hidden="true">
                        <span className="ff-connector-line" />
                        <span className="ff-connector-tip" />
                      </span>

                      <span className="ff-node-panel">
                        <span className="ff-node-cat">{stage.eyebrow}</span>
                        <strong className="ff-node-title">{stage.title}</strong>
                        <span className="ff-node-sub">{stage.subtitle}</span>
                        <span className="ff-node-cta">
                          {locked && !stage.requiresUnlock ? (
                            <span>{stage.ctaLabel}</span>
                          ) : (
                            <>
                              <span>{stage.ctaLabel}</span>
                              <ArrowRight size={14} />
                            </>
                          )}
                        </span>
                      </span>
                    </button>

                    {idx < levelStages.length - 1 && (
                      <div
                        aria-hidden="true"
                        className={cn('ff-row-bridge', isEven ? 'is-from-right' : 'is-from-left')}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
