import { useCallback, useEffect, useState } from 'react';
import { apiJson } from '@/lib/apiClient';
import { Panel } from './Panel';
import { ErrorNotice } from './States';
interface Quality {
  teacherId: string;
  teacherName: string;
  completedSessions: number;
  onTimeReportRate: number | null;
  teacherReliabilityRate: number | null;
  ratingAvg: number | null;
  reviewsCount: number;
}
export function TeacherQualityPanel() {
  const [items, setItems] = useState<Quality[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const r = await apiJson<Quality[]>('/api/v1/quality/teachers');
    if (r.ok) {
      setItems(r.data);
      setError('');
    } else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <Panel className="workspace-panel">
      <h2>Theo dõi chất lượng giảng dạy</h2>
      <p>Các chỉ số được tính từ buổi dạy, báo cáo và nhận xét đã ghi nhận.</p>
      {error ? (
        <ErrorNotice message={error} onRetry={() => void load()} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left mt-4">
            <thead>
              <tr>
                <th className="p-3">Giáo viên</th>
                <th className="p-3">Buổi hoàn thành</th>
                <th className="p-3">Báo cáo đúng hạn</th>
                <th className="p-3">Thực hiện lịch dạy</th>
                <th className="p-3">Phản hồi học viên</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.teacherId} className="border-t border-hairline">
                  <th className="p-3 font-semibold">{item.teacherName}</th>
                  <td className="p-3">{item.completedSessions}</td>
                  <td className="p-3">
                    {item.onTimeReportRate == null
                      ? 'Chưa có dữ liệu'
                      : item.onTimeReportRate + '%'}
                  </td>
                  <td className="p-3">
                    {item.teacherReliabilityRate == null
                      ? 'Chưa có dữ liệu'
                      : item.teacherReliabilityRate + '%'}
                  </td>
                  <td className="p-3">
                    {item.reviewsCount && item.ratingAvg != null
                      ? item.ratingAvg.toFixed(1) + '/5 (' + item.reviewsCount + ')'
                      : 'Chưa có đánh giá'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!items.length && <p className="p-3">Chưa có giáo viên hoạt động.</p>}
        </div>
      )}
    </Panel>
  );
}
