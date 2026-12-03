import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, ClipboardCheck, Clock, Grid3X3 } from 'lucide-react';
import { apiJson } from '@/lib/apiClient';
import { Panel } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';

interface Attempt {
  id: string;
  initial: boolean;
  expiresAt: string;
  questions: { id: string; prompt: string; options: string[] }[];
}
interface TestResult {
  level: string;
  percent: number;
  correct: number;
  total: number;
  notice: string;
  pathProposalCreated?: boolean;
  pathNotice?: string;
}
interface Overview {
  initial: boolean;
  bankSize: number;
  history: { _id: string; submittedAt: string; result: TestResult }[];
}
export function LevelAssessmentPanel({ onChanged }: { onChanged?: () => void }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [questionIndex, setQuestionIndex] = useState(0);
  const [mode, setMode] = useState('general');
  const [target, setTarget] = useState('B2');
  const [result, setResult] = useState<TestResult | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const response = await apiJson<Overview>('/api/v1/learning-paths/level-tests');
    if (response.ok) setOverview(response.data);
    else setMessage(response.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const start = async () => {
    setBusy(true);
    const response = await apiJson<Attempt>('/api/v1/learning-paths/level-tests/start', {
      method: 'POST',
      body: JSON.stringify({ mode, target: mode === 'targeted' ? target : undefined }),
    });
    setBusy(false);
    if (response.ok && response.data.questions.length) {
      setAttempt(response.data);
      setQuestionIndex(0);
      setAnswers({});
      setResult(null);
      setMessage('');
    } else setMessage(response.ok ? 'Chưa có câu hỏi. Vui lòng thử lại.' : response.message);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!attempt || Object.keys(answers).length !== attempt.questions.length) return;
    setBusy(true);
    const response = await apiJson<TestResult>(
      '/api/v1/learning-paths/level-tests/' + attempt.id + '/submit',
      { method: 'POST', body: JSON.stringify({ answers }) },
    );
    setBusy(false);
    if (response.ok) {
      setResult(response.data);
      setAttempt(null);
      setMessage('');
      await load();
      onChanged?.();
      window.dispatchEvent(new Event('learning-updated'));
    } else setMessage(response.message);
  };
  const question = attempt?.questions[questionIndex];
  const answered = Object.keys(answers).length;
  return (
    <Panel className="workspace-panel" id="assessment-panel">
      <div className="workspace-section-title">
        <h2>{overview?.initial ? 'Kiểm tra đầu vào' : 'Kiểm tra trình độ'}</h2>
        <span className="workspace-status">
          <Clock size={13} className="inline mr-1" />
          45 phút
        </span>
      </div>
      {message && (
        <p role="alert" className="continuity-message">
          {message}
        </p>
      )}
      {!attempt && !result && (
        <p className="text-sm text-ink-secondary mb-5">
          {mode === 'targeted' && !overview?.initial
            ? '15 câu theo trình độ bạn chọn.'
            : '30 câu để xác định trình độ hiện tại.'}
        </p>
      )}
      {!attempt && (
        <div className="space-y-4">
          {!overview?.initial && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant={mode === 'general' ? 'primary' : 'secondary'}
                onClick={() => setMode('general')}
              >
                Tổng quát
              </Button>
              <Button
                variant={mode === 'targeted' ? 'primary' : 'secondary'}
                onClick={() => setMode('targeted')}
              >
                Theo trình độ
              </Button>
              {mode === 'targeted' && (
                <label className="sr-only" htmlFor="assessment-target">
                  Trình độ muốn thử
                </label>
              )}
              {mode === 'targeted' && (
                <select
                  id="assessment-target"
                  value={target}
                  onChange={(event) => setTarget(event.target.value)}
                  className="p-2 border border-hairline bg-surface rounded-lg"
                >
                  {['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'IELTS 5.5', 'IELTS 6.5', 'IELTS 7.5'].map(
                    (level) => (
                      <option key={level}>{level}</option>
                    ),
                  )}
                </select>
              )}
            </div>
          )}
          <Button disabled={busy || !overview} onClick={() => void start()}>
            <ClipboardCheck size={17} />
            {busy ? 'Đang mở…' : result ? 'Làm bài khác' : 'Bắt đầu kiểm tra'}
            <ArrowRight size={16} />
          </Button>
        </div>
      )}
      {attempt && question && (
        <form onSubmit={(event) => void submit(event)}>
          <div className="assessment-toolbar">
            <strong>
              Câu {questionIndex + 1} / {attempt.questions.length}
            </strong>
            <span>{answered} câu đã trả lời</span>
            <span>
              Hạn nộp{' '}
              {new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' }).format(
                new Date(attempt.expiresAt),
              )}
            </span>
          </div>
          <progress
            className="assessment-progress"
            aria-label="Tiến độ làm bài"
            value={answered}
            max={attempt.questions.length}
          />
          <fieldset className="assessment-question mt-6">
            <legend>{question.prompt}</legend>
            {question.options.map((option, index) => (
              <label className="assessment-option" key={question.id + '-' + index}>
                <input
                  type="radio"
                  name={question.id}
                  checked={answers[question.id] === index}
                  onChange={() => setAnswers({ ...answers, [question.id]: index })}
                />
                <span>{option}</span>
              </label>
            ))}
          </fieldset>
          <div className="assessment-actions">
            <Button
              variant="secondary"
              disabled={busy || questionIndex === 0}
              onClick={() => setQuestionIndex(questionIndex - 1)}
            >
              <ArrowLeft size={16} />
              Câu trước
            </Button>
            {questionIndex < attempt.questions.length - 1 ? (
              <Button disabled={busy} onClick={() => setQuestionIndex(questionIndex + 1)}>
                Câu tiếp
                <ArrowRight size={16} />
              </Button>
            ) : answered === attempt.questions.length ? (
              <Button type="submit" disabled={busy}>
                {busy ? 'Đang nộp…' : 'Nộp bài'}
              </Button>
            ) : (
              <Button
                onClick={() =>
                  setQuestionIndex(
                    attempt.questions.findIndex((item) => answers[item.id] === undefined),
                  )
                }
              >
                Làm {attempt.questions.length - answered} câu còn thiếu
              </Button>
            )}
          </div>
          <details className="workspace-disclosure">
            <summary>
              <Grid3X3 size={14} className="inline mr-2" />
              Danh sách câu hỏi
            </summary>
            <div className="assessment-question-map">
              {attempt.questions.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  aria-label={'Đến câu ' + (index + 1)}
                  aria-current={index === questionIndex ? 'step' : undefined}
                  className={answers[item.id] !== undefined ? 'is-answered' : ''}
                  onClick={() => setQuestionIndex(index)}
                >
                  {index + 1}
                </button>
              ))}
            </div>
          </details>
        </form>
      )}
      {result && (
        <div role="status" className="continuity-message mt-5">
          <strong>
            {result.level} · {result.correct}/{result.total} câu đúng
          </strong>
          <p>{result.notice}</p>
          {result.pathNotice && <p>{result.pathNotice}</p>}
        </div>
      )}
      {!attempt && (
        <details className="workspace-disclosure">
          <summary>Lịch sử kiểm tra</summary>
          {overview?.history.length ? (
            overview.history.map((item) => (
              <p key={item._id} className="py-2 text-sm">
                {new Date(item.submittedAt).toLocaleDateString('vi-VN')} · {item.result.level} ·{' '}
                {item.result.percent}%
              </p>
            ))
          ) : (
            <p className="text-sm text-ink-secondary">Chưa có bài kiểm tra.</p>
          )}
        </details>
      )}
    </Panel>
  );
}
