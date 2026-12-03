import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { useUIStore } from '@/stores/useUIStore';
import { SKILL_LABELS } from '@/lib/utils';
import type { SkillKey, SkillRatings } from '@/types/domain';

interface SkillRadarProps {
  current: SkillRatings;
  target?: SkillRatings;
  height?: number;
  maxScore?: number;
  measuredSkills?: string[];
}

const ORDERED_SKILLS: SkillKey[] = [
  'speaking',
  'pronunciation',
  'listening',
  'vocabulary',
  'grammar',
  'reading',
  'writing',
];

export function SkillRadar({ current, target, height = 270, maxScore = 9, measuredSkills }: SkillRadarProps) {
  const lang = useUIStore((s) => s.lang);
  if (measuredSkills && measuredSkills.length < ORDERED_SKILLS.length) {
    return <div className="space-y-3" aria-label="Kỹ năng đã được đánh giá">
      <p className="text-sm text-ink-secondary">Chưa đủ đánh giá 7 kỹ năng để hiển thị biểu đồ tổng thể.</p>
      <dl className="space-y-2 text-sm">{ORDERED_SKILLS.filter((key) => measuredSkills.includes(key)).map((key) =>
        <div className="flex items-center justify-between gap-3" key={key}><dt>{SKILL_LABELS[key][lang]}</dt><dd className="font-semibold">{current[key]}/{maxScore}</dd></div>)}</dl>
    </div>;
  }

  const chartData = ORDERED_SKILLS.map((key) => ({
    key,
    subject: lang === 'vi' ? SKILL_LABELS[key].vi.split(' (')[0] : SKILL_LABELS[key].en,
    current: measuredSkills && !measuredSkills.includes(key) ? null : current[key],
    target: target?.[key],
  }));

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart cx="50%" cy="50%" outerRadius="72%" data={chartData}>
          <PolarGrid stroke="var(--border-hairline)" />
          <PolarAngleAxis
            dataKey="subject"
            tick={{ fill: 'var(--text-secondary)', fontSize: 12, fontWeight: 500 }}
          />
          <PolarRadiusAxis
            angle={90}
            domain={[0, maxScore]}
            tick={false}
            axisLine={false}
          />
          {target && <Radar
            name={lang === 'vi' ? 'Mục tiêu' : 'Target'}
            dataKey="target"
            stroke="var(--border-strong)"
            strokeDasharray="4 4"
            fill="var(--bg-subtle)"
            fillOpacity={0.35}
            isAnimationActive={false}
          />}
          <Radar
            name={lang === 'vi' ? 'Hiện tại' : 'Current'}
            dataKey="current"
            stroke="var(--accent)"
            strokeWidth={2}
            fill="var(--accent)"
            fillOpacity={0.18}
            isAnimationActive={false}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              borderRadius: '10px',
              fontSize: '12px',
              color: 'var(--text-primary)',
            }}
          />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}
