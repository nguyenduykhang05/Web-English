import { useCallback, useEffect, useState } from 'react';
import { apiJson } from '@/lib/apiClient';
import { AdminEmpty } from '@/components/admin/AdminWorkspace';
import { ErrorNotice, LoadingSkeleton } from './States';

interface Quality {
  teacherId: string;
  teacherName: string;
  completedSessions: number;
  onTimeReportRate: number | null;
  teacherReliabilityRate: number | null;
  ratingAvg: number | null;
  reviewsCount: number;
}

function QualityRate({ label, value }: { label: string; value: number | null }) {
  return value == null ? (
    <small>Chưa có dữ liệu</small>
  ) : (
    <div className="admin-quality-rate">
      <span>{value}%</span>
      <progress aria-label={label} max={100} value={value} />
    </div>
  );
}

export function TeacherQualityPanel() {
  const [items, setItems] = useState<Quality[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const response = await apiJson<Quality[]>('/api/v1/quality/teachers');
    if (response.ok) {
      setItems(response.data);
      setError('');
    } else setError(response.message);
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <section className="admin-quality-report">
      <header className="admin-section-heading">
        <div>
          <h2>Theo dõi chất lượng giảng dạy</h2>
          <p>Các chỉ số từ buổi dạy, báo cáo và phản hồi đã ghi nhận.</p>
        </div>
      </header>
      {error ? (
        <div className="admin-body">
          <ErrorNotice message={error} onRetry={() => void load()} />
        </div>
      ) : loading ? (
        <div className="admin-body">
          <LoadingSkeleton rows={3} />
        </div>
      ) : !items.length ? (
        <AdminEmpty title="Chưa có giáo viên hoạt động" />
      ) : (
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Giáo viên</th>
                <th>Buổi hoàn thành</th>
                <th>Báo cáo đúng hạn</th>
                <th>Thực hiện lịch dạy</th>
                <th>Phản hồi học viên</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.teacherId}>
                  <td>
                    <div className="admin-person">
                      <span className="admin-person-mark" aria-hidden="true">
                        {item.teacherName
                          .trim()
                          .split(/\s+/)
                          .slice(-2)
                          .map((part) => part.charAt(0))
                          .join('')}
                      </span>
                      <strong>{item.teacherName}</strong>
                    </div>
                  </td>
                  <td className="admin-number">
                    {item.completedSessions}
                    <small>buổi đã kết thúc</small>
                  </td>
                  <td>
                    <QualityRate
                      label={'Báo cáo đúng hạn của ' + item.teacherName}
                      value={item.onTimeReportRate}
                    />
                  </td>
                  <td>
                    <QualityRate
                      label={'Thực hiện lịch dạy của ' + item.teacherName}
                      value={item.teacherReliabilityRate}
                    />
                  </td>
                  <td>
                    {item.reviewsCount > 0 && item.ratingAvg != null ? (
                      <>
                        <strong>
                          {item.ratingAvg.toFixed(1)}
                          <span className="admin-rating-max"> / 5</span>
                        </strong>
                        <small>{item.reviewsCount} lượt đánh giá</small>
                      </>
                    ) : (
                      <small>Chưa có đánh giá</small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
