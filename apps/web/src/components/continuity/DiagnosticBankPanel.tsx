import { useCallback, useEffect, useState } from 'react';
import { apiJson } from '@/lib/apiClient';
import { Panel } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
interface Question { id: string; target: string; level: string; skill: string; prompt: string; options: string[]; correct: number; active: boolean }
const blank: Question = { id: '', target: 'B1', level: 'B1', skill: 'grammar', prompt: '', options: ['', '', '', ''], correct: 0, active: true };
export function DiagnosticBankPanel() {
  const [items, setItems] = useState<Question[]>([]); const [form, setForm] = useState<Question>(blank);
  const [filter, setFilter] = useState('B1'); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await apiJson<Question[]>('/api/v1/learning-paths/level-bank'); if (r.ok) setItems(r.data); else setMessage(r.message); }, []);
  useEffect(() => { void load(); }, [load]);
  return <Panel className="continuity-panel"><h2 className="text-xl font-bold">Ngân hàng kiểm tra trình độ ({items.length} câu)</h2>
    <details><summary>Quản lý câu hỏi tự động</summary><p>Thay đổi câu hỏi chỉ áp dụng cho lượt kiểm tra mới. Bài đang làm và lịch sử giữ nguyên nội dung đã giao.</p>
      {message && <p role="status">{message}</p>}
      <form className="continuity-grid" onSubmit={async (e) => { e.preventDefault(); setBusy(true);
        const r = await apiJson(`/api/v1/learning-paths/level-bank${form.id ? `/${form.id}` : ''}`, { method: form.id ? 'PUT' : 'POST', body: JSON.stringify(form) }); setBusy(false);
        setMessage(r.ok ? 'Đã lưu câu hỏi.' : r.message); if (r.ok) { setForm(blank); await load(); }
      }}>
        <label>Mức đề<select value={form.target} onChange={(e) => { const target = e.target.value; setForm({ ...form, target, level: target === 'IELTS 5.5' ? 'B1' : target === 'IELTS 6.5' ? 'B2' : target === 'IELTS 7.5' ? 'C1' : target }); }}>{['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'IELTS 5.5', 'IELTS 6.5', 'IELTS 7.5'].map((t) => <option key={t}>{t}</option>)}</select></label>
        <label>Kỹ năng<select value={form.skill} onChange={(e) => setForm({ ...form, skill: e.target.value })}>{[['grammar', 'Ngữ pháp'], ['vocabulary', 'Từ vựng'], ['reading', 'Đọc'], ['writing', 'Nhận diện cấu trúc viết']].map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
        <label>Nội dung câu hỏi<textarea required minLength={5} value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} /></label>
        {form.options.map((option, i) => <label key={i}>Phương án {i + 1}<input required value={option} onChange={(e) => setForm({ ...form, options: form.options.map((o, j) => j === i ? e.target.value : o) })} /></label>)}
        <label>Đáp án<select value={form.correct} onChange={(e) => setForm({ ...form, correct: Number(e.target.value) })}>{form.options.map((_, i) => <option key={i} value={i}>Phương án {i + 1}</option>)}</select></label>
        <label className="continuity-option"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />Đang sử dụng</label>
        <Button type="submit" disabled={busy}>{form.id ? 'Lưu thay đổi' : 'Thêm câu hỏi'}</Button><Button type="button" variant="secondary" onClick={() => setForm(blank)}>Soạn câu mới</Button>
      </form>
      <label>Lọc trình độ<select value={filter} onChange={(e) => setFilter(e.target.value)}>{['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'IELTS 5.5', 'IELTS 6.5', 'IELTS 7.5'].map((t) => <option key={t}>{t}</option>)}</select></label>
      <div className="continuity-test">{items.filter((q) => q.target === filter).map((q) => <article className="continuity-record" key={q.id}><p>{q.prompt} · {q.active ? 'Đang dùng' : 'Đã ngưng'}</p><Button variant="secondary" onClick={() => setForm({ ...q, options: [...q.options] })}>Chỉnh câu hỏi</Button></article>)}</div>
    </details>
  </Panel>;
}
