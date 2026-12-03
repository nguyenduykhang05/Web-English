import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiJson, ensureSessionAccessToken, type ApiCourseExamDto } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Panel } from '@/components/ui/Panel';
import { CourseResultDetails } from './CourseResultDetails';

export function StudentCourseExams() {
  const pushToast = useUIStore((state) => state.pushToast);
  const [exams, setExams] = useState<ApiCourseExamDto[]>([]);
  const [selected, setSelected] = useState<ApiCourseExamDto | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!await ensureSessionAccessToken('student')) return;
    const response = await apiJson<ApiCourseExamDto[]>('/api/v1/learning-paths/final-exams');
    if (response.ok) { setExams(response.data); setError(null); }
    else setError(response.message);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || submitting) return;
    setSubmitting(true);
    const response = await apiJson(`/api/v1/learning-paths/final-exams/${selected.id}/submit`, {
      method: 'POST', body: JSON.stringify({ studentNotes: notes.trim(),
        speakingAudioUrl: audioUrl.trim() || undefined,
        answers: selected.examQuestions.map((question) => ({ questionId: question.id, answer: answers[question.id] ?? '' })),
      }),
    });
    setSubmitting(false);
    if (!response.ok) {
      pushToast({ tone: 'danger', title: 'Không thể nộp bài kiểm tra', description: response.message });
      return;
    }
    pushToast({ tone: 'success', title: 'Đã nộp bài kiểm tra cuối khóa cho giảng viên' });
    setSelected(null);
    await load();
  };
  return (
    <Panel className="space-y-4">
      <h2 className="text-lg font-bold text-ink">Bài kiểm tra cuối khóa &amp; thi lại</h2>
      <p className="text-sm text-ink-secondary">Hoàn thành đề do giáo viên giao. Kết quả chính thức gồm Pass/Fail, nhận xét và hướng học tiếp theo.</p>
      {error ? <p role="alert" className="text-sm text-ink-secondary">{error} <Button size="sm" variant="secondary" onClick={() => void load()}>Thử lại</Button></p>
        : exams.length === 0 ? <p className="text-sm text-ink-muted">Chưa có bài kiểm tra cuối khóa được giao.</p>
          : <div className="space-y-4">{exams.map((exam) => <article key={exam.id} data-testid={`course-exam-${exam.id}`} className="border border-hairline rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap justify-between gap-3">
              <div><h3 className="font-semibold text-ink">{exam.title}</h3><p className="text-xs text-ink-muted">{exam.courseTitle} · Lần thi {exam.attemptNumber ?? 1} · Chuẩn đạt {exam.passingScore}/100</p></div>
              <Badge tone={exam.status === 'graded' ? exam.passed ? 'completed' : 'alert' : 'proposed'}>
                {exam.status === 'graded' ? `${exam.passed ? 'ĐẠT (PASS)' : 'CHƯA ĐẠT (FAIL)'} · ${exam.overallScore}/100`
                  : exam.status === 'submitted' ? 'Đã nộp · Chờ giáo viên chấm' : 'Chờ làm bài'}
              </Badge>
            </div>
            {exam.dueAt && <p className="text-xs text-ink-muted">Hạn nộp: {new Date(exam.dueAt).toLocaleString('vi-VN')}</p>}
            {exam.status === 'assigned' && <Button variant="primary" size="sm" onClick={() => {
              setSelected(exam); setAnswers({}); setNotes(''); setAudioUrl('');
            }}>Làm &amp; Nộp bài test cuối khóa</Button>}
            {exam.teacherEvaluation && <p className="text-sm text-ink-secondary">Nhận xét: {exam.teacherEvaluation}</p>}
            <CourseResultDetails exam={exam} />
          </article>)}</div>}
      <Modal open={Boolean(selected)} onClose={() => { if (!submitting) setSelected(null); }} title={selected?.title ?? 'Bài kiểm tra cuối khóa'}>
        {selected && <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <p className="whitespace-pre-wrap text-sm text-ink-secondary">{selected.instructions}</p>
          {selected.examQuestions.map((question) => <label key={question.id} className="block space-y-1 text-sm text-ink">
            <span>{question.prompt}</span>
            {question.options?.length ? <select required aria-label={question.prompt} value={answers[question.id] ?? ''}
              onChange={(event) => setAnswers((previous) => ({ ...previous, [question.id]: event.target.value }))}
              className="w-full p-2 rounded-lg border border-hairline bg-surface">
              <option value="">Chọn câu trả lời</option>{question.options.map((option) => <option key={option} value={option}>{option}</option>)}
            </select> : <textarea aria-label={question.prompt} rows={3} required maxLength={2000} value={answers[question.id] ?? ''}
              onChange={(event) => setAnswers((previous) => ({ ...previous, [question.id]: event.target.value }))}
              className="w-full p-3 rounded-lg border border-hairline bg-surface" />}
          </label>)}
          <label htmlFor="course-exam-notes" className="block text-sm text-ink">Ghi chú / nội dung trả lời bổ sung
            <textarea id="course-exam-notes" rows={3} maxLength={5000} value={notes} onChange={(event) => setNotes(event.target.value)} className="w-full mt-1 p-3 rounded-lg border border-hairline bg-surface" />
          </label>
          <label htmlFor="course-exam-audio" className="block text-sm text-ink">Liên kết bài ghi âm (nếu có)
            <input id="course-exam-audio" type="url" value={audioUrl} onChange={(event) => setAudioUrl(event.target.value)} className="w-full mt-1 p-2 rounded-lg border border-hairline bg-surface" />
          </label>
          <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="secondary" disabled={submitting} onClick={() => setSelected(null)}>Hủy</Button><Button type="submit" disabled={submitting}>{submitting ? 'Đang nộp…' : 'Nộp bài kiểm tra cuối khóa'}</Button></div>
        </form>}
      </Modal>
    </Panel>
  );
}
