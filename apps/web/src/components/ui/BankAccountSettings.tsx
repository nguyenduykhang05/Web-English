import { useEffect, useState, type FormEvent } from 'react';
import { apiJson } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Panel } from './Panel';
import { Button } from './Button';
export function BankAccountSettings() {
  const [bank, setBank] = useState({
    bankName: '',
    bankBin: '',
    accountNumber: '',
    accountHolder: '',
  });
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const pushToast = useUIStore((state) => state.pushToast);
  useEffect(() => {
    void apiJson<Record<string, typeof bank>>('/api/v1/settings').then((response) => {
      if (response.ok) {
        if (response.data['payments.bankAccount']) setBank(response.data['payments.bankAccount']);
        setReady(true);
      }
    });
  }, []);
  const save = async (event: FormEvent) => {
    event.preventDefault();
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
    <Panel className="workspace-panel">
      <h2>Tài khoản nhận học phí</h2>
      <p>VietQR chỉ được tạo từ thông tin ngân hàng do quản trị viên cung cấp.</p>
      <form onSubmit={(event) => void save(event)} className="grid sm:grid-cols-2 gap-4 mt-4">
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
                key === 'bankBin' ? '[0-9]{6}' : key === 'accountNumber' ? '[0-9]{6,30}' : undefined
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
    </Panel>
  );
}
