import { useEffect, useState } from 'react';
import {
  BookOpen,
  ChartNoAxesCombined,
  Headphones,
  Languages,
  MessageCircle,
  Pause,
  Play,
  CalendarDays,
  ClipboardCheck,
  Settings,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useUIStore } from '@/stores/useUIStore';
import './motion.css';

export function MotionToggle({ compact = false }: { compact?: boolean }) {
  const vi = useUIStore((state) => state.lang === 'vi');
  const paused = useUIStore((state) => state.motionPaused);
  const setPaused = useUIStore((state) => state.setMotionPaused);
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const label = reduced
    ? vi
      ? 'Thiết bị đang giảm chuyển động'
      : 'Device reduced-motion setting is on'
    : paused
      ? vi
        ? 'Bật hiệu ứng chuyển động'
        : 'Enable motion effects'
      : vi
        ? 'Dừng hiệu ứng chuyển động'
        : 'Pause motion effects';
  return (
    <button
      className={'motion-preference' + (compact ? ' is-compact' : '')}
      type="button"
      aria-label={label}
      aria-pressed={paused || reduced}
      disabled={reduced}
      title={label}
      onClick={() => setPaused(!paused)}
    >
      {paused || reduced ? <Play size={14} /> : <Pause size={14} />}
      <span>
        {reduced
          ? vi
            ? 'Giảm chuyển động'
            : 'Reduced motion'
          : paused
            ? vi
              ? 'Bật hiệu ứng'
              : 'Enable effects'
            : vi
              ? 'Dừng hiệu ứng'
              : 'Pause effects'}
      </span>
    </button>
  );
}
export function LearningVisual({ icon: Icon = BookOpen }: { icon?: LucideIcon }) {
  return (
    <div className="hero-visual">
      <div className="workspace-hero-art hero-visual-stage" aria-hidden="true">
        <span className="hero-visual-glow" />
        <div className="hero-image-float">
          <img
            className="hero-learning-image"
            src="/visuals/english-tutoring.png"
            width={1536}
            height={1024}
            loading="eager"
            decoding="async"
            alt=""
          />
        </div>
        <span className="visual-satellite satellite-book">
          <Icon size={22} strokeWidth={1.7} />
        </span>
        <span className="visual-satellite satellite-chat">
          <MessageCircle size={20} strokeWidth={1.6} />
        </span>
        <span className="visual-satellite satellite-audio">
          <Headphones size={17} strokeWidth={1.7} />
        </span>
      </div>
      <MotionToggle compact />
    </div>
  );
}
export type ActivityVisualKind =
  | 'vocabulary'
  | 'listening'
  | 'results'
  | 'review'
  | 'people'
  | 'finance'
  | 'settings'
  | 'schedule';
const MINI_ICONS: Record<ActivityVisualKind, LucideIcon> = {
  vocabulary: Languages,
  listening: Headphones,
  results: ChartNoAxesCombined,
  review: ClipboardCheck,
  people: Users,
  finance: Wallet,
  settings: Settings,
  schedule: CalendarDays,
};
export function ActivityVisual({ kind }: { kind: ActivityVisualKind }) {
  const Icon = MINI_ICONS[kind] ?? BookOpen;
  return (
    <span className={'activity-visual visual-' + kind} aria-hidden="true">
      <Icon size={18} strokeWidth={1.7} />
    </span>
  );
}
