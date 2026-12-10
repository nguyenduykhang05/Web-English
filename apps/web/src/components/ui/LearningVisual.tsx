import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  BookOpen,
  ChartNoAxesCombined,
  Headphones,
  Languages,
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
export function LearningVisual(props: { icon?: LucideIcon; showCaption?: boolean }) {
  const vi = useUIStore((state) => state.lang === 'vi');
  const paused = useUIStore((state) => state.motionPaused);
  const showCaption = props.showCaption ?? true;
  const frameRef = useRef<HTMLElement>(null);
  const tiltFrame = useRef(0);

  useEffect(() => {
    if (!paused) return;
    const node = frameRef.current;
    if (!node) return;
    node.style.transform = '';
    node.classList.remove('is-tilting');
  }, [paused]);

  const handleTilt = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'mouse' || paused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const node = event.currentTarget;
    const rect = node.getBoundingClientRect();
    const x = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
    const y = Math.min(Math.max((event.clientY - rect.top) / rect.height, 0), 1);
    cancelAnimationFrame(tiltFrame.current);
    tiltFrame.current = requestAnimationFrame(() => {
      const rotateX = ((0.5 - y) * 8).toFixed(2);
      const rotateY = ((x - 0.5) * 10).toFixed(2);
      node.style.transform =
        'perspective(900px) rotateX(' + rotateX + 'deg) rotateY(' + rotateY + 'deg)';
      node.style.setProperty('--glare-x', (x * 100).toFixed(1) + '%');
      node.style.setProperty('--glare-y', (y * 100).toFixed(1) + '%');
      node.classList.add('is-tilting');
    });
  };

  const resetTilt = (event: ReactPointerEvent<HTMLElement>) => {
    cancelAnimationFrame(tiltFrame.current);
    event.currentTarget.style.transform = '';
    event.currentTarget.classList.remove('is-tilting');
  };

  return (
    <div className="hero-visual">
      <figure
        ref={frameRef}
        className={
          'workspace-hero-art hero-visual-stage hero-photo-frame' +
          (showCaption ? '' : ' is-clean')
        }
        onPointerMove={handleTilt}
        onPointerLeave={resetTilt}
      >
        <div className="hero-photo-viewport">
          <img
            className="hero-learning-image"
            src="/visuals/english-tutoring.png"
            width={1248}
            height={832}
            loading="eager"
            decoding="async"
            alt={
              vi
                ? 'Lớp học tiếng Anh trực tuyến 1 kèm 1 cùng giáo viên'
                : 'Live one-to-one online English lesson with a teacher'
            }
          />
          <div className="hero-photo-scrim" aria-hidden="true" />
          <div className="hero-photo-live" aria-hidden="true">
            <span className="hero-live-dot" />
            <span>{vi ? '1 kèm 1 · Trực tiếp' : '1-on-1 · Live'}</span>
          </div>
          {showCaption && (
            <figcaption className="hero-photo-caption">
              <strong>
                {vi ? 'Lớp học tiếng Anh 1-1 trực tuyến' : 'Live 1-on-1 English classroom'}
              </strong>
              <span>
                {vi
                  ? 'Tương tác trực tiếp · Lộ trình cá nhân hóa'
                  : 'Direct interaction · Personalized roadmap'}
              </span>
            </figcaption>
          )}
        </div>
      </figure>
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
