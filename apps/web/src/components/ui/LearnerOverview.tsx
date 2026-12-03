import { Link } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';
import type { ApiStudentDashboardDto } from '@/lib/apiClient';
import { SKILL_LABELS } from '@/lib/utils';

export function LearnerOverview({
  dashboard,
  targetCefr,
}: {
  dashboard: ApiStudentDashboardDto | null;
  targetCefr?: string;
}) {
  const skills = dashboard?.measuredSkills ?? [];
  const measured = Object.keys(SKILL_LABELS).filter(
    (key) =>
      skills.includes(key) &&
      typeof dashboard?.skillScores?.[
        key as keyof NonNullable<ApiStudentDashboardDto['skillScores']>
      ] === 'number',
  );
  return (
    <section className="learner-overview">
      <div className="learner-overview-heading">
        <span>NĂNG LỰC HIỆN TẠI</span>
        <Link to="/student/progress" aria-label="Xem chi tiết năng lực">
          Xem kết quả
        </Link>
      </div>
      <div className="learner-level">
        <span className="learner-level-icon">
          <GraduationCap size={26} strokeWidth={1.6} />
        </span>
        <div>
          <strong>{dashboard ? (dashboard.currentCefr ?? 'Chưa đánh giá') : '—'}</strong>
          <span>
            {dashboard?.currentCefr ? 'Trình độ đã được ghi nhận' : 'Bắt đầu bằng một bài kiểm tra'}
          </span>
        </div>
      </div>
      {targetCefr && (
        <p className="desk-target-level">
          Mục tiêu học tập <strong>{targetCefr}</strong>
        </p>
      )}
      {measured.length ? (
        <div className="learner-skill-bars">
          {measured.slice(0, 4).map((key) => {
            const score =
              dashboard?.skillScores?.[
                key as keyof NonNullable<ApiStudentDashboardDto['skillScores']>
              ];
            if (typeof score !== 'number') return null;
            return (
              <div key={key}>
                <div>
                  <span>
                    {SKILL_LABELS[key as keyof typeof SKILL_LABELS].vi.replace(/ \(.+\)/, '')}
                  </span>
                  <strong>
                    {Math.round(score)}
                    <small>/100</small>
                  </strong>
                </div>
                <progress
                  aria-label={'Điểm ' + SKILL_LABELS[key as keyof typeof SKILL_LABELS].vi}
                  value={score}
                  max={100}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <Link className="learner-assessment-link" to="/student/path?tab=assessment">
          Kiểm tra năng lực
        </Link>
      )}
      {measured.length > 4 && (
        <Link className="learner-assessment-link" to="/student/progress">
          Xem {measured.length} kỹ năng
        </Link>
      )}
      <p className="desk-context-note">
        {measured.length
          ? 'Chỉ những kỹ năng đã được đánh giá mới hiển thị điểm.'
          : 'Kết quả từ bài kiểm tra và nhận xét của giáo viên sẽ được cập nhật tại đây.'}
      </p>
    </section>
  );
}
