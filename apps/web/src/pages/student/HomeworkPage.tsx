import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookOpen, Headphones, Send } from 'lucide-react';
import { apiJson, type ApiHomeworkDto } from '@/lib/apiClient';
import { SKILL_LABELS } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Panel } from '@/components/ui/Panel';
import { EmptyState, ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { PracticeHeading } from '@/components/ui/LearningActivities';

const VocabPracticePage = lazy(() => import('./VocabPracticePage'));
const AudioLabPage = lazy(() => import('./AudioLabPage'));

export default function HomeworkPage() {
  const [params] = useSearchParams();
  const tab = params.get('tab');
  if (tab === 'vocab' || tab === 'audio' || tab === 'ipa') {
    return (
      <Suspense fallback={<LoadingSkeleton rows={2} />}>
        {tab === 'vocab' ? <VocabPracticePage defaultCategory="session_notes" /> :
          <AudioLabPage initialTab={tab === 'ipa' ? 'ipa' : 'media'}
            initialMediaMode={tab === 'audio' ? 'shadowing' : undefined}
            initialLessonId={params.get('lesson') ?? undefined} />}
      </Suspense>
    );
  }
  return <Assignments />;
}

function needsWork(item: ApiHomeworkDto) {
  return item.status === 'assigned' || item.status === 'overdue';
}

function Assignments() {
  const { lang, pushToast } = useUIStore();
  const vi = lang === 'vi';
  const [params, setParams] = useSearchParams();
  const sent = params.get('list') === 'sent';
  const setList = (nextList: 'todo' | 'sent') => {
    const next = new URLSearchParams(params);
    if (nextList === 'sent') next.set('list', 'sent');
    else next.delete('list');
    setParams(next, { replace: true });
  };
  const [items, setItems] = useState<ApiHomeworkDto[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [active, setActive] = useState<ApiHomeworkDto | null>(null);
  const [note, setNote] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);

  const loadHomework = useCallback(async () => {
    setLoadFailed(false);
    const res = await apiJson<ApiHomeworkDto[]>('/api/v1/curriculum/homework');
    if (res.ok) setItems(res.data);
    else setLoadFailed(true);
  }, []);
  useEffect(() => { void loadHomework(); }, [loadHomework]);

  const open = (item: ApiHomeworkDto) => {
    setActive(item);
    setNote(item.submittedNote ?? '');
    setAnswers(Object.fromEntries((item.submittedAnswers ?? []).map(a => [a.questionId, a.answer])));
  };
  const save = async () => {
    if (!active || active.status === 'graded' || sending) return;
    setSending(true);
    const res = await apiJson<ApiHomeworkDto>(`/api/v1/curriculum/homework/${active.id}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        note: note.trim() || undefined,
        audioUrl: active.audioUrl,
        answers: Object.entries(answers).map(([questionId, answer]) => ({ questionId, answer })),
      }),
    });
    setSending(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: vi ? 'Chưa gửi được bài' : 'Could not send your work', description: res.message });
      return;
    }
    setItems(current => current?.map(item => item.id === res.data.id ? res.data : item) ?? null);
    setActive(null);
    setList('sent');
    pushToast({ tone: 'success', title: vi ? 'Đã gửi bài cho thầy cô' : 'Homework sent', description: active.title });
  };

  const visible = items?.filter(item => sent ? !needsWork(item) : needsWork(item));
  const readOnly = active?.status === 'graded';
  const canSend = active?.homeworkType === 'multiple_choice'
    ? Boolean(active.questions.length && active.questions.every((q) => answers[q.id]))
    : Boolean(note.trim() || Object.values(answers).some(answer => answer.trim()));
  return (
    <div className="study-flow school-practice">
      <PracticeHeading activity="homework" />
      <div className="study-segment" role="group" aria-label={vi ? 'Danh sách bài tập' : 'Assignment list'}>
        <button type="button" aria-pressed={!sent} onClick={() => setList('todo')}>
          {vi ? 'Cần làm' : 'To do'} {items && <span>{items.filter(needsWork).length}</span>}
        </button>
        <button type="button" aria-pressed={sent} onClick={() => setList('sent')}>{vi ? 'Đã gửi' : 'Sent'}</button>
      </div>
      {loadFailed ? <ErrorNotice message={vi ? 'Chưa tải được bài tập của em.' : 'Your homework could not be loaded.'} onRetry={() => void loadHomework()} />
        : !visible ? <LoadingSkeleton rows={2} />
        : !visible.length ? <EmptyState
          title={sent ? (vi ? 'Em chưa gửi bài nào' : 'No submissions yet') : (vi ? 'Em không có bài cần làm' : 'No homework to do')}
          hint={sent ? (vi ? 'Bài em gửi và nhận xét của thầy cô sẽ ở đây.' : 'Your submissions and feedback appear here.') : (vi ? 'Bài mới sẽ xuất hiện khi thầy cô giao cho em.' : 'New assignments appear here when your teacher sends them.')} />
        : visible.map(item => (
          <Panel key={item.id} className="study-assignment">
            <div>
              <h2>{item.title}</h2>
              <p>{sent ? (item.status === 'graded' ? (vi ? 'Đã chấm' : 'Graded') : (vi ? 'Đã nộp · Chờ chấm' : 'Sent · Awaiting feedback')) : SKILL_LABELS[item.skillFocus][lang]}</p>
            </div>
            {item.status === 'graded' && <Badge tone="completed">{item.score}/{item.maxScore}</Badge>}
            {!sent && (item.practiceMediaId || ['speaking', 'listening', 'pronunciation'].includes(item.skillFocus)) &&
              <Link className="study-text-action" to={'/student/lab' + (item.practiceMediaId ? '?lesson=' + encodeURIComponent(item.practiceMediaId) : '')}>
                <Headphones aria-hidden="true" />{vi ? 'Nghe trước khi làm' : 'Listen before starting'}
              </Link>}
            <Button variant={sent ? 'secondary' : 'primary'} onClick={() => open(item)}>
              <BookOpen aria-hidden="true" />{sent ? (vi ? 'Xem bài đã gửi' : 'View submission') : (vi ? 'Làm bài' : 'Start assignment')}
            </Button>
          </Panel>
        ))}
      <Modal open={Boolean(active)} onClose={() => { if (!sending) setActive(null); }} title={active?.title ?? ''}>
        {active && <div className="space-y-4">
          <p>{active.prompt}</p>
          <fieldset disabled={readOnly || sending} className="space-y-4">
            {(active.questions ?? []).map((q, i) => (
              <div key={q.id} className="study-question">
                <p id={`prompt-${q.id}`}>{vi ? 'Câu' : 'Question'} {i + 1}. {q.prompt}</p>
                {q.options?.length ? (
                  <div role="radiogroup" aria-labelledby={`prompt-${q.id}`}>
                    {q.options.map(option => <label key={option}>
                      <input type="radio" name={q.id} checked={answers[q.id] === option}
                        onChange={() => setAnswers(previous => ({ ...previous, [q.id]: option }))} />{option}
                    </label>)}
                  </div>
                ) : <input type="text" aria-labelledby={`prompt-${q.id}`} value={answers[q.id] ?? ''}
                  onChange={event => setAnswers({ ...answers, [q.id]: event.target.value })} />}
              </div>
            ))}
            <label className="study-note" htmlFor="hw-note">
              {active.questions?.length ? (vi ? 'Lời nhắn cho thầy cô (nếu có)' : 'Note for your teacher (optional)') : (vi ? 'Bài làm của em' : 'Your answer')}
              <textarea id="hw-note" rows={3} value={note} onChange={event => setNote(event.target.value)} />
            </label>
          </fieldset>
          {active.audioUrl && <audio aria-label={vi ? 'Bản ghi âm của em' : 'Your recording'} controls preload="none" src={active.audioUrl} />}
          {active.teacherFeedback && <p><strong>{vi ? 'Thầy cô nhận xét' : 'Teacher feedback'}</strong><br />{active.teacherFeedback}</p>}
          {active.autoSuggestedScore !== undefined && <p>{active.homeworkType === 'multiple_choice' && readOnly ? 'Điểm hệ thống tự chấm' : vi ? 'Điểm gợi ý' : 'Suggested score'} · {active.autoSuggestedScore}/{active.maxScore}</p>}
          {readOnly && active.questions.map((q, i) => q.correctAnswer && <p key={q.id}>Câu {i + 1}: {answers[q.id] === q.correctAnswer ? 'Đúng' : 'Chưa đúng'} · Đáp án: {q.correctAnswer}</p>)}
          <div className="study-actions">
            <Button variant="secondary" disabled={sending} onClick={() => setActive(null)}>{vi ? 'Đóng' : 'Close'}</Button>
            {!readOnly && <Button disabled={!canSend || sending} onClick={() => void save()}><Send aria-hidden="true" />
              {sending ? (vi ? 'Đang gửi…' : 'Sending…') : (vi ? 'Gửi bài cho giáo viên' : 'Send to teacher')}
            </Button>}
          </div>
        </div>}
      </Modal>
    </div>
  );
}
