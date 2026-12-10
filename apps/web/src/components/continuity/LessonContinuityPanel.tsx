import { useCallback, useEffect, useState } from 'react';
import { apiJson, getAccessToken, getStoredAuthUser, type ApiEnrollmentDto, type ApiSessionDto } from '@/lib/apiClient';
import { io } from 'socket.io-client';
import { Panel } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';

interface LessonRequestRecord {
  _id: string; action: string; status: string; startAt: string; durationMinutes: number;
  studentId: { _id: string; fullName: string }; teacherId: { _id: string; fullName: string };
  decisionNote?: string; note?: string;
}
const statusLabels: Record<string, string> = { pending: 'Chờ giảng viên xác nhận', accepted: 'Đã thiết lập lịch', rejected: 'Chưa được chấp nhận', cancelled: 'Đã hủy', expired: 'Đã quá thời gian đề xuất' };
export function LessonContinuityPanel() {
  const role = getStoredAuthUser()?.role;
  const [requests, setRequests] = useState<LessonRequestRecord[]>([]);
  const [enrollments, setEnrollments] = useState<ApiEnrollmentDto[]>([]);
  const [sessions, setSessions] = useState<ApiSessionDto[]>([]);
  const [enrollmentId, setEnrollmentId] = useState('');
  const [action, setAction] = useState('start');
  const [duration, setDuration] = useState(45);
  const [day, setDay] = useState('');
  const [slots, setSlots] = useState<{ startAt: string; studentLocalLabel: string }[]>([]);
  const [startAt, setStartAt] = useState('');
  const [note, setNote] = useState('');
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [r, e, s] = await Promise.all([
      apiJson<LessonRequestRecord[]>('/api/v1/lesson-requests'),
      apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
      apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=100'),
    ]);
    if (r.ok) setRequests(r.data); else setMessage(r.message);
    if (e.ok) { setEnrollments(e.data.filter((item) => item.status === 'active')); setEnrollmentId((current) => current || e.data.find((item) => item.status === 'active')?.id || ''); }
    if (s.ok) setSessions(s.data.items);
  }, []);
  useEffect(() => {
    void load();
    const token = getAccessToken();
    const socket = token ? io('/', { auth: { token }, transports: ['websocket', 'polling'] }) : null;
    const refresh = () => void load();
    socket?.on('booking:availability-changed', refresh);
    socket?.on('classroom:session:updated', refresh);
    window.addEventListener('learning-updated', refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => { window.clearInterval(timer); window.removeEventListener('learning-updated', refresh); socket?.disconnect(); };
  }, [load]);
  const enrollment = enrollments.find((item) => item.id === enrollmentId);
  const inPackage = sessions.filter((session) => session.enrollmentId === enrollmentId);
  const upcoming = inPackage.find((session) => session.status === 'scheduled' || session.status === 'in_progress');
  const completed = [...inPackage].filter((session) => session.status === 'completed').sort((a, b) => b.startAt.localeCompare(a.startAt))[0];
  const source = upcoming ?? completed;
  useEffect(() => {
    if (enrollment?.durationMinutes) {
      setDuration(enrollment.durationMinutes);
    }
  }, [enrollment?.id, enrollment?.durationMinutes]);
  useEffect(() => { setAction(upcoming ? 'reschedule' : completed ? 'continue' : 'start'); }, [upcoming?.id, completed?.id, enrollmentId]);
  useEffect(() => {
    let active = true; setSlots([]); setStartAt('');
    if (!enrollment?.teacherId || !day) return;
    const minutes = action === 'reschedule' ? upcoming?.durationMinutes ?? duration : duration;
    const from = new Date(`${day}T00:00:00`).toISOString();
    void apiJson<{ slots: { startAt: string; studentLocalLabel: string }[] }>(`/api/v1/sessions/available-slots?teacherId=${enrollment.teacherId}&from=${encodeURIComponent(from)}&days=7&durationMinutes=${minutes}`)
      .then((res) => { if (active) { if (res.ok) setSlots(res.data.slots); else setMessage(res.message); } });
    return () => { active = false; };
  }, [enrollment?.teacherId, day, duration, action, upcoming?.durationMinutes]);
  async function send() {
    setBusy(true); setMessage('');
    const response = await apiJson('/api/v1/lesson-requests', { method: 'POST', body: JSON.stringify({
      enrollmentId, action, sourceSessionId: action === 'start' ? undefined : source?.id,
      startAt: ['start', 'change', 'reschedule'].includes(action) ? startAt || undefined : undefined,
      durationMinutes: action === 'reschedule' ? undefined : duration, note,
    }) });
    setBusy(false);
    if (!response.ok) { setMessage(response.message); return; }
    setMessage(action === 'continue' || action === 'pause' ? 'Lịch tiếp theo đã được thiết lập.' : 'Đã gửi đề xuất cho giảng viên. Lịch chỉ được tạo sau khi giảng viên xác nhận.');
    await load(); window.dispatchEvent(new Event('learning-updated'));
  }
  async function decide(id: string, accepted: boolean) {
    setBusy(true);
    const res = await apiJson(`/api/v1/lesson-requests/${id}/decision`, { method: 'POST', body: JSON.stringify({ accepted, note: decisionNotes[id] || '' }) });
    setBusy(false); setMessage(res.ok ? 'Đã cập nhật yêu cầu.' : res.message);
    if (res.ok) { await load(); window.dispatchEvent(new Event('learning-updated')); }
  }
  const pending = requests.filter((r) => r.status === 'pending');
  return <Panel className="continuity-panel">
    <h2 className="text-xl font-bold">Đồng hành theo lộ trình</h2>
    <p>Đăng ký buổi đầu cùng giảng viên; sau mỗi buổi, giữ lịch tuần sau, đề xuất lịch khác hoặc nghỉ một tuần.</p>
    {message && <p role="status" className="continuity-message">{message}</p>}
    {role === 'student' && (enrollments.length ? <div className="continuity-grid">
      <label>Gói học<select value={enrollmentId} onChange={(e) => setEnrollmentId(e.target.value)}>{enrollments.map((item) => <option value={item.id} key={item.id}>{item.packageName} · {item.teacherName}</option>)}</select></label>
      <label>Buổi tiếp theo<select value={action} onChange={(e) => setAction(e.target.value)}>
        {upcoming ? <option value="reschedule">Đề xuất đổi buổi đã đặt</option> : completed ? <><option value="continue">Giữ lịch tuần tiếp theo</option><option value="change">Đề xuất khung giờ khác</option><option value="pause">Nghỉ tuần kế tiếp, học lại tuần sau nữa</option></> : <option value="start">Đăng ký buổi đầu, chờ giảng viên duyệt</option>}
      </select></label>
      {!['continue', 'pause'].includes(action) && <>
        <label>Thời lượng<select value={action === 'reschedule' ? upcoming?.durationMinutes ?? duration : duration} onChange={(e) => setDuration(Number(e.target.value))} disabled={action === 'reschedule'}>{Array.from(new Set([...(enrollment?.durationMinutes ? [enrollment.durationMinutes] : []), 45, 60, 90, 120, ...(action === 'reschedule' && upcoming ? [upcoming.durationMinutes] : [])])).sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m} phút</option>)}</select></label>
        <label>Xem lịch từ ngày<input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
        <label>Khung giờ còn trống<select value={startAt} onChange={(e) => setStartAt(e.target.value)}><option value="">Chọn giờ trống trong 7 ngày</option>{slots.map((slot) => <option key={slot.startAt} value={slot.startAt}>{slot.studentLocalLabel || new Date(slot.startAt).toLocaleString('vi-VN')}</option>)}</select></label>
      </>}
      <label>Lời nhắn<textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></label>
      {upcoming?.status === 'in_progress' && <p>Buổi học đang diễn ra. Bạn có thể chọn lịch tiếp nối sau khi buổi này kết thúc.</p>}
      <Button onClick={() => void send()} disabled={busy || upcoming?.status === 'in_progress' || (['start', 'change', 'reschedule'].includes(action) && !startAt)}> {busy ? 'Đang xử lý…' : 'Xác nhận lựa chọn'}</Button>
      <p>Yêu cầu chờ duyệt chưa giữ chỗ hay trừ buổi. Lịch và số dư được kiểm tra lại khi giảng viên chấp nhận.</p>
    </div> : <p>Cần gói học đã thanh toán với giảng viên để đăng ký đồng hành. Học thử và đặt buổi thông thường vẫn nằm trong Lịch học.</p>)}
    <h3 className="font-bold">Yêu cầu chờ xác nhận ({pending.length})</h3>
    {pending.length === 0 && <p>Không có yêu cầu đang chờ.</p>}
    {pending.map((request) => <article className="continuity-record" key={request._id}>
      <strong>{role === 'student' ? request.teacherId.fullName : request.studentId.fullName}</strong>
      <p>{new Date(request.startAt).toLocaleString('vi-VN')} · {request.durationMinutes} phút</p><p>{request.note}</p>
      {role !== 'student' ? <><label>Phản hồi<input value={decisionNotes[request._id] || ''} onChange={(e) => setDecisionNotes({ ...decisionNotes, [request._id]: e.target.value })} /></label>
        <Button disabled={busy} onClick={() => void decide(request._id, true)}>Chấp nhận và tạo lịch</Button><Button disabled={busy} variant="secondary" onClick={() => void decide(request._id, false)}>Từ chối</Button></>
        : <Button disabled={busy} variant="secondary" onClick={async () => { setBusy(true); const res = await apiJson(`/api/v1/lesson-requests/${request._id}/cancel`, { method: 'POST' }); setBusy(false); if (res.ok) await load(); else setMessage(res.message); }}>Hủy yêu cầu</Button>}
    </article>)}
    <details><summary>Lịch sử yêu cầu</summary>{requests.filter((r) => r.status !== 'pending').map((r) => <p key={r._id}>{new Date(r.startAt).toLocaleString('vi-VN')} · {statusLabels[r.status]} {r.decisionNote && `· ${r.decisionNote}`}</p>)}</details>
  </Panel>;
}
