import {
  CalendarDays,
  CheckCircle2,
  GraduationCap,
  ListChecks,
  NotebookPen,
  Users,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  apiJson,
  getAccessToken,
  getStoredAuthUser,
  type ApiTeacherDashboardDto,
  type ApiTeacherProfileDetailDto,
} from '@/lib/apiClient';
import { formatVND } from '@/lib/utils';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import {
  WorkspaceHeading,
  WorkspaceHero,
  WorkspaceMetric,
  WorkspaceEmpty,
} from '@/components/ui/Workspace';
import { DashboardDesk, DeskSection, DeskLink } from '@/components/ui/DashboardDesk';
import { WeekSchedule } from '@/components/ui/WeekSchedule';

export default function TeacherDashboardPage() {
  const [dashboard, setDashboard] = useState<ApiTeacherDashboardDto | null>(null);
  const [profile, setProfile] = useState<ApiTeacherProfileDetailDto | null>(null);
  const [error, setError] = useState('');
  const user = getStoredAuthUser();
  const load = useCallback(async () => {
    const [dash, me] = await Promise.all([
      apiJson<ApiTeacherDashboardDto>('/api/v1/dashboards/teacher'),
      apiJson<ApiTeacherProfileDetailDto>('/api/v1/teachers/me'),
    ]);
    setError(!dash.ok ? dash.message : !me.ok ? 'Chưa tải được hồ sơ giáo viên.' : '');
    if (dash.ok) setDashboard(dash.data);
    if (me.ok) setProfile(me.data);
  }, []);
  useEffect(() => {
    void load();
    const socket = io('/', { auth: { token: getAccessToken() } });
    ['classroom:session:updated', 'notification:new', 'teachers:availability-updated'].forEach(
      (event) => socket.on(event, () => void load()),
    );
    const refresh = () => void load();
    window.addEventListener('focus', refresh);
    return () => {
      socket.disconnect();
      window.removeEventListener('focus', refresh);
    };
  }, [load]);
  const needsProfile =
    profile && (!profile.weeklyAvailability.length || profile.reviewStatus !== 'approved');
  const pending = dashboard?.pendingReports ?? [];
  return (
    <div className="workspace-stack dashboard-page dashboard-editorial">
      <WorkspaceHeading
        title={'Chào ' + (user?.fullName ?? 'giáo viên')}
        description="Không gian giảng dạy"
      />
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <DashboardDesk
        aside={
          <>
            <DeskSection
              title="Buổi học cần nhận xét"
              icon={NotebookPen}
              description="Ghi nhận kết quả sau mỗi buổi học để cập nhật lộ trình cho học viên."
              action={<Link to="/teacher/reports">Xem tất cả</Link>}
            >
              {pending.length
                ? pending.slice(0, 4).map((report) => (
                    <Link
                      className="desk-report"
                      key={report.sessionId}
                      to={'/teacher/reports?sessionId=' + report.sessionId}
                    >
                      <strong>{report.studentName ?? 'Học viên'}</strong>
                      <span>{report.title}</span>
                      <small className={report.overdue ? 'is-overdue' : ''}>
                        {report.overdue ? 'Đã quá hạn đánh giá' : 'Chờ nhận xét'}
                      </small>
                    </Link>
                  ))
                : dashboard && (
                    <WorkspaceEmpty title="Không có đánh giá đang chờ" icon={CheckCircle2} detail>
                      Đánh giá sẽ xuất hiện khi buổi học kết thúc.
                    </WorkspaceEmpty>
                  )}
            </DeskSection>
            <DeskSection title="Hồ sơ giảng dạy" icon={GraduationCap}>
              <dl className="desk-profile-facts">
                <div>
                  <dt>Xét duyệt</dt>
                  <dd>
                    {profile
                      ? profile.reviewStatus === 'approved'
                        ? 'Đã phê duyệt'
                        : profile.reviewStatus === 'rejected'
                          ? 'Cần cập nhật hồ sơ'
                          : 'Chưa hoàn tất xét duyệt'
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt>Khung giờ đã đăng ký</dt>
                  <dd>{profile ? profile.weeklyAvailability.length + ' khung giờ' : '—'}</dd>
                </div>
              </dl>
              <p className="desk-context-note">
                Hồ sơ cần được phê duyệt và có lịch rảnh hợp lệ để nhận lớp.
              </p>
              <Link className="desk-text-link" to="/teacher/availability">
                Cập nhật hồ sơ & lịch rảnh
              </Link>
            </DeskSection>
            <DeskSection title="Thù lao tháng này" icon={Wallet}>
              <strong className="desk-payroll-value">
                {dashboard
                  ? dashboard.currentMonthPayroll
                    ? formatVND(dashboard.currentMonthPayroll.netVnd)
                    : 'Chưa có bảng lương'
                  : '—'}
              </strong>
              <p className="desk-context-note">
                Xem chi tiết thu nhập và các buổi dạy đã được ghi nhận.
              </p>
              <Link className="desk-text-link" to="/teacher/earnings">
                Xem bảng công & thù lao
              </Link>
            </DeskSection>
          </>
        }
      >
        <WorkspaceHero
          tone="teal"
          eyebrow="GIẢNG DẠY 1 KÈM 1"
          icon={GraduationCap}
          title={
            needsProfile
              ? 'Hoàn thiện hồ sơ giảng dạy'
              : pending.length
                ? 'Hoàn tất nhận xét sau buổi học'
                : 'Chuẩn bị cho buổi dạy tiếp theo'
          }
          description={
            needsProfile
              ? 'Cập nhật chuyên môn và thời gian nhận lớp để quản trị viên có thể xét duyệt hồ sơ của bạn.'
              : pending.length
                ? 'Có ' +
                  pending.length +
                  ' buổi học đang chờ nhận xét. Đánh giá của bạn là căn cứ để theo dõi năng lực và điều chỉnh lộ trình học viên.'
                : 'Theo dõi lịch dạy, chuẩn bị nội dung theo lộ trình và phản hồi bài tập của học viên tại đây.'
          }
          action={
            <>
              <Link
                className="workspace-hero-button"
                to={
                  needsProfile
                    ? '/teacher/availability'
                    : pending.length
                      ? '/teacher/reports'
                      : '/teacher/students'
                }
              >
                {needsProfile
                  ? 'Cập nhật hồ sơ'
                  : pending.length
                    ? 'Viết nhận xét'
                    : 'Xem học viên'}
              </Link>
              <Link className="desk-secondary-action" to="/teacher/students?tab=requests">
                Yêu cầu học mới
              </Link>
            </>
          }
        />
        <div className="workspace-metrics desk-facts" aria-label="Tình hình giảng dạy">
          <WorkspaceMetric
            label="Buổi đã dạy"
            value={dashboard?.metrics.completedSessions}
            icon={CalendarDays}
          />
          <WorkspaceMetric
            label="Bài tập chờ chấm"
            value={dashboard?.ungradedHomeworkCount}
            icon={NotebookPen}
          />
          <WorkspaceMetric
            label="Chặng chờ duyệt"
            value={dashboard?.proposedMilestonesCount}
            icon={ListChecks}
          />
        </div>
        <DeskSection
          title="Lịch dạy sắp tới"
          icon={CalendarDays}
          description="Theo dõi lịch trong bảy ngày tới và mở phòng học khi đến giờ."
          id="schedule"
          action={<Link to="/teacher/availability">Chỉnh lịch rảnh</Link>}
        >
          {!dashboard ? (
            !error && <LoadingSkeleton rows={2} />
          ) : (
            <WeekSchedule sessions={dashboard.upcomingSessions} role="teacher" />
          )}
        </DeskSection>
        <DeskSection
          title="Công việc giảng dạy"
          icon={ListChecks}
          description="Quản lý bài tập và kế hoạch học theo từng học viên."
        >
          <DeskLink
            to="/teacher/students?tab=homework"
            title="Giao & chấm bài tập"
            icon={NotebookPen}
            count={dashboard?.ungradedHomeworkCount}
            visual="review"
          >
            Đọc bài nộp, phản hồi kết quả và giao nội dung luyện tập tiếp theo.
          </DeskLink>
          <DeskLink
            to="/teacher/students?tab=path"
            title="Rà soát lộ trình"
            icon={ListChecks}
            count={dashboard?.proposedMilestonesCount}
            visual="review"
          >
            Xác nhận các chặng đề xuất dựa trên mục tiêu và đánh giá thực tế.
          </DeskLink>
          <DeskLink
            to="/teacher/students?tab=requests"
            title="Yêu cầu học & lịch hẹn"
            icon={Users}
            visual="schedule"
          >
            Xem yêu cầu đăng ký và xác nhận thời gian học phù hợp.
          </DeskLink>
        </DeskSection>
      </DashboardDesk>
    </div>
  );
}
