import { BookOpen, Headphones, PencilLine, Shapes } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getStoredAuthUser } from '@/lib/apiClient';
import { learningDestinations, learningEntry } from '@/lib/learningDestinations';
import { useUIStore } from '@/stores/useUIStore';
import { SectionBanner } from './SectionBanner';

const activities = [
  {
    id: 'words',
    vi: 'Học từ mới',
    en: 'Learn new words',
    hintVi: 'Lật thẻ và đọc từ tiếng Anh.',
    hintEn: 'Flip a card and say the word.',
    icon: BookOpen,
  },
  {
    id: 'listen',
    vi: 'Luyện nghe',
    en: 'Listen and repeat',
    hintVi: 'Lắng nghe từng câu và đọc theo.',
    hintEn: 'Listen to a sentence and say it back.',
    icon: Headphones,
  },
  {
    id: 'homework',
    vi: 'Làm bài tập',
    en: 'Do my homework',
    hintVi: 'Làm bài giáo viên giao và xem nhận xét.',
    hintEn: 'Open the work your teacher sent.',
    icon: PencilLine,
  },
] as const;

export function PracticeHeading({
  activity,
  embedded = false,
}: {
  activity: (typeof activities)[number]['id'];
  embedded?: boolean;
}) {
  const vi = useUIStore((s) => s.lang === 'vi');
  const item = activities.find((candidate) => candidate.id === activity)!;
  const Icon = item.icon;
  const Heading = embedded ? 'h2' : 'h1';
  const title =
    activity === 'homework' ? (vi ? 'Bài tập về nhà' : 'My homework') : item[vi ? 'vi' : 'en'];
  const heading = (
    <div className={`practice-heading activity-${activity}`}>
      <span className="activity-orb" aria-hidden="true">
        <Icon aria-hidden="true" />
      </span>
      <div>
        <Heading>{title}</Heading>
        <p>{vi ? item.hintVi : item.hintEn}</p>
      </div>
    </div>
  );
  return embedded ? heading : <SectionBanner kind="study">{heading}</SectionBanner>;
}

export function LearningActivities({
  publicEntry = false,
  wordCount,
  homeworkCount,
}: {
  publicEntry?: boolean;
  wordCount?: number | null;
  homeworkCount?: number | null;
}) {
  const vi = useUIStore((s) => s.lang === 'vi');
  const user = publicEntry ? getStoredAuthUser() : null;
  return (
    <section id="activities" className="activity-section" aria-labelledby="activity-heading">
      <div className="activity-heading">
        <span className="activity-heading-icon">
          <Shapes aria-hidden="true" />
        </span>
        <h2 id="activity-heading">{vi ? 'Góc luyện tập' : 'Practice corner'}</h2>
      </div>
      <div className="activity-grid">
        {activities.map(({ id, hintVi, hintEn, icon: Icon, ...label }) => {
          const count = id === 'words' ? wordCount : id === 'homework' ? homeworkCount : null;
          let hint: string = vi ? hintVi : hintEn;
          if (count != null && count > 0) {
            hint =
              id === 'words'
                ? vi
                  ? `${count} từ chờ con`
                  : `${count} words waiting`
                : vi
                  ? `${count} bài hôm nay`
                  : `${count} assignments today`;
          }
          return (
            <Link
              key={id}
              to={publicEntry ? learningEntry(id, user) : learningDestinations[id]}
              className={`activity-card activity-${id}`}
              aria-labelledby={`activity-${id}-title`}
            >
              <span className="activity-orb" aria-hidden="true">
                <Icon aria-hidden="true" />
              </span>
              <span className="activity-copy">
                <h3 id={`activity-${id}-title`}>{vi ? label.vi : label.en}</h3>
                <p>{hint}</p>
              </span>
              {count != null && count > 0 && (
                <span className="activity-count-badge" aria-hidden="true">
                  {count}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </section>
  );
}
