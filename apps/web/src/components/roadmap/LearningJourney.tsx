import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck, Route, Wallet, Video, FileCheck2, Flag } from 'lucide-react';
import { apiJson, ensureSessionAccessToken } from '@/lib/apiClient';
import { WorkspaceHero } from '@/components/ui/Workspace';

interface Journey {
  stage: number;
  title: string;
  description: string;
  href: string;
  steps: string[];
}
const ACTIONS = [
  'Làm bài kiểm tra',
  'Xem lộ trình',
  'Chọn gói học',
  'Mở lịch học',
  'Xem bài đánh giá',
  'Xem kết quả',
];
const STEP_ICONS = [ClipboardCheck, Route, Wallet, Video, FileCheck2, Flag];
export function LearningJourney() {
  const [journey, setJourney] = useState<Journey | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!(await ensureSessionAccessToken('student'))) return;
      const response = await apiJson<Journey>('/api/v1/learning-paths/journey/me');
      if (!cancelled && response.ok) setJourney(response.data);
    };
    void load();
    const refresh = () => void load();
    window.addEventListener('focus', refresh);
    window.addEventListener('learning-updated', refresh);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('learning-updated', refresh);
    };
  }, []);
  if (!journey) return null;
  return (
    <>
      <WorkspaceHero
        eyebrow="HÀNH TRÌNH HỌC CỦA BẠN"
        title={journey.title}
        description={journey.description}
        action={
          <>
            <Link to={journey.href} className="workspace-hero-button">
              {ACTIONS[journey.stage] ?? 'Tiếp tục'}
            </Link>
            <Link className="desk-secondary-action" to="/student/progress">
              Xem kết quả học tập
            </Link>
          </>
        }
      />
      <ol className="desk-journey" aria-label="Các bước trong hành trình học">
        {journey.steps.map((step, index) => {
          const StepIcon = STEP_ICONS[index] ?? Flag;
          return (
            <li key={step} aria-current={index === journey.stage ? 'step' : undefined}>
              <span className="desk-journey-marker" aria-hidden="true">
                <StepIcon size={16} strokeWidth={1.6} />
              </span>
              <span>{step}</span>
            </li>
          );
        })}
      </ol>
    </>
  );
}
