import { Link } from 'react-router-dom';
import { BookOpen } from 'lucide-react';
import type { ApiLearningPathDto } from '@/lib/apiClient';
import { SKILL_LABELS } from '@/lib/utils';
import { DeskSection } from '@/components/ui/DashboardDesk';

const STATUS = {
  proposed: 'Chờ duyệt',
  pending: 'Chưa bắt đầu',
  in_progress: 'Đang học',
  completed: 'Đã hoàn thành',
  rejected: 'Không áp dụng',
};
export function PathPreview({ path }: { path: ApiLearningPathDto | null }) {
  const stages = path?.milestones.filter((stage) => stage.status !== 'rejected') ?? [];
  const upcoming = stages.filter((stage) => stage.status !== 'completed').slice(0, 3);
  return (
    <DeskSection
      title="Trong lộ trình của bạn"
      icon={BookOpen}
      description={
        path
          ? 'Nội dung được đề xuất từ mục tiêu và kết quả đánh giá của bạn.'
          : 'Xác định trình độ và mục tiêu để có kế hoạch học phù hợp.'
      }
      action={<Link to="/student/path?tab=roadmap">Xem lộ trình</Link>}
    >
      {upcoming.length ? (
        <div className="desk-path-list">
          {upcoming.map((stage) => (
            <article key={stage.id}>
              <span className="desk-path-icon">
                <BookOpen size={20} strokeWidth={1.5} />
              </span>
              <div>
                <h3>{stage.title}</h3>
                <p>
                  {SKILL_LABELS[stage.skillFocus].vi} · {stage.cefrTarget} ·{' '}
                  {stage.status === 'proposed' ? 'Dự kiến' : 'Kế hoạch'} {stage.plannedSessions}{' '}
                  buổi
                </p>
              </div>
              <span className={'desk-path-status status-' + stage.status}>
                {STATUS[stage.status]}
              </span>
            </article>
          ))}
        </div>
      ) : (
        <div className="desk-path-intro">
          <BookOpen size={23} strokeWidth={1.5} />
          <div>
            <h3>
              {path && stages.length
                ? 'Bạn đã đi hết các chặng trong kế hoạch'
                : 'Lộ trình bắt đầu từ mục tiêu của bạn'}
            </h3>
            <p>
              {path && stages.length
                ? 'Xem lại kết quả và trao đổi với giáo viên về bước tiếp theo.'
                : 'Chọn mục tiêu học tập và hoàn thành bài đánh giá. Giáo viên sẽ rà soát kế hoạch trước khi bạn bắt đầu học.'}
            </p>
            <Link to={path && stages.length ? '/student/progress' : '/student/path?tab=goal'}>
              {path && stages.length ? 'Xem kết quả' : 'Thiết lập mục tiêu'}
            </Link>
          </div>
        </div>
      )}
      {upcoming.some((stage) => stage.status === 'proposed') && (
        <p className="desk-context-note">
          Các chặng chờ duyệt là đề xuất giảng dạy và cần được giáo viên xác nhận.
        </p>
      )}
    </DeskSection>
  );
}
