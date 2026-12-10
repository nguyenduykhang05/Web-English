import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LoadingSkeleton } from '@/components/ui/States';

const AudioLabPage = lazy(() => import('./AudioLabPage'));
const StudentToolsPage = lazy(() => import('./StudentToolsPage'));

type PracticeHubTab = 'media' | 'ipa' | 'tools';

export default function StudentPracticeHubPage() {
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab');
  const tab: PracticeHubTab =
    rawTab === 'ipa' || rawTab === 'tools' || rawTab === 'media' ? rawTab : 'media';

  const setTab = (next: PracticeHubTab) => {
    setParams({ tab: next }, { replace: true });
  };

  const rawMode = params.get('mode');
  const mediaMode =
    rawMode === 'listen' || rawMode === 'dictation' || rawMode === 'shadowing' || rawMode === 'guide'
      ? rawMode
      : undefined;

  return (
    <div className="workspace-stack">
      <div className="ws-subtabs" role="tablist" aria-label="Phân mục Phòng luyện tập">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'media'}
          onClick={() => setTab('media')}
        >
          Nghe chép &amp; Nói theo
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'ipa'}
          onClick={() => setTab('ipa')}
        >
          Phát âm IPA
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'tools'}
          onClick={() => setTab('tools')}
        >
          Công cụ AI &amp; Tra từ
        </button>
      </div>

      <Suspense fallback={<LoadingSkeleton rows={4} />}>
        {tab === 'media' && (
          <AudioLabPage
            key="media"
            initialTab="media"
            initialMediaMode={mediaMode}
            initialLessonId={params.get('lesson') ?? undefined}
            embedded
          />
        )}
        {tab === 'ipa' && <AudioLabPage key="ipa" initialTab="ipa" embedded />}
        {tab === 'tools' && <StudentToolsPage embedded />}
      </Suspense>
    </div>
  );
}
