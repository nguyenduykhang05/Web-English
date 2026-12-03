import { SectionBanner } from '@/components/ui/SectionBanner';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import { CalendarDays, Clock, Globe, Plus, Video } from 'lucide-react';
import {
  apiJson,
  computeSessionRoomState,
  ensureSessionAccessToken,
  getAccessToken,
  type ApiSessionDto,
  type ApiTeacherProfileDetailDto,
} from '@/lib/apiClient';
import { formatLocalDateTime } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { TeacherApplicationPanel } from '@/components/continuity/TeacherApplicationPanel';

interface WeeklyRule {
  id: string;
  dayOfWeek: number;
  day: string;
  startTime: string;
  endTime: string;
  localRange: string;
  vnRange: string;
  active: boolean;
}

const DAY_LABELS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

export default function TeacherAvailabilityPage() {
  const navigate = useNavigate();
  const { pushToast } = useUIStore();
  const [teacherTimezone, setTeacherTimezone] = useState('Asia/Ho_Chi_Minh');
  const [hasLiveTeacher, setHasLiveTeacher] = useState(false);
  const [teacherSessions, setTeacherSessions] = useState<ApiSessionDto[]>([]);
  const [, setNowTick] = useState(() => Date.now());
  const [rules, setRules] = useState<WeeklyRule[]>([]);

  const loadTeacherScheduleAndProfile = useCallback(async () => {
    const token = getAccessToken() ?? (await ensureSessionAccessToken('teacher'));
    if (!token) return null;
    const [res, sesRes] = await Promise.all([
      apiJson<ApiTeacherProfileDetailDto>('/api/v1/teachers/me'),
      apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=30'),
    ]);
    if (sesRes.ok) {
      setTeacherSessions(
        sesRes.data.items.filter((s) => s.status === 'scheduled' || s.status === 'in_progress'),
      );
    }
    if (res.ok) {
      setHasLiveTeacher(true);
      const tz = res.data.timezone || 'Asia/Ho_Chi_Minh';
      setTeacherTimezone(tz);
      {
        setRules(
          res.data.weeklyAvailability.map((slot, idx) => ({
            id: `api-${idx}`,
            dayOfWeek: slot.dayOfWeek,
            day: DAY_LABELS[slot.dayOfWeek] ?? `Thứ ${slot.dayOfWeek + 1}`,
            startTime: slot.startTime,
            endTime: slot.endTime,
            localRange: `${slot.startTime} – ${slot.endTime} (${tz})`,
            vnRange: 'Tự quy đổi sang múi giờ học viên',
            active: true,
          })),
        );
      }
    }
    return token;
  }, []);

  useEffect(() => {
    let cancelled = false;
    let socket: Socket | null = null;
    const init = async () => {
      const token = await loadTeacherScheduleAndProfile();
      if (cancelled || !token) return;
      socket = io('/', { auth: { token }, transports: ['websocket', 'polling'] });
      const handleSync = () => void loadTeacherScheduleAndProfile();
      socket.on('classroom:session:updated', handleSync);
      socket.on('classroom:presence-changed', handleSync);
      socket.on('classroom:room-opened', handleSync);
      socket.on('booking:availability-changed', handleSync);
      socket.on('teachers:availability-updated', handleSync);
    };
    void init();
    const timer = window.setInterval(() => setNowTick(Date.now()), 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      socket?.disconnect();
    };
  }, [loadTeacherScheduleAndProfile]);

  const persistRules = async (nextRules: WeeklyRule[], successTitle: string) => {
    if (!hasLiveTeacher || !getAccessToken()) {
      pushToast({
        tone: 'danger',
        title: 'Chưa tải được hồ sơ để lưu lịch rảnh. Vui lòng tải lại.',
      });
      return;
    }
    if (hasLiveTeacher && getAccessToken()) {
      const weeklyAvailability = nextRules
        .filter((r) => r.active)
        .map((r) => ({
          dayOfWeek: r.dayOfWeek,
          startTime: r.startTime,
          endTime: r.endTime,
        }));
      const res = await apiJson<ApiTeacherProfileDetailDto>('/api/v1/teachers/me', {
        method: 'PUT',
        body: JSON.stringify({ weeklyAvailability }),
      });
      if (!res.ok) {
        pushToast({ tone: 'danger', title: 'Lưu lịch rảnh thất bại', description: res.message });
        return;
      }
    }
    setRules(nextRules);
    pushToast({ tone: 'success', title: successTitle });
  };

  const toggleRule = (id: string) => {
    const next = rules.map((r) => (r.id === id ? { ...r, active: !r.active } : r));
    void persistRules(next, 'Đã cập nhật quy tắc lịch rảnh hằng tuần');
  };

  return (
    <div className="space-y-6">
      <SectionBanner kind="schedule">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-ink">Hồ sơ &amp; lịch rảnh</h1>
            <p className="text-sm text-ink-secondary mt-0.5">
              Chọn giờ bạn có thể giảng dạy theo múi giờ {teacherTimezone}. Lịch sẽ được quy đổi
              theo múi giờ của học viên.
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              const next: WeeklyRule[] = [
                ...rules,
                {
                  id: `r-${Date.now()}`,
                  dayOfWeek: 2,
                  day: 'Thứ 3',
                  startTime: '19:00',
                  endTime: '21:00',
                  localRange: `19:00 – 21:00 (${teacherTimezone})`,
                  vnRange: 'Đồng bộ theo slot 30 phút',
                  active: true,
                },
              ];
              void persistRules(next, 'Đã thêm khung giờ mới');
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Thêm khung giờ tuần</span>
          </Button>
        </div>
      </SectionBanner>
      <TeacherApplicationPanel />

      {teacherSessions.length > 0 && (
        <Panel className="space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-hairline">
            <h2 className="text-base font-bold text-ink flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>Lịch dạy 1-1 &amp; Phòng học theo giờ ({teacherSessions.length})</span>
            </h2>
            <span className="text-xs text-ink-muted">
              Phòng tự động mở trước 10 phút hoặc khi giảng viên bấm Mở phòng
            </span>
          </div>
          <div className="divide-y divide-hairline">
            {teacherSessions
              .map((s) => ({
                ...s,
                roomState: computeSessionRoomState(s),
                localStart: formatLocalDateTime(s.startAt, teacherTimezone),
                localEnd: formatLocalDateTime(s.endAt, teacherTimezone),
              }))
              .sort((a, b) =>
                a.roomState.isOpen === b.roomState.isOpen ? 0 : a.roomState.isOpen ? -1 : 1,
              )
              .map((ses) => (
                <div
                  key={ses.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-ink">{ses.title}</p>
                      <Badge tone={ses.roomState.isOpen ? 'completed' : 'confirmed'}>
                        {ses.roomState.badgeLabelVi}
                      </Badge>
                      {ses.studentJoinedAt && (
                        <Badge tone="confirmed">Học viên đang trong phòng</Badge>
                      )}
                    </div>
                    <p className="text-xs text-ink-secondary font-mono">
                      {ses.localStart.dateLabel} · {ses.localStart.timeLabel} –{' '}
                      {ses.localEnd.timeLabel} · Học viên:{' '}
                      <span className="font-semibold text-ink">
                        {ses.studentName ?? ses.studentId}
                      </span>{' '}
                      · Phòng: {ses.roomCode}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {ses.roomState.isOpen ? (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => navigate(`/classroom/${ses.id}`)}
                      >
                        <Video className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Tham gia phòng</span>
                      </Button>
                    ) : (
                      <Button variant="secondary" size="sm" disabled>
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Chưa đến giờ</span>
                      </Button>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </Panel>
      )}

      <Panel>
        <div className="flex items-center gap-2 text-xs text-ink-secondary pb-3 border-b border-hairline">
          <Globe className="h-4 w-4 text-accent" aria-hidden="true" />
          <span>
            Bật khung giờ để học viên có thể đặt lịch. Tắt khung giờ khi bạn không thể nhận lớp.
          </span>
        </div>

        <div className="divide-y divide-hairline">
          {rules.map((rule) => (
            <div key={rule.id} className="py-3.5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <span className="w-16 text-sm font-bold text-ink">{rule.day}</span>
                <div>
                  <p className="font-mono text-xs font-semibold text-ink">{rule.localRange}</p>
                  <p className="font-mono text-xs text-accent mt-0.5">
                    → Học viên thấy: {rule.vnRange}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <Badge tone={rule.active ? 'completed' : 'neutral'}>
                  {rule.active ? 'Đang mở đặt lịch' : 'Tạm khoá'}
                </Badge>
                <Button variant="secondary" size="sm" onClick={() => toggleRule(rule.id)}>
                  {rule.active ? 'Tạm tắt' : 'Bật lại'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
