import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, Headphones } from 'lucide-react';
import { apiJson, type ApiHomeworkDto } from '@/lib/apiClient';
import { SKILL_LABELS } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { EmptyState, ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { PracticeHeading } from '@/components/ui/LearningActivities';

const VocabPracticePage = lazy(() => import('./VocabPracticePage'));
const AudioLabPage = lazy(() => import('./AudioLabPage'));

export default function HomeworkPage({ embedded = false }: { embedded?: boolean } = {}) {
  const [params] = useSearchParams();
  const tab = params.get('tab');
  if (tab === 'vocab' || tab === 'audio' || tab === 'ipa') {
    return (
      <Suspense fallback={<LoadingSkeleton rows={2} />}>
        {tab === 'vocab' ? (
          <VocabPracticePage defaultCategory="session_notes" />
        ) : (
          <AudioLabPage
            initialTab={tab === 'ipa' ? 'ipa' : 'media'}
            initialMediaMode={tab === 'audio' ? 'shadowing' : undefined}
            initialLessonId={params.get('lesson') ?? undefined}
          />
        )}
      </Suspense>
    );
  }
  return <Assignments embedded={embedded} />;
}

function needsWork(item: ApiHomeworkDto) {
  return item.status === 'assigned' || item.status === 'overdue';
}

function Assignments({ embedded = false }: { embedded?: boolean }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const sent = params.get('list') === 'sent';
  const [items, setItems] = useState<ApiHomeworkDto[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const loadHomework = useCallback(async () => {
    setLoadFailed(false);
    const res = await apiJson<ApiHomeworkDto[]>('/api/v1/curriculum/homework');
    if (res.ok) setItems(res.data);
    else setLoadFailed(true);
  }, []);

  useEffect(() => {
    void loadHomework();
  }, [loadHomework]);

  const visible = items?.filter((item) => (sent ? !needsWork(item) : needsWork(item)));

  return (
    <div className="study-flow school-practice">
      {!embedded && <PracticeHeading activity="homework" />}
      <div className="study-segment" role="group" aria-label="Danh sách bài tập">
        <button
          type="button"
          aria-pressed={!sent}
          onClick={() => {
            const next = new URLSearchParams(params);
            next.delete('list');
            setParams(next, { replace: true });
          }}
        >
          Cần làm {items && <span>{items.filter(needsWork).length}</span>}
        </button>
        <button
          type="button"
          aria-pressed={sent}
          onClick={() => {
            const next = new URLSearchParams(params);
            next.set('list', 'sent');
            setParams(next, { replace: true });
          }}
        >
          Đã gửi
        </button>
      </div>

      {loadFailed ? (
        <ErrorNotice message="Chưa tải được bài tập của em." onRetry={() => void loadHomework()} />
      ) : !visible ? (
        <LoadingSkeleton rows={2} />
      ) : !visible.length ? (
        <EmptyState
          title={sent ? 'Em chưa gửi bài nào' : 'Em không có bài cần làm'}
          hint={
            sent
              ? 'Bài em gửi và nhận xét của thầy cô sẽ ở đây.'
              : 'Bài mới sẽ xuất hiện khi thầy cô giao cho em.'
          }
        />
      ) : (
        visible.map((item) => {
          const qCount = item.questions?.length ?? 0;
          const mins = item.durationMinutes ?? (qCount >= 10 ? 30 : 15);
          return (
            <Panel key={item.id} className="study-assignment">
              <div>
                <h2>{item.title}</h2>
                <p>
                  {sent
                    ? item.status === 'graded'
                      ? 'Đã chấm'
                      : 'Đã nộp · Chờ chấm'
                    : SKILL_LABELS[item.skillFocus].vi}
                  {qCount > 0 ? ` · ${qCount} câu hỏi · ${mins} phút` : ''}
                </p>
              </div>
              {item.status === 'graded' && (
                <Badge tone="completed">
                  {item.score}/{item.maxScore}
                </Badge>
              )}
              {!sent &&
                (item.practiceMediaId ||
                  ['speaking', 'listening', 'pronunciation'].includes(item.skillFocus)) && (
                  <Link
                    className="study-text-action"
                    to={
                      '/student/lab' +
                      (item.practiceMediaId
                        ? '?lesson=' + encodeURIComponent(item.practiceMediaId)
                        : '')
                    }
                  >
                    <Headphones aria-hidden="true" />
                    Nghe trước khi làm
                  </Link>
                )}
              <Button
                variant={sent ? 'secondary' : 'primary'}
                onClick={() => navigate(`/homework/${item.id}`)}
              >
                <BookOpen aria-hidden="true" />
                {sent ? 'Xem bài đã gửi' : 'Làm bài'}
              </Button>
            </Panel>
          );
        })
      )}
    </div>
  );
}
