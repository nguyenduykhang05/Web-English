import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Landmark } from 'lucide-react';
import { apiJson } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Panel } from './Panel';
import { Button } from './Button';
import { ErrorNotice } from './States';
export function BankAccountSettings() {
  const [bank, setBank] = useState({
    bankName: '',
    bankBin: '',
    accountNumber: '',
    accountHolder: '',
  });
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pushToast = useUIStore((state) => state.pushToast);
  const load = useCallback(async () => {
    const response = await apiJson<Record<string, typeof bank>>('/api/v1/settings');
    if (response.ok) {
      if (response.data['payments.bankAccount']) setBank(response.data['payments.bankAccount']);
      setReady(true);
      setError('');
    } else {
      setError(response.message);
      setReady(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    const response = await apiJson('/api/v1/settings', {
      method: 'PUT',
      body: JSON.stringify({ key: 'payments.bankAccount', value: bank }),
    });
    setSaving(false);
    pushToast({
      tone: response.ok ? 'success' : 'danger',
      title: response.ok ? 'Đã lưu tài khoản nhận học phí' : 'Chưa lưu được tài khoản',
      description: response.ok ? undefined : response.message,
    });
  };
  return (
    <Panel className="workspace-panel admin-bank-layout">
      <div className="admin-settings-intro">
        <Landmark size={34} strokeWidth={1.3} aria-hidden="true" />
        <h2>Tài khoản nhận học phí</h2>
        <p>Thông tin dùng để tạo mã VietQR và hướng dẫn học viên chuyển khoản.</p>
      </div>
      <div>
        {error && <ErrorNotice message={error} onRetry={() => void load()} />}
        <form onSubmit={(event) => void save(event)} className="admin-form">
          {Object.entries({
            bankName: 'Tên ngân hàng',
            bankBin: 'Mã BIN ngân hàng (6 chữ số)',
            accountNumber: 'Số tài khoản',
            accountHolder: 'Tên chủ tài khoản',
          }).map(([key, label]) => (
            <label className="flex flex-col gap-2 text-sm" key={key}>
              {label}
              <input
                disabled={!ready || saving}
                required
                value={bank[key as keyof typeof bank]}
                pattern={
                  key === 'bankBin'
                    ? '[0-9]{6}'
                    : key === 'accountNumber'
                      ? '[0-9]{6,30}'
                      : undefined
                }
                onChange={(event) => setBank({ ...bank, [key]: event.target.value.trimStart() })}
                className="rounded-lg border border-hairline p-3 bg-surface"
              />
            </label>
          ))}
          <Button type="submit" disabled={!ready || saving}>
            {saving ? 'Đang lưu…' : 'Lưu tài khoản ngân hàng'}
          </Button>
        </form>
      </div>
    </Panel>
  );
}
