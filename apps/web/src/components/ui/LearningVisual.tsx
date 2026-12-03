import { useEffect, useState } from 'react';
import {
  BookOpen,
  Headphones,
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
const MINI_ICONS = {
  review: ClipboardCheck,
  people: Users,
  finance: Wallet,
  settings: Settings,
  schedule: CalendarDays,
};
export function ActivityVisual({ kind }: { kind: ActivityVisualKind }) {
  if (kind in MINI_ICONS) {
    const Icon = MINI_ICONS[kind as keyof typeof MINI_ICONS];
    return (
      <span className={'activity-visual activity-workflow visual-' + kind} aria-hidden="true">
        <svg viewBox="0 0 64 60" fill="none">
          <ellipse cx="33" cy="52" rx="21" ry="3" fill="currentColor" opacity=".1" />
          <rect
            x="11"
            y="10"
            width="37"
            height="38"
            rx="11"
            transform="rotate(-9 11 10)"
            fill="currentColor"
            opacity=".17"
          />
          <rect
            x="17"
            y="10"
            width="38"
            height="39"
            rx="11"
            fill="var(--bg-surface,white)"
            stroke="currentColor"
            strokeOpacity=".3"
          />
          <Icon x="24" y="18" width="24" height="24" strokeWidth="1.6" />
          <path
            d="M9 26V32M6 29H12"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity=".45"
          />
        </svg>
      </span>
    );
  }
  return (
    <span className={'activity-visual visual-' + kind} aria-hidden="true">
      <svg viewBox="0 0 72 60" fill="none">
        <ellipse cx="36" cy="52" rx="23" ry="4" fill="currentColor" opacity=".08" />
        {kind === 'vocabulary' ? (
          <>
            <g className="activity-back-card">
              <rect
                x="14"
                y="12"
                width="35"
                height="35"
                rx="7"
                transform="rotate(-12 14 12)"
                fill="#B9CDED"
              />
              <path
                d="M20 22L39 18M21 28L35 25"
                stroke="#F5F9FF"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </g>
            <g className="activity-front-card">
              <rect x="26" y="13" width="32" height="36" rx="7" fill="#F3F7FF" stroke="#92B0E1" />
              <path
                d="M33 26C37 23 40 23 42 25C44 23 48 23 52 26V37C48 34 44 34 42 36C40 34 37 34 33 37V26Z"
                fill="#D5E3F9"
                stroke="#799BCC"
                strokeWidth="1.4"
              />
              <path d="M42 25V36" stroke="#799BCC" strokeWidth="1.4" />
            </g>
          </>
        ) : kind === 'listening' ? (
          <>
            <circle cx="35" cy="29" r="23" fill="#E3F3EC" />
            <g className="activity-headphones">
              <path
                d="M20 32V27C20 18 27 12 35 12C44 12 51 18 51 27V32"
                stroke="#74B4A0"
                strokeWidth="5"
                strokeLinecap="round"
              />
              <rect x="16" y="28" width="10" height="17" rx="5" fill="#3C8A77" />
              <rect x="45" y="28" width="10" height="17" rx="5" fill="#3C8A77" />
            </g>
            <path
              className="activity-note"
              d="M35 26V39M31 29V35M39 29V35"
              stroke="#70AE9B"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </>
        ) : (
          <>
            <g className="activity-sheet">
              <rect x="18" y="9" width="31" height="40" rx="7" fill="#F3EEFA" stroke="#C0A8D7" />
              <path
                d="M26 19H40M26 26H37M26 33H33"
                stroke="#B19BCE"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path d="M42 9V16H49" fill="#E2D7F0" />
            </g>
            <g className="activity-glass">
              <circle
                cx="46"
                cy="34"
                r="10"
                fill="#FFFFFF"
                fillOpacity=".85"
                stroke="#9673B8"
                strokeWidth="3"
              />
              <path d="M53 42L60 49" stroke="#9673B8" strokeWidth="4" strokeLinecap="round" />
              <path
                d="M41 34H50M41 38H47"
                stroke="#BEA8D4"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </g>
          </>
        )}
      </svg>
    </span>
  );
}
