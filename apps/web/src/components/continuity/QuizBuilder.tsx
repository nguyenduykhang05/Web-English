import { Button } from '@/components/ui/Button';
export interface QuizDraft { id: string; prompt: string; options: string[]; correctIndex: number }
export function QuizBuilder({ value, onChange }: { value: QuizDraft[]; onChange: (questions: QuizDraft[]) => void }) {
  const update = (index: number, next: QuizDraft) => onChange(value.map((item, i) => i === index ? next : item));
  return <fieldset className="continuity-panel"><legend className="font-bold">Câu hỏi và đáp án trắc nghiệm</legend>
    {value.map((q, index) => <div key={q.id} className="continuity-record"><label>Câu {index + 1}<textarea required minLength={2} value={q.prompt} onChange={(e) => update(index, { ...q, prompt: e.target.value })} /></label>
      {q.options.map((option, i) => <label key={i}>Phương án {String.fromCharCode(65 + i)}<input required value={option} onChange={(e) => update(index, { ...q, options: q.options.map((old, j) => i === j ? e.target.value : old) })} /></label>)}
      <label>Đáp án đúng<select value={q.correctIndex} onChange={(e) => update(index, { ...q, correctIndex: Number(e.target.value) })}>{q.options.map((_, i) => <option key={i} value={i}>Phương án {String.fromCharCode(65 + i)}</option>)}</select></label>
      <Button type="button" variant="secondary" onClick={() => onChange(value.filter((_, i) => i !== index))}>Xóa câu này</Button>
    </div>)}
    <Button type="button" variant="secondary" disabled={value.length >= 30} onClick={() => onChange([...value, { id: crypto.randomUUID(), prompt: '', options: ['', '', '', ''], correctIndex: 0 }])}>Thêm câu hỏi</Button>
  </fieldset>;
}
