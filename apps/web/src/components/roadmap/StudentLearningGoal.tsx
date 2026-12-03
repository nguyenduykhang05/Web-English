import { useEffect, useState, type FormEvent } from 'react';
import { apiJson, ensureSessionAccessToken } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Panel } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';

interface Goal {
  goalType: string;
  targetScore?: string;
  deadline?: string;
}

export function StudentLearningGoal() {
  const pushToast = useUIStore((state) => state.pushToast);
  const [goal, setGoal] = useState<Goal>({ goalType: 'communication' });
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const targetOptions =
    goal.goalType === 'ielts'
      ? Array.from({ length: 13 }, (_, index) => (3 + index * 0.5).toFixed(1))
      : ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const existingTarget =
    goal.targetScore && !targetOptions.includes(goal.targetScore) ? goal.targetScore : undefined;
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!(await ensureSessionAccessToken('student'))) return;
      const response = await apiJson<{ goal?: Goal }>('/api/v1/students/me');
      if (!cancelled && response.ok) {
        if (response.data.goal) setGoal(response.data.goal);
        setReady(true);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const response = await apiJson('/api/v1/students/me', {
      method: 'PATCH',
      body: JSON.stringify({
        goal: {
          goalType: goal.goalType,
          targetScore: goal.targetScore?.trim() || undefined,
          deadline: goal.deadline
            ? new Date(`${goal.deadline.slice(0, 10)}T23:59:59`).toISOString()
            : undefined,
        },
      }),
    });
    setSaving(false);
    pushToast({
      tone: response.ok ? 'success' : 'danger',
      title: response.ok ? 'Đã lưu mục tiêu học tập' : 'Không lưu được mục tiêu',
    });
    if (response.ok) window.dispatchEvent(new Event('learning-updated'));
  };
  if (!ready) return null;
  return (
    <Panel className="space-y-3">
      <h2 className="text-lg font-bold text-ink">Mục tiêu học tập của tôi</h2>
      <form
        onSubmit={(event) => void save(event)}
        className="grid grid-cols-1 sm:grid-cols-3 gap-3"
      >
        <label className="text-sm text-ink" htmlFor="learning-goal-type">
          Mục đích học
          <select
            id="learning-goal-type"
            value={goal.goalType}
            onChange={(event) =>
              setGoal({ ...goal, goalType: event.target.value, targetScore: undefined })
            }
            className="w-full p-2 mt-1 rounded-lg border border-hairline bg-surface"
          >
            {Object.entries({
              communication: 'Giao tiếp',
              ielts: 'IELTS',
              toeic: 'TOEIC',
              business: 'Công việc',
              interview: 'Phỏng vấn',
              kids: 'Tiếng Anh trẻ em',
              other: 'Mục tiêu khác',
            }).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-ink" htmlFor="learning-goal-target">
          Kết quả mong muốn
          <select
            id="learning-goal-target"
            required
            value={goal.targetScore ?? ''}
            onChange={(event) => setGoal({ ...goal, targetScore: event.target.value })}
            className="w-full p-2 mt-1 rounded-lg border border-hairline bg-surface"
          >
            <option value="">Chọn mức mục tiêu</option>
            {existingTarget && (
              <option value={existingTarget}>{existingTarget} (mục tiêu đã lưu)</option>
            )}
            {targetOptions.map((value) => (
              <option key={value} value={value}>
                {goal.goalType === 'ielts' ? `IELTS ${value}` : `CEFR ${value}`}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-ink" htmlFor="learning-goal-deadline">
          Ngày mục tiêu (tùy chọn)
          <input
            id="learning-goal-deadline"
            type="date"
            value={goal.deadline?.slice(0, 10) ?? ''}
            onChange={(event) => setGoal({ ...goal, deadline: event.target.value })}
            className="w-full p-2 mt-1 rounded-lg border border-hairline bg-surface"
          />
        </label>
        <details className="sm:col-span-3 workspace-disclosure">
          <summary>Khi thay đổi mục tiêu</summary>
          <p className="text-sm text-ink-muted">
            Đổi mục tiêu sẽ tạo lộ trình đề xuất mới để giáo viên duyệt. Đánh giá lại năng lực với
            cùng mục tiêu chỉ điều chỉnh phần còn lại, giữ tiến độ đã học.
          </p>
        </details>
        <Button type="submit" disabled={saving} size="sm" className="justify-self-start">
          {saving ? 'Đang lưu…' : 'Lưu mục tiêu'}
        </Button>
      </form>
    </Panel>
  );
}
