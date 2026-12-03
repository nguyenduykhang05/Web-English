import { useCallback, useEffect, useState } from 'react';
import { apiJson, getStoredAuthUser, type ApiLearningMonitoringDto } from '@/lib/apiClient';
import { Panel } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
interface Revision { _id: string; reason: string; estimatedRemaining: number; status: string }
export function PathRevisionPanel({ studentId, onChanged }: { studentId?: string; onChanged?: () => void }) {
  const id = studentId || getStoredAuthUser()?.id;
  const [items, setItems] = useState<Revision[]>([]);
  const [monitoring, setMonitoring] = useState<ApiLearningMonitoringDto | null>(null);
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!id) return;
    const r = await apiJson<Revision[]>(`/api/v1/learning-paths/revisions/${id}`);
    if (r.ok) setItems(r.data); else setMessage(r.message);
    const m = await apiJson<ApiLearningMonitoringDto>(`/api/v1/learning-paths/monitoring/${id}`);
    if (m.ok) setMonitoring(m.data);
  }, [id]);
  useEffect(() => { void load(); window.addEventListener('learning-updated', load); return () => window.removeEventListener('learning-updated', load); }, [load]);
  return <Panel className="continuity-panel"><h2 className="text-xl font-bold">Điều chỉnh phần lộ trình còn lại</h2>
    <p>Các chặng đã hoàn thành được giữ nguyên. Số buổi dự kiến cần học độc lập với số buổi đã mua.</p>
    {monitoring && <section className="continuity-record" aria-label="Giám sát lộ trình theo dữ liệu thực tế">
      <h3 className="font-bold">Theo dõi học tập thực tế</h3>
      <p>Trình độ hiện tại: {monitoring.currentCefr ?? 'Chưa đánh giá'}{monitoring.levelSource === 'diagnostic' ? ' · Ước lượng qua bài test, chờ giáo viên xác nhận' : monitoring.levelSource === 'teacher' ? ' · Giáo viên đánh giá' : monitoring.levelSource === 'legacy' ? ' · Hồ sơ cũ, cần đối chiếu kết quả đánh giá' : ''}</p>
      <p>Đã học {monitoring.progress.attendedSessions} buổi trong lộ trình · Đạt {monitoring.progress.completedStages}/{monitoring.progress.approvedStages} chặng đã duyệt.</p>
      <p>Kế hoạch đã duyệt còn {monitoring.progress.remainingSessions} buổi.{monitoring.estimate?.forecastSessions != null
        ? ` Dự báo theo các đánh giá đã ghi nhận: khoảng ${monitoring.estimate.forecastSessions} buổi, cần giáo viên rà soát.`
        : ' Chưa đủ dữ liệu theo dõi để dự báo số buổi đạt mục tiêu.'}</p>
      {monitoring.estimate && <p>Căn cứ: {monitoring.estimate.evidenceCount} đánh giá còn hiệu lực · {monitoring.estimate.confidence === 'supported' ? 'Đã có dữ liệu theo dõi qua nhiều buổi' : 'Cần bổ sung quan sát trước khi kết luận chắc chắn'}.</p>}
      {monitoring.warnings.length > 0 && <ul className="list-disc pl-5">{monitoring.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
      <details><summary>Điều kiện đạt và chuyển chặng</summary>{monitoring.stages.filter((s) => s.status !== 'rejected').map((stage) => <article key={stage.id} className="continuity-record">
        <strong>{stage.title}</strong><p>{stage.scoredSessions} đánh giá kỹ năng · Điểm trung bình gần nhất: {stage.averageRecentScore ?? 'Chưa đủ dữ liệu'}</p>
        <p>{stage.status === 'completed' ? 'Giáo viên đã xác nhận hoàn thành.' : stage.ready ? 'Đủ căn cứ để giáo viên xác nhận đạt chặng.' : stage.blockers.join(' ')}</p>
      </article>)}</details>
      <details><summary>Các kết quả làm căn cứ</summary>{monitoring.evidence.length ? monitoring.evidence.map((e) => <p key={e.id}>
        {new Date(e.date).toLocaleDateString('vi-VN')} · {({ placement: 'Đánh giá đầu vào của giáo viên', diagnostic: 'Kiểm tra tự động', session_report: 'Đánh giá buổi học', course_exam: 'Bài thi cuối khóa', homework: 'Bài tập', manual: 'Đánh giá bổ sung' } as Record<string, string>)[e.type] ?? e.type}
        {e.level && ` · ${e.level}`} · {Object.entries(e.ratings).map(([skill, score]) => `${skill}: ${score}`).join(', ')}{!e.eligible && ' · Chỉ theo dõi luyện tập, không quy đổi năng lực'}
      </p>) : <p>Chưa có dữ liệu đánh giá được lưu. Điểm mặc định không phải kết quả đầu vào.</p>}</details>
    </section>}
    <Button disabled={busy || !id} variant="secondary" onClick={async () => {
      setBusy(true); const result = await apiJson(`/api/v1/learning-paths/revisions/${id}/recalculate`, { method: 'POST' }); setBusy(false);
      setMessage(result.ok ? result.data ? 'Đã rà soát dữ liệu và lập đề xuất để giáo viên xem xét.' : 'Chưa có lộ trình hoặc không còn chặng cần điều chỉnh.' : result.message);
      if (result.ok) { await load(); onChanged?.(); }
    }}>Rà soát theo kết quả mới nhất</Button>
    {message && <p role="status">{message}</p>}
    {!items.length && <p>Chưa có đề xuất điều chỉnh từ bài kiểm tra hoặc đánh giá buổi học.</p>}
    {items.slice(0, 8).map((item) => <article className="continuity-record" key={item._id}><strong>Kế hoạch đề xuất: còn {item.estimatedRemaining} buổi</strong><p>{item.reason}</p>
      <p>{item.status === 'proposed' ? 'Chờ giáo viên duyệt' : item.status === 'accepted' ? 'Đã áp dụng' : item.status === 'superseded' ? 'Đã có đề xuất mới hơn' : 'Không áp dụng'}</p>
      {getStoredAuthUser()?.role !== 'student' && item.status === 'proposed' && [true, false].map((accepted) => <Button key={String(accepted)} disabled={busy} variant={accepted ? 'primary' : 'secondary'} onClick={async () => {
        setBusy(true); const r = await apiJson(`/api/v1/learning-paths/revisions/${item._id}/decision`, { method: 'POST', body: JSON.stringify({ accepted }) }); setBusy(false);
        if (r.ok) { await load(); onChanged?.(); window.dispatchEvent(new Event('learning-updated')); } else setMessage(r.message);
      }}>{accepted ? 'Áp dụng, giữ tiến độ đã học' : 'Giữ kế hoạch hiện tại'}</Button>)}
    </article>)}
  </Panel>;
}
