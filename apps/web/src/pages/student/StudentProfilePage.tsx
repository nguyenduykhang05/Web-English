import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Award, CalendarDays, Compass, Copy, Link2, RefreshCw, Save } from 'lucide-react';
import { apiJson, getAccessToken } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import type { GoalType } from '@/types/domain';
import { Button } from '@/components/ui/Button';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { WorkspaceHeading, WorkspaceMetric } from '@/components/ui/Workspace';

interface StudentProfileResponse {
  id: string;
  userId: string;
  user?: {
    email: string;
    fullName: string;
    phone?: string;
    timezone: string;
    locale: string;
  };
  occupation?: string;
  isMinor?: boolean;
  guardian?: {
    fullName?: string;
    phone?: string;
    email?: string;
    relationship?: string;
  };
  goal?: {
    goalType: GoalType;
    targetScore?: string;
    description?: string;
  };
  currentCefr: string | null;
  remainingSessions: number;
  weaknesses?: string[];
}

const GOAL_OPTIONS: { id: GoalType; label: string }[] = [
  { id: 'kids', label: 'Thiếu nhi / Học sinh cấp 1' },
  { id: 'communication', label: 'Giao tiếp phản xạ 1-1' },
  { id: 'ielts', label: 'Luyện thi IELTS' },
  { id: 'toeic', label: 'Luyện thi TOEIC' },
  { id: 'business', label: 'Tiếng Anh công sở' },
  { id: 'interview', label: 'Phỏng vấn tiếng Anh' },
  { id: 'other', label: 'Mục tiêu khác' },
];

export default function StudentProfilePage() {
  const { pushToast } = useUIStore();
  const hasToken = Boolean(getAccessToken());

  const [profile, setProfile] = useState<StudentProfileResponse | null>(null);
  const [loading, setLoading] = useState(hasToken);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [occupation, setOccupation] = useState('');
  const [goalType, setGoalType] = useState<GoalType>('communication');
  const [targetScore, setTargetScore] = useState('');
  const [goalDesc, setGoalDesc] = useState('');
  const [isMinor, setIsMinor] = useState(false);
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [guardianEmail, setGuardianEmail] = useState('');
  const [guardianRelation, setGuardianRelation] = useState('');
  const [guardianLink, setGuardianLink] = useState('');
  const [generatingLink, setGeneratingLink] = useState(false);

  const handleGuardianLink = async (rotate = false) => {
    setGeneratingLink(true);
    const res = await apiJson<{ token: string; shareUrl: string }>(
      '/api/v1/students/me/guardian-link',
      {
        method: 'POST',
        body: JSON.stringify({ rotate }),
      },
    );
    setGeneratingLink(false);
    if (!res.ok) {
      pushToast({
        tone: 'danger',
        title: 'Chưa tạo được liên kết phụ huynh',
        description: res.message,
      });
      return;
    }
    const fullUrl =
      typeof window !== 'undefined'
        ? new URL('/parent/' + encodeURIComponent(res.data.token), window.location.origin).href
        : res.data.shareUrl;
    setGuardianLink(fullUrl);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(fullUrl).catch(() => {});
    }
    pushToast({
      tone: 'success',
      title: rotate ? 'Đã đổi liên kết phụ huynh mới' : 'Đã sao chép liên kết báo cáo phụ huynh',
      description: 'Phụ huynh có thể mở trực tiếp để xem lịch học và nhận xét sau mỗi buổi.',
    });
  };

  const load = useCallback(async () => {
    if (!getAccessToken()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const res = await apiJson<StudentProfileResponse>('/api/v1/students/me');
    setLoading(false);
    if (!res.ok) {
      setError(res.message || 'Chưa tải được thông tin học viên.');
      return;
    }
    setError('');
    const d = res.data;
    setProfile(d);
    setOccupation(d.occupation ?? '');
    setGoalType(d.goal?.goalType ?? 'communication');
    setTargetScore(d.goal?.targetScore ?? '');
    setGoalDesc(d.goal?.description ?? '');
    setIsMinor(Boolean(d.isMinor));
    setGuardianName(d.guardian?.fullName ?? '');
    setGuardianPhone(d.guardian?.phone ?? '');
    setGuardianEmail(d.guardian?.email ?? '');
    setGuardianRelation(d.guardian?.relationship ?? '');
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (isMinor && (guardianName.trim().length < 1 || guardianPhone.trim().length < 6)) {
      pushToast({
        tone: 'danger',
        title: 'Thiếu thông tin phụ huynh',
        description: 'Vui lòng nhập họ tên và số điện thoại phụ huynh (tối thiểu 6 số).',
      });
      return;
    }

    setSaving(true);
    const payload: Record<string, unknown> = {
      occupation: occupation.trim() || undefined,
      isMinor,
      goal: {
        goalType,
        targetScore: targetScore.trim() || undefined,
        description: goalDesc.trim() || undefined,
      },
    };
    if (isMinor) {
      payload.guardian = {
        fullName: guardianName.trim(),
        phone: guardianPhone.trim(),
        email: guardianEmail.trim() || undefined,
        relationship: guardianRelation.trim() || undefined,
      };
    }

    const res = await apiJson<StudentProfileResponse>('/api/v1/students/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    setSaving(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chưa lưu được hồ sơ', description: res.message });
      return;
    }
    setProfile(res.data);
    pushToast({ tone: 'success', title: 'Đã cập nhật thông tin học viên' });
    window.dispatchEvent(new Event('learning-updated'));
  };

  const goalSummaryLabel =
    GOAL_OPTIONS.find((g) => g.id === (profile?.goal?.goalType ?? goalType))?.label ??
    'Chưa đặt mục tiêu';

  return (
    <div className="workspace-stack">
      <WorkspaceHeading
        title="Thông tin học viên"
        description="Hồ sơ năng lực, mục tiêu học tập và liên hệ phụ huynh nhận nhận xét sau từng buổi học 1-1."
        action={
          <Link to="/student/path?tab=assessment" className="booking-inline-link">
            Kiểm tra trình độ →
          </Link>
        }
      />

      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <div className="scp-panel">
          <div className="scp-section">
            <div className="workspace-metrics desk-facts" aria-label="Tóm tắt hồ sơ học viên">
              <WorkspaceMetric
                label="Trình độ hiện tại"
                value={profile?.currentCefr ? `CEFR ${profile.currentCefr}` : 'Chưa đánh giá'}
                icon={Award}
              />
              <WorkspaceMetric
                label="Buổi học còn lại"
                value={profile ? `${profile.remainingSessions} buổi` : '—'}
                icon={CalendarDays}
              />
              <WorkspaceMetric
                label="Mục tiêu đang chọn"
                value={profile?.goal?.targetScore || goalSummaryLabel}
                icon={Compass}
              />
            </div>
          </div>

          <form onSubmit={(e) => void handleSave(e)}>
            <div className="scp-section space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="scp-field">
                  <span className="scp-field-label">Họ và tên</span>
                  <input
                    type="text"
                    readOnly
                    value={profile?.user?.fullName ?? ''}
                    placeholder="—"
                    className="scp-input opacity-80"
                  />
                </div>
                <div className="scp-field">
                  <span className="scp-field-label">Email nhận báo cáo sau buổi học</span>
                  <input
                    type="email"
                    readOnly
                    value={profile?.user?.email ?? ''}
                    placeholder="—"
                    className="scp-input opacity-80"
                  />
                </div>
                <div className="scp-field">
                  <label className="scp-field-label" htmlFor="scp-occupation">
                    Lớp học / Công việc
                  </label>
                  <input
                    id="scp-occupation"
                    type="text"
                    value={occupation}
                    onChange={(e) => setOccupation(e.target.value)}
                    placeholder="Ví dụ: Học sinh lớp 4, Sinh viên, Nhân viên văn phòng..."
                    className="scp-input"
                  />
                </div>
                <div className="scp-field">
                  <label className="scp-field-label" htmlFor="scp-goal-type">
                    Chương trình / Mục đích học
                  </label>
                  <select
                    id="scp-goal-type"
                    value={goalType}
                    onChange={(e) => setGoalType(e.target.value as GoalType)}
                    className="scp-select"
                  >
                    {GOAL_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="scp-field">
                  <label className="scp-field-label" htmlFor="scp-target-score">
                    Đầu ra mong muốn
                  </label>
                  <input
                    id="scp-target-score"
                    type="text"
                    value={targetScore}
                    onChange={(e) => setTargetScore(e.target.value)}
                    placeholder="Ví dụ: A2, B1, IELTS 6.5..."
                    className="scp-input"
                  />
                </div>
                <div className="scp-field">
                  <label className="scp-field-label" htmlFor="scp-goal-desc">
                    Ghi chú riêng cho giáo viên 1-1
                  </label>
                  <input
                    id="scp-goal-desc"
                    type="text"
                    value={goalDesc}
                    onChange={(e) => setGoalDesc(e.target.value)}
                    placeholder="Ví dụ: Muốn luyện nói tự nhiên, phát âm rõ hơn"
                    className="scp-input"
                  />
                </div>
              </div>
            </div>

            <div className="scp-section space-y-4">
              <label className="flex items-center gap-2.5 text-sm font-medium text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={isMinor}
                  onChange={(e) => setIsMinor(e.target.checked)}
                />
                <span>Học sinh nhỏ tuổi (có phụ huynh cùng theo dõi lịch &amp; kết quả)</span>
              </label>

              {isMinor && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div className="scp-field">
                    <label className="scp-field-label" htmlFor="scp-guardian-name">
                      Họ tên phụ huynh
                    </label>
                    <input
                      id="scp-guardian-name"
                      type="text"
                      value={guardianName}
                      onChange={(e) => setGuardianName(e.target.value)}
                      placeholder="Họ tên bố/mẹ"
                      className="scp-input"
                    />
                  </div>
                  <div className="scp-field">
                    <label className="scp-field-label" htmlFor="scp-guardian-phone">
                      Số điện thoại phụ huynh
                    </label>
                    <input
                      id="scp-guardian-phone"
                      type="tel"
                      value={guardianPhone}
                      onChange={(e) => setGuardianPhone(e.target.value)}
                      placeholder="09xx xxx xxx"
                      className="scp-input"
                    />
                  </div>
                  <div className="scp-field">
                    <label className="scp-field-label" htmlFor="scp-guardian-email">
                      Email phụ huynh (tuỳ chọn)
                    </label>
                    <input
                      id="scp-guardian-email"
                      type="email"
                      value={guardianEmail}
                      onChange={(e) => setGuardianEmail(e.target.value)}
                      placeholder="phuhuynh@email.com"
                      className="scp-input"
                    />
                  </div>
                  <div className="scp-field">
                    <label className="scp-field-label" htmlFor="scp-guardian-rel">
                      Quan hệ với bé
                    </label>
                    <input
                      id="scp-guardian-rel"
                      type="text"
                      value={guardianRelation}
                      onChange={(e) => setGuardianRelation(e.target.value)}
                      placeholder="Mẹ / Bố / Ông bà"
                      className="scp-input"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end pt-2">
                <Button type="submit" variant="primary" disabled={saving || !hasToken}>
                  <Save size={15} aria-hidden="true" />
                  <span>{saving ? 'Đang lưu…' : 'Lưu thông tin'}</span>
                </Button>
              </div>
            </div>
          </form>

          <div className="scp-section space-y-3 border-t border-[var(--border)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Link2 size={15} aria-hidden="true" />
                  <span>Cổng theo dõi dành cho Phụ huynh (chỉ đọc)</span>
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Tạo đường dẫn bảo mật để phụ huynh xem lịch học 1-1, số buổi còn lại và nhận xét
                  của giáo viên mà không cần mật khẩu.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={generatingLink || !hasToken}
                  onClick={() => void handleGuardianLink(false)}
                >
                  <Copy size={14} aria-hidden="true" />
                  <span>{guardianLink ? 'Sao chép lại link' : 'Tạo & sao chép link'}</span>
                </Button>
                {guardianLink && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={generatingLink}
                    onClick={() => void handleGuardianLink(true)}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>Đổi link mới</span>
                  </Button>
                )}
              </div>
            </div>
            {guardianLink && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={guardianLink}
                  className="scp-input flex-1 text-xs font-mono"
                  aria-label="Đường dẫn báo cáo phụ huynh"
                />
                <a
                  href={guardianLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap"
                >
                  Mở xem thử →
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
