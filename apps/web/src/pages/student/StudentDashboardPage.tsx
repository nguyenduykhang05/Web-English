import {
  CalendarDays,
  ChartNoAxesCombined,
  CheckCircle2,
  Headphones,
  Languages,
  NotebookPen,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  apiJson,
  getAccessToken,
  getStoredAuthUser,
  type ApiStudentDashboardDto,
  type ApiHomeworkDto,
  type ApiLearningPathDto,
} from '@/lib/apiClient';
import { SKILL_LABELS } from '@/lib/utils';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { WorkspaceHeading, WorkspaceMetric, WorkspaceEmpty } from '@/components/ui/Workspace';
import { DashboardDesk, DeskSection, DeskLink } from '@/components/ui/DashboardDesk';
import { LearningJourney } from '@/components/roadmap/LearningJourney';
import { PathPreview } from '@/components/roadmap/PathPreview';
import { LearnerOverview } from '@/components/ui/LearnerOverview';
import { WeekSchedule } from '@/components/ui/WeekSchedule';

export default function StudentDashboardPage() {
  const [dashboard, setDashboard] = useState<ApiStudentDashboardDto | null>(null);
  const [homework, setHomework] = useState<ApiHomeworkDto[]>([]);
  const [path, setPath] = useState<ApiLearningPathDto | null>(null);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState({ work: false, plan: false });
  const user = getStoredAuthUser();
  const load = useCallback(async () => {
    const [dash, work, plan] = await Promise.all([
      apiJson<ApiStudentDashboardDto>('/api/v1/dashboards/student'),
      apiJson<ApiHomeworkDto[]>('/api/v1/curriculum/homework'),
      apiJson<ApiLearningPathDto | null>('/api/v1/learning-paths/me'),
    ]);
    setError(
      !dash.ok
        ? dash.message
        : !work.ok || !plan.ok
          ? 'Một số thông tin chưa tải được. Vui lòng thử lại.'
          : '',
    );
    if (dash.ok) setDashboard(dash.data);
    if (work.ok) setHomework(work.data);
    if (plan.ok) setPath(plan.data);
    setLoaded((previous) => ({ work: previous.work || work.ok, plan: previous.plan || plan.ok }));
  }, []);
  useEffect(() => {
    void load();
    const socket = io('/', { auth: { token: getAccessToken() } });
    ['classroom:session:updated', 'notification:new', 'placement:graded'].forEach((event) =>
      socket.on(event, () => void load()),
    );
    const refresh = () => void load();
    window.addEventListener('focus', refresh);
    return () => {
      socket.disconnect();
      window.removeEventListener('focus', refresh);
    };
  }, [load]);
  const pending = homework.filter((item) => ['assigned', 'overdue'].includes(item.status));
  const stages =
    path?.milestones.filter((item) => !['rejected', 'proposed'].includes(item.status)) ?? [];
  return (
    <div className="workspace-stack dashboard-page dashboard-editorial">
      <WorkspaceHeading
        title={'Chào ' + (user?.fullName ?? 'bạn')}
        description="Không gian học tập của bạn"
        action={
          <span className="workspace-date">
            {new Intl.DateTimeFormat('vi-VN', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              timeZone: user?.timezone || 'Asia/Ho_Chi_Minh',
            }).format(new Date())}
          </span>
        }
      />
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <DashboardDesk
        aside={
          <>
            <LearnerOverview dashboard={dashboard} targetCefr={path?.targetCefr} />
            <DeskSection
              title="Bài tập của bạn"
              icon={NotebookPen}
              description={
                pending.length
                  ? pending.length + ' bài đang chờ bạn hoàn thành.'
                  : 'Bài được giao và nhận xét từ giáo viên.'
              }
              action={<Link to="/student/homework">Xem tất cả</Link>}
            >
              {!loaded.work ? (
                error ? (
                  <p className="desk-context-note">
                    Chưa tải được danh sách bài tập. Vui lòng thử lại.
                  </p>
                ) : (
                  <LoadingSkeleton rows={2} />
                )
              ) : pending.length ? (
                pending.slice(0, 3).map((item) => (
                  <Link className="desk-homework" to="/student/homework" key={item.id}>
                    <NotebookPen size={18} />
                    <span>
                      <strong>{item.title}</strong>
                      <small>{SKILL_LABELS[item.skillFocus].vi}</small>
                    </span>
                    <em className={item.status === 'overdue' ? 'is-overdue' : ''}>
                      {item.status === 'overdue' ? 'Quá hạn' : 'Cần làm'}
                    </em>
                  </Link>
                ))
              ) : (
                <WorkspaceEmpty
                  title={
                    homework.length ? 'Không còn bài tập cần nộp' : 'Chưa có bài tập được giao'
                  }
                  icon={NotebookPen}
                  detail
                >
                  {homework.length
                    ? 'Bạn có thể mở danh sách bài tập để xem kết quả và nhận xét.'
                    : 'Bài tập sẽ xuất hiện khi giáo viên giao bài cho bạn.'}
                </WorkspaceEmpty>
              )}
            </DeskSection>
            <DeskSection title="Luyện tập & xem lại" icon={Languages}>
              <DeskLink to="/student/vocab" title="Ôn từ vựng" visual="vocabulary" icon={Languages}>
                Ôn lại những từ bạn đã lưu trong quá trình học.
              </DeskLink>
              <DeskLink
                to="/student/lab"
                title="Luyện nghe & nói"
                visual="listening"
                icon={Headphones}
              >
                Thực hành cùng tài liệu và bản chép lời.
              </DeskLink>
              <DeskLink
                to="/student/progress"
                title="Kết quả học tập"
                visual="results"
                icon={ChartNoAxesCombined}
              >
                Theo dõi điểm đánh giá và nhận xét của giáo viên.
              </DeskLink>
            </DeskSection>
          </>
        }
      >
        <LearningJourney />
        <div className="workspace-metrics desk-facts" aria-label="Tình hình học tập">
          <WorkspaceMetric
            label="Buổi học còn lại"
            value={dashboard?.remainingSessions}
            icon={CalendarDays}
            hint="Tính từ các giao dịch buổi học đã ghi nhận"
          />
          <WorkspaceMetric
            label="Bài tập cần làm"
            value={loaded.work ? pending.length : null}
            icon={NotebookPen}
          />
          <WorkspaceMetric
            label="Chặng hoàn thành"
            value={
              !loaded.plan
                ? null
                : path
                  ? stages.length
                    ? stages.filter((item) => item.status === 'completed').length +
                      '/' +
                      stages.length
                    : 'Chờ duyệt'
                  : 'Chưa có lộ trình'
            }
            icon={CheckCircle2}
          />
        </div>
        <DeskSection
          title="Lịch học sắp tới"
          icon={CalendarDays}
          description="Xem nhanh lịch trong bảy ngày tới và vào lớp khi đến giờ."
          action={<Link to="/student/booking">Mở lịch học</Link>}
        >
          {!dashboard ? (
            !error && <LoadingSkeleton rows={2} />
          ) : (
            <WeekSchedule sessions={dashboard.upcomingSessions} role="student" />
          )}
        </DeskSection>
        {loaded.plan ? <PathPreview path={path} /> : !error && <LoadingSkeleton rows={2} />}
        {dashboard?.recentReports[0] && (
          <DeskSection
            title="Nhận xét gần nhất"
            icon={NotebookPen}
            action={<Link to="/student/progress">Xem chi tiết</Link>}
          >
            <blockquote className="desk-teacher-note">
              {dashboard.recentReports[0].summary}
            </blockquote>
          </DeskSection>
        )}
      </DashboardDesk>
    </div>
  );
}
