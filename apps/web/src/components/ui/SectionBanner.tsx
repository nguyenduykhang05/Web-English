import { useId, type ReactNode } from 'react';
import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Headphones,
  Inbox,
  Settings,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export type SectionVisual = 'schedule' | 'study' | 'team' | 'insight' | 'settings' | 'finance';
const VISUAL_ICONS: Record<SectionVisual, LucideIcon> = {
  schedule: CalendarDays,
  study: Headphones,
  team: Users,
  insight: ClipboardCheck,
  settings: Settings,
  finance: Wallet,
};

export function SectionArtwork({ kind }: { kind: SectionVisual }) {
  const Icon = VISUAL_ICONS[kind];
  const id = useId().replace(/:/g, '');
  return (
    <div className={'section-artwork artwork-' + kind} aria-hidden="true">
      <span className="section-artwork-aura" />
      {kind === 'schedule' || kind === 'study' ? (
        <img
          src={'/visuals/' + (kind === 'schedule' ? 'schedule-studio' : 'study-studio') + '.png'}
          width={1536}
          height={1024}
          alt=""
          decoding="async"
          className="section-scene-image"
        />
      ) : (
        <svg viewBox="0 0 240 154" fill="none" className="section-scene-vector">
          <defs>
            <linearGradient
              id={'sheet-' + id}
              x1="57"
              y1="18"
              x2="179"
              y2="139"
              gradientUnits="userSpaceOnUse"
            >
              <stop stopColor="#FFFFFF" />
              <stop offset="1" stopColor="#E6EDFC" />
            </linearGradient>
          </defs>
          <ellipse cx="123" cy="139" rx="79" ry="8" fill="currentColor" opacity=".08" />
          <path
            d="M28 85C28 40 68 16 114 16C175 16 211 40 211 88C211 126 179 139 121 139C68 139 28 122 28 85Z"
            fill="currentColor"
            opacity=".07"
          />
          <g className="section-art-sheet">
            <rect
              x="65"
              y="26"
              width="113"
              height="108"
              rx="18"
              transform="rotate(-7 65 26)"
              fill="#D1DDF3"
            />
            <rect
              x="54"
              y="16"
              width="123"
              height="116"
              rx="18"
              fill={'url(#sheet-' + id + ')'}
              stroke="#C8D5EB"
            />
            <rect x="71" y="31" width="31" height="5" rx="2.5" fill="currentColor" opacity=".22" />
            <path
              d="M71 103H158M71 115H130"
              stroke="currentColor"
              opacity=".17"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <Icon x="91" y="48" width="50" height="42" strokeWidth="1.5" />
          </g>
          <g className="section-art-token">
            <rect x="163" y="91" width="48" height="43" rx="14" fill="#E2F1EA" stroke="#C4E0D2" />
            <BookOpen x="176" y="102" width="23" height="23" stroke="#5B9783" strokeWidth="1.6" />
          </g>
          <circle cx="37" cy="48" r="7" fill="#EABD99" />
          <path
            d="M196 33V43M191 38H201"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            opacity=".45"
          />
        </svg>
      )}
    </div>
  );
}

export function SectionBanner({ kind, children }: { kind: SectionVisual; children: ReactNode }) {
  return (
    <section className={'section-banner banner-' + kind}>
      <div className="section-banner-content">{children}</div>
      <SectionArtwork kind={kind} />
    </section>
  );
}

export function EmptyArtwork({ icon: Icon = Inbox }: { icon?: LucideIcon }) {
  return (
    <span className="empty-artwork" aria-hidden="true">
      <svg viewBox="0 0 128 92" fill="none">
        <ellipse cx="65" cy="80" rx="39" ry="5" fill="currentColor" opacity=".08" />
        <path
          d="M20 48C20 22 45 9 70 13C94 15 112 34 105 58C99 80 64 84 41 74C26 67 20 60 20 48Z"
          fill="currentColor"
          opacity=".06"
        />
        <rect
          x="39"
          y="15"
          width="49"
          height="57"
          rx="9"
          transform="rotate(9 39 15)"
          fill="#DBE5F5"
        />
        <rect
          x="30"
          y="12"
          width="51"
          height="61"
          rx="10"
          fill="var(--bg-surface,white)"
          stroke="currentColor"
          strokeOpacity=".3"
        />
        <Icon x="43" y="27" width="25" height="25" strokeWidth="1.5" />
        <path
          d="M42 61H68"
          stroke="currentColor"
          strokeOpacity=".23"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M98 23V31M94 27H102"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          opacity=".45"
        />
        <circle cx="22" cy="52" r="3" fill="#DBAF8E" />
      </svg>
    </span>
  );
}
