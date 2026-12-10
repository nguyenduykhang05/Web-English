import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LoadingSkeleton } from '@/components/ui/States';

const BookingPage = lazy(() => import('./BookingPage'));
const HomeworkPage = lazy(() => import('./HomeworkPage'));
const LearningPathPage = lazy(() => import('./LearningPathPage'));

type ClassHubTab = 'schedule' | 'homework' | 'plan';

export default function StudentClassHubPage() {
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab');
  const tab: ClassHubTab =
    rawTab === 'homework' || rawTab === 'plan' || rawTab === 'schedule' ? rawTab : 'schedule';

  const setTab = (next: ClassHubTab) => {
    setParams({ tab: next }, { replace: true });
  };

  return (
    <div className="workspace-stack">
      <div className="ws-subtabs" role="tablist" aria-label="Phân mục Lớp học 1-1">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'schedule'}
          onClick={() => setTab('schedule')}
        >
          Lịch học &amp; Vào lớp
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'homework'}
          onClick={() => setTab('homework')}
        >
          Bài tập giáo viên giao
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'plan'}
          onClick={() => setTab('plan')}
        >
          Kế hoạch 1-1
        </button>
      </div>

      <Suspense fallback={<LoadingSkeleton rows={4} />}>
        {tab === 'schedule' && <BookingPage />}
        {tab === 'homework' && <HomeworkPage embedded />}
        {tab === 'plan' && <LearningPathPage forcedTab="plan" embedded />}
      </Suspense>
    </div>
  );
}
