import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { useTranslation } from 'react-i18next';
import { setAccessToken, setStoredAuthUser } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { learningDestinationAfterLogin } from '@/lib/learningDestinations';
import { DEV_TEST_ACCOUNTS, SHOW_DEV_TEST_ACCOUNTS } from '@/lib/devTestAccounts';
import { ErrorNotice } from '@/components/ui/States';
import { BrandMark } from '@/layout/PublicLayout';

export default function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setPreviewRole, pushToast, lang } = useUIStore();
  const vi = lang === 'vi';
  const [searchParams] = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeQuickRole, setActiveQuickRole] = useState<'admin' | 'teacher' | 'student' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const executeLogin = async (
    loginEmail: string,
    loginPassword: string,
    roleHint?: 'admin' | 'teacher' | 'student',
  ) => {
    setErrorMsg(null);
    if (!loginEmail.includes('@') || loginPassword.length < 6) {
      setErrorMsg(
        vi
          ? 'Vui lòng nhập email hợp lệ và mật khẩu tối thiểu 6 ký tự.'
          : 'Please enter a valid email and at least 6 password characters.',
      );
      return;
    }

    setLoading(true);
    if (roleHint) {
      setActiveQuickRole(roleHint);
    }

    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });

      if (res.ok) {
        const payload = (await res.json()) as {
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
        const role = payload.data?.user?.role ?? roleHint ?? 'student';
        if (payload.data?.accessToken) {
          setAccessToken(payload.data.accessToken);
        }
        setStoredAuthUser({
          id: payload.data?.user?.id,
          email: payload.data?.user?.email,
          fullName: payload.data?.user?.fullName,
          role,
          timezone: payload.data?.user?.timezone,
          locale: payload.data?.user?.locale,
        });
        pushToast({
          tone: 'success',
          title: vi ? 'Đăng nhập thành công' : 'Signed in successfully',
        });
        setPreviewRole(role);
        navigate(learningDestinationAfterLogin(searchParams.get('activity'), role), { replace: true });
        return;
      }

      if (res.status === 401 || res.status === 403 || res.status === 423 || res.status === 429) {
        const errPayload = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        const rawMsg = errPayload.error?.message;
        let localizedMsg = rawMsg;
        if (res.status === 429) {
          localizedMsg = vi
            ? 'Bạn thao tác quá nhanh, vui lòng thử lại sau vài giây.'
            : 'Too many login attempts, please wait a moment.';
        } else if (rawMsg === 'Invalid credentials' || res.status === 401) {
          localizedMsg = vi
            ? 'Email hoặc mật khẩu không chính xác. Bạn kiểm tra lại rồi thử nhé.'
            : 'Invalid credentials. Check your email and password and try again.';
        } else if (
          rawMsg === 'Account is temporarily locked due to failed logins' ||
          res.status === 423
        ) {
          localizedMsg = vi
            ? 'Tài khoản đang bị tạm khoá do đăng nhập sai nhiều lần.'
            : 'Account is temporarily locked due to failed logins.';
        }
        setErrorMsg(
          localizedMsg ?? (vi ? 'Email hoặc mật khẩu không đúng.' : 'Invalid credentials.'),
        );
        return;
      }

      setErrorMsg(
        vi
          ? 'Không thể đăng nhập lúc này, vui lòng kiểm tra lại thông tin hoặc thử lại.'
          : 'Unable to sign in right now. Please check your credentials and try again.',
      );
    } catch {
      setErrorMsg(
        vi
          ? 'Không thể kết nối máy chủ xác thực, vui lòng thử lại sau.'
          : 'Unable to reach authentication server, please try again.',
      );
    } finally {
      setLoading(false);
      setActiveQuickRole(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await executeLogin(email, password);
  };

  const handleQuickLogin = (acc: (typeof DEV_TEST_ACCOUNTS)[number]) => {
    setEmail(acc.email);
    setPassword(acc.password);
    void executeLogin(acc.email, acc.password, acc.role);
  };

return (
    <div className="school-login">
      <BrandMark />
      <div>
        <h1>{vi ? 'Đăng nhập' : t('auth.loginTitle')}</h1>
        <p className="login-hint">
          {vi
            ? 'Tiếp tục việc học hoặc quản lý lớp học trong không gian của bạn.'
            : 'Continue learning or managing your classes in your own workspace.'}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="school-login-form" noValidate>
        {errorMsg && <ErrorNotice message={errorMsg} />}

        <div>
          <label htmlFor="login-email" className="block mb-1.5">
            {t('auth.email')}
          </label>
          <input
            id="login-email"
            type="email"
            required
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="login-password">{t('auth.password')}</label>
            <Link to="/auth/forgot-password" className="text-sm hover:underline">
              {vi ? 'Quên mật khẩu?' : 'Forgot password?'}
            </Link>
          </div>
          <div className="password-field">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={
                showPassword
                  ? vi
                    ? 'Ẩn mật khẩu'
                    : 'Hide password'
                  : vi
                    ? 'Hiện mật khẩu'
                    : 'Show password'
              }
              aria-pressed={showPassword}
            >
              {showPassword ? (vi ? 'Ẩn' : 'Hide') : vi ? 'Hiện' : 'Show'}
            </button>
          </div>
        </div>

        <button type="submit" className="school-login-submit" disabled={loading}>
          {loading && !activeQuickRole
            ? vi
              ? 'Đang đăng nhập…'
              : 'Signing in…'
            : vi
              ? 'Đăng nhập'
              : t('auth.loginBtn')}
        </button>
      </form>

      {SHOW_DEV_TEST_ACCOUNTS && (
        <section
          className="dev-quick-login"
          aria-label={vi ? 'Đăng nhập nhanh tài khoản test' : 'Quick test account login'}
        >
          <div className="dev-quick-login-header">
            <span>{vi ? 'Tài khoản test nhanh' : 'Quick test accounts'}</span>
            <small>{vi ? 'Nhấn để đăng nhập ngay' : 'Click to sign in'}</small>
          </div>
          <div className="dev-quick-login-list">
            {DEV_TEST_ACCOUNTS.map((acc) => {
              const isBusy = loading && activeQuickRole === acc.role;
              return (
                <button
                  key={acc.role}
                  type="button"
                  className="dev-quick-login-row"
                  disabled={loading}
                  onClick={() => handleQuickLogin(acc)}
                >
                  <span className="dev-quick-login-info">
                    <strong>{vi ? acc.label : acc.labelEn}</strong>
                    <code>
                      {acc.email} · {acc.password}
                    </code>
                  </span>
                  <span className="dev-quick-login-action">
                    {isBusy
                      ? vi
                        ? 'Đang vào…'
                        : 'Signing in…'
                      : vi
                        ? 'Đăng nhập →'
                        : 'Sign in →'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <p className="login-register">
        {vi ? 'Chưa có tài khoản?' : 'New here?'}{' '}
        <Link to="/auth/register">{t('nav.register')}</Link>
      </p>
    </div>
  );
}
