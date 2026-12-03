export interface GoalOutcome { code: string; status: 'achieved' | 'partial' | 'not_achieved' | 'not_observed'; evidence: string }
export function GoalEvaluationFields({ goals, value, onChange }: { goals: { code: string; label: string }[]; value: GoalOutcome[]; onChange: (value: GoalOutcome[]) => void }) {
  return goals.length ? <fieldset className="continuity-panel"><legend className="font-bold">Kết quả từng mục tiêu của buổi học</legend>
    {goals.map((goal) => { const current = value.find((item) => item.code === goal.code) ?? { code: goal.code, status: 'not_observed' as const, evidence: '' };
      const change = (next: GoalOutcome) => onChange([...value.filter((item) => item.code !== goal.code), next]);
      return <div key={goal.code} className="continuity-grid"><strong>{goal.label}</strong><label>Mức đạt<select value={current.status} onChange={(e) => change({ ...current, status: e.target.value as GoalOutcome['status'] })}>
        <option value="not_observed">Chưa đủ dữ liệu quan sát</option><option value="achieved">Đã đạt</option><option value="partial">Đạt một phần</option><option value="not_achieved">Chưa đạt</option>
      </select></label><label>Minh chứng và điểm cần cải thiện<textarea required minLength={3} maxLength={1000} value={current.evidence} onChange={(e) => change({ ...current, evidence: e.target.value })} /></label></div>;
    })}</fieldset> : null;
}
