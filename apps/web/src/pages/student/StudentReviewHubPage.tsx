import { useSearchParams } from 'react-router-dom';
import VocabPracticePage from './VocabPracticePage';
import { ForumRoadmapHub, type RoadmapTrack } from '@/components/roadmap/ForumRoadmapHub';
import '@/components/roadmap/forumRoadmap.css';

export type ReviewHubTab = 'srs' | RoadmapTrack;

const REVIEW_TABS: { id: ReviewHubTab; label: string }[] = [
  { id: 'srs', label: 'Thẻ từ vựng' },
  { id: 'grammar', label: 'Ngữ pháp' },
  { id: 'vocab_topic', label: 'Từ vựng chủ đề' },
  { id: 'vocab_cefr', label: 'Từ vựng CEFR' },
];

export interface StudentReviewHubPageProps {
  defaultTab?: ReviewHubTab;
}

export default function StudentReviewHubPage({
  defaultTab = 'srs',
}: StudentReviewHubPageProps = {}) {
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab') ?? params.get('track') ?? '';
  const activeTab: ReviewHubTab =
    rawTab === 'srs' ||
    rawTab === 'grammar' ||
    rawTab === 'vocab_topic' ||
    rawTab === 'vocab_cefr'
      ? rawTab
      : defaultTab;

  const setTab = (nextTab: ReviewHubTab) => {
    const next = new URLSearchParams(params);
    next.set('tab', nextTab);
    next.delete('track');
    setParams(next, { replace: true });
  };

  return (
    <div className="review-hub-stack">
      <header className="review-hub-bar">
        <div className="review-hub-copy">
          <h1>Ôn tập kiến thức</h1>
        </div>

        <div className="ff-track-tabs" role="group" aria-label="Chọn nội dung ôn tập">
          {REVIEW_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={activeTab === tab.id}
              onClick={() => setTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {activeTab === 'srs' ? (
        <VocabPracticePage embedded />
      ) : (
        <ForumRoadmapHub controlledTrack={activeTab} hideTrackTabs />
      )}
    </div>
  );
}
