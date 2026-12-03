import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getStoredAuthUser, setStoredAuthUser } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { ErrorNotice } from '@/components/ui/States';

export default function RegisterPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { lang, setPreviewRole, pushToast } = useUIStore();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [goalType, setGoalType] = useState<'ielts' | 'communication' | 'business'>('ielts');
  const [password, setPassword] = useState('');
  const [consentData, setConsentData] = useState(true);
  const [consentAi, setConsentAi] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!fullName.trim() || !email.includes('@') || password.length < 8) {
      setErrorMsg(
        lang === 'vi'
          ? 'Vui lòng điền họ tên, email hợp lệ và mật khẩu ít nhất 8 ký tự.'
          : 'Please enter full name, valid email, and password (min 8 chars).',
      );
      return;
    }
    if (!consentData) {
      setErrorMsg(
        lang === 'vi'
          ? 'Cần đồng ý chính sách bảo vệ dữ liệu học viên trước khi tạo tài khoản.'
          : 'Please accept the learner data privacy policy before continuing.',
      );
      return;
    }

    let authToken: string | undefined;
    try {
      const res = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email,
          password,
          fullName,
          goalType,
          consentDataPrivacy: consentData,
          consentAiProcessing: consentAi,
        }),
      });
      if (res.status === 409) {
        setErrorMsg(lang === 'vi' ? 'Email đã được đăng ký.' : 'Email already registered.');
        return;
      }
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setErrorMsg(
          errPayload.error?.message ??
            (lang === 'vi'
              ? 'Không thể tạo tài khoản, vui lòng kiểm tra lại thông tin.'
              : 'Unable to create account, please check your input.'),
        );
        return;
      }
      const loginRes = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const loginPayload = (await loginRes.json().catch(() => ({}))) as {
        data?: {
          accessToken?: string;
          user?: {
            id?: string;
            email?: string;
            fullName?: string;
            role?: 'admin' | 'teacher' | 'student';
            timezone?: string;
            locale?: string;
          };
        };
      };
      if (loginRes.ok && loginPayload.data?.accessToken) {
        authToken = loginPayload.data.accessToken;
        sessionStorage.setItem('we-access-token', loginPayload.data.accessToken);
      }
      if (loginRes.ok && loginPayload.data?.user) {
        setStoredAuthUser({
          id: loginPayload.data.user.id,
          email: loginPayload.data.user.email ?? email,
          fullName: loginPayload.data.user.fullName ?? fullName,
          role: loginPayload.data.user.role ?? 'student',
          timezone: loginPayload.data.user.timezone,
          locale: loginPayload.data.user.locale,
        });
      }
    } catch {
      setErrorMsg(
        lang === 'vi'
          ? 'Không thể kết nối máy chủ, vui lòng thử lại sau.'
          : 'Unable to reach server, please try again.',
      );
      return;
    }

    // Check if user took placement test before registering
    let hasGuestPlacement = false;
    try {
      const raw = localStorage.getItem('we_guest_placement') || sessionStorage.getItem('we_guest_placement');
      if (raw) {
        const guestData = JSON.parse(raw);
        if (guestData?.cefrResult && authToken) {
          hasGuestPlacement = true;
          void fetch('/api/v1/learning-paths/placement/sync-guest', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify(guestData),
          }).catch(() => null);
        }
      }
    } catch {
      // ignore
    }

    pushToast({
      tone: 'success',
      title: lang === 'vi' ? 'Đã tạo tài khoản thành công' : 'Account created successfully',
      description: hasGuestPlacement
        ? (lang === 'vi'
            ? 'Đã đồng bộ kết quả kiểm tra đầu vào vào hồ sơ lộ trình của bạn.'
            : 'Your diagnostic placement has been synced to your learning path.')
        : (lang === 'vi'
            ? 'Vui lòng làm bài kiểm tra đầu vào (2 phút) để xác định trình độ & đề xuất gói học phù hợp nhất.'
            : 'Please complete your 2-minute placement test to personalize your roadmap and package recommendations.'),
    });
    setPreviewRole('student');
    const redirectTarget = searchParams.get('redirect') || searchParams.get('to');
    if (getStoredAuthUser()) {
      navigate(redirectTarget ?? '/student/billing');
    } else {
      navigate('/auth/login');
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 sm:px-6 py-8 sm:py-12">
      <Panel className="p-7 sm:p-8 rounded-[32px] shadow-[0_18px_48px_rgba(31,42,68,0.08)]">
        <h1 className="text-[32px] font-extrabold text-ink leading-tight">{t('auth.registerTitle')}</h1>
        <p className="mt-1.5 text-base font-bold text-ink-secondary">{t('auth.registerSubtitle')}</p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {errorMsg && <ErrorNotice message={errorMsg} />}

          <div>
            <label htmlFor="reg-name" className="block text-base font-extrabold text-ink mb-1.5">
              {t('auth.fullName')}
            </label>
            <input
              id="reg-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Nguyễn Minh Anh"
              className="w-full h-13 px-4 rounded-2xl bg-[#FFFCF6] dark:bg-surface border-2 border-hairline text-base font-bold text-ink focus:border-accent"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="reg-email" className="block text-base font-extrabold text-ink mb-1.5">
                {t('auth.email')}
              </label>
              <input
                id="reg-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="minhanh@example.com"
                className="w-full h-13 px-4 rounded-2xl bg-[#FFFCF6] dark:bg-surface border-2 border-hairline text-base font-bold text-ink focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="reg-goal" className="block text-base font-extrabold text-ink mb-1.5">
                {t('auth.goal')}
              </label>
              <select
                id="reg-goal"
                value={goalType}
                onChange={(e) =>
                  setGoalType(e.target.value as 'ielts' | 'communication' | 'business')
                }
                className="w-full h-13 px-4 rounded-2xl bg-[#FFFCF6] dark:bg-surface border-2 border-hairline text-base font-bold text-ink focus:border-accent"
              >
                <option value="ielts">IELTS (6.5 – 7.5)</option>
                <option value="communication">Giao tiếp phản xạ</option>
                <option value="business">Tiếng Anh công sở / Phỏng vấn</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="reg-pass" className="block text-base font-extrabold text-ink mb-1.5">
              {t('auth.password')}
            </label>
            <input
              id="reg-pass"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Tối thiểu 8 ký tự"
              className="w-full h-13 px-4 rounded-2xl bg-[#FFFCF6] dark:bg-surface border-2 border-hairline text-base font-bold text-ink focus:border-accent"
            />
          </div>

          <div className="p-4 rounded-2xl bg-[#FFF8EC] dark:bg-subtle border-2 border-hairline space-y-2.5 text-sm font-bold text-ink-secondary">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={consentData}
                onChange={(e) => setConsentData(e.target.checked)}
                className="mt-0.5 accent-[var(--accent)]"
              />
              <span>
                {lang === 'vi'
                  ? 'Tôi đồng ý với Chính sách bảo vệ dữ liệu học tập và thông tin người giám hộ (nếu dưới 18 tuổi).'
                  : 'I agree to the learner data privacy policy (including guardian rules if under 18).'}
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={consentAi}
                onChange={(e) => setConsentAi(e.target.checked)}
                className="mt-0.5 accent-[var(--accent)]"
              />
              <span>
                {lang === 'vi'
                  ? 'Cho phép hệ thống gợi ý bài tập & lộ trình bổ trợ (mọi đề xuất luôn do giáo viên kiểm duyệt).'
                  : 'Allow rule/AI exercise suggestions (all proposals strictly require human teacher approval).'}
              </span>
            </label>
          </div>

          <Button type="submit" variant="primary" size="lg" className="w-full">
            <span>{t('auth.registerBtn')}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </form>

        <p className="mt-5 text-xs text-ink-secondary text-center">
          {lang === 'vi' ? 'Đã có tài khoản?' : 'Already registered?'}{' '}
          <Link to="/auth/login" className="font-semibold text-accent hover:underline">
            {t('nav.login')}
          </Link>
        </p>
      </Panel>
    </div>
  );
}
