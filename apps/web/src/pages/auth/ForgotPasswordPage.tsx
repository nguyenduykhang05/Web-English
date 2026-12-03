import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useUIStore } from '@/stores/useUIStore';
import { BrandMark } from '@/layout/PublicLayout';

export default function ForgotPasswordPage() {
  const { t } = useTranslation();
  const lang = useUIStore((s) => s.lang);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.includes('@')) return;
    try {
      await fetch('/api/v1/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      setSent(true);
    } catch {
      setSent(true);
    }
  };

  return (
    <div className="school-login">
      <BrandMark />
      <div>
        <h1>{t('auth.forgotTitle')}</h1>
        <p className="login-hint">{t('auth.forgotSubtitle')}</p>
      </div>

      {sent ? (
        <div className="p-4 rounded-2xl bg-[#E3ECFF] border-2 border-[#C9D8FA] text-[#1F2A44] space-y-2 text-sm font-bold">
          <div className="flex items-center gap-2 font-extrabold text-base text-[#2A62E0]">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            <span>
              {lang === 'vi' ? 'Đã gửi hướng dẫn khôi phục' : 'Reset instructions sent'}
            </span>
          </div>
          <p>
            {lang === 'vi'
              ? `Nếu email ${email} tồn tại trong hệ thống, liên kết đặt lại mật khẩu có hiệu lực trong 30 phút đã được gửi qua Mailpit/SMTP.`
              : `If ${email} matches an account, a 30-minute reset link has been queued.`}
          </p>
          <div className="pt-2">
            <Link to="/auth/login" className="font-extrabold text-[#2A62E0] underline">
              {lang === 'vi' ? 'Quay lại đăng nhập' : 'Back to login'}
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="school-login-form">
          <div>
            <label htmlFor="forgot-email" className="block mb-1.5">
              {t('auth.email')}
            </label>
            <input
              id="forgot-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="minhanh@example.com"
            />
          </div>

          <button type="submit" className="school-login-submit">
            {t('auth.sendResetBtn')}
          </button>

          <p className="login-register">
            <Link to="/auth/login" className="hover:underline">
              {lang === 'vi' ? 'Quay lại trang đăng nhập' : 'Return to sign in'}
            </Link>
          </p>
        </form>
      )}
    </div>
  );
}
