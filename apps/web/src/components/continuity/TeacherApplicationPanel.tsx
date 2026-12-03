import { useCallback, useEffect, useState } from 'react';
import { apiJson, getStoredAuthUser } from '@/lib/apiClient';
import { Panel } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { GraduationCap } from 'lucide-react';
interface Application {
  _id: string;
  teacherId: { fullName: string; email: string };
  status: string;
  decidedAt?: string;
  note?: string;
  profile: {
    bio: string;
    certifications: string[];
    specialties: string[];
    cefrLevels: string[];
    experienceYears: number;
    education: string;
  };
}
export function TeacherApplicationPanel() {
  const admin = getStoredAuthUser()?.role === 'admin';
  const [items, setItems] = useState<Application[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [bio, setBio] = useState('');
  const [education, setEducation] = useState('');
  const [certifications, setCertifications] = useState('');
  const [years, setYears] = useState(0);
  const [specialty, setSpecialty] = useState('communication');
  const [levels, setLevels] = useState<string[]>(['A2', 'B1', 'B2']);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    const r = await apiJson<Application[]>('/api/v1/teachers/applications');
    if (!r.ok) {
      setMessage(r.message);
      return;
    }
    setItems(r.data);
    const latest = r.data[0]?.profile;
    if (latest) {
      setBio(latest.bio);
      setEducation(latest.education);
      setCertifications(latest.certifications.join('\n'));
      setYears(latest.experienceYears);
      setSpecialty(latest.specialties[0] || 'communication');
      setLevels(latest.cefrLevels);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const pending = items.filter((item) => item.status === 'pending');
  async function decide(id: string, accepted: boolean) {
    if (!accepted && !notes[id]?.trim()) {
      setMessage('Hãy nhập lý do từ chối.');
      return;
    }
    setBusy(true);
    const r = await apiJson(`/api/v1/teachers/applications/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ accepted, note: notes[id] || '' }),
    });
    setBusy(false);
    setMessage(r.ok ? 'Đã xử lý hồ sơ; kết quả được lưu trong lịch sử.' : r.message);
    if (r.ok) await load();
  }
  return (
    <Panel className="continuity-panel teacher-application-panel">
      <h2 className="text-xl font-bold">
        <GraduationCap size={21} aria-hidden="true" />
        {admin ? 'Duyệt hồ sơ chuyên môn giáo viên' : 'Gửi hồ sơ chuyên môn để xét duyệt'}
      </h2>
      {message && <p role="status">{message}</p>}
      {!admin && pending.length === 0 && (
        <details open={items.length === 0}>
          <summary>
            {items.length ? 'Cập nhật và gửi lại hồ sơ chuyên môn' : 'Thông tin hồ sơ chuyên môn'}
          </summary>
          <form
            className="continuity-grid teacher-profile-form"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const r = await apiJson('/api/v1/teachers/applications', {
                method: 'POST',
                body: JSON.stringify({
                  bio,
                  education,
                  experienceYears: years,
                  certifications: certifications
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean),
                  specialties: [specialty],
                  cefrLevels: levels,
                }),
              });
              setBusy(false);
              setMessage(
                r.ok
                  ? 'Đã gửi hồ sơ; thông tin được công bố sau khi quản trị viên duyệt.'
                  : r.message,
              );
              if (r.ok) await load();
            }}
          >
            <label>
              Giới thiệu chuyên môn
              <textarea
                required
                minLength={20}
                maxLength={1500}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
            </label>
            <label>
              Học vấn
              <input
                required
                minLength={2}
                value={education}
                onChange={(e) => setEducation(e.target.value)}
              />
            </label>
            <label>
              Số năm kinh nghiệm
              <input
                required
                type="number"
                min={0}
                max={60}
                value={years}
                onChange={(e) => setYears(Number(e.target.value))}
              />
            </label>
            <label>
              Chứng chỉ (mỗi dòng một chứng chỉ)
              <textarea
                required
                value={certifications}
                onChange={(e) => setCertifications(e.target.value)}
              />
            </label>
            <label>
              Chuyên môn
              <select value={specialty} onChange={(e) => setSpecialty(e.target.value)}>
                {[
                  ['communication', 'Giao tiếp'],
                  ['ielts', 'IELTS'],
                  ['toeic', 'TOEIC'],
                  ['business', 'Công việc'],
                  ['kids', 'Trẻ em'],
                  ['interview', 'Phỏng vấn'],
                  ['other', 'Khác'],
                ].map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="teacher-level-options">
              <legend>Trình độ có thể giảng dạy</legend>
              {['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((level) => (
                <label className="continuity-option" key={level}>
                  <input
                    type="checkbox"
                    checked={levels.includes(level)}
                    onChange={(e) =>
                      setLevels(
                        e.target.checked ? [...levels, level] : levels.filter((l) => l !== level),
                      )
                    }
                  />
                  {level}
                </label>
              ))}
            </fieldset>
            <Button type="submit" disabled={busy || !levels.length}>
              Gửi hồ sơ
            </Button>
          </form>
        </details>
      )}
      <h3 className="font-bold">Hồ sơ đang chờ duyệt ({pending.length})</h3>
      {!pending.length && <p>Không có hồ sơ chờ xử lý.</p>}
      {pending.map((item) => (
        <article className="continuity-record" key={item._id}>
          <strong>{item.teacherId.fullName}</strong>
          <p>{item.teacherId.email}</p>
          <p>{item.profile.bio}</p>
          <p>
            {item.profile.education} · {item.profile.experienceYears} năm kinh nghiệm
          </p>
          <p>Chứng chỉ: {item.profile.certifications.join(', ')}</p>
          <p>
            {item.profile.specialties.join(', ')} · {item.profile.cefrLevels.join(', ')}
          </p>
          {admin && (
            <>
              <label>
                Nhận xét
                <input
                  value={notes[item._id] || ''}
                  onChange={(e) => setNotes({ ...notes, [item._id]: e.target.value })}
                />
              </label>
              <Button disabled={busy} onClick={() => void decide(item._id, true)}>
                Phê duyệt
              </Button>
              <Button
                disabled={busy}
                variant="secondary"
                onClick={() => void decide(item._id, false)}
              >
                Từ chối
              </Button>
            </>
          )}
        </article>
      ))}
      <details open>
        <summary>Lịch sử hồ sơ đã xử lý</summary>
        {items
          .filter((item) => item.status !== 'pending')
          .map((item) => (
            <article className="continuity-record" key={item._id}>
              <strong>
                {item.teacherId.fullName} ·{' '}
                {item.status === 'approved' ? 'Đã phê duyệt' : 'Đã từ chối'}
              </strong>
              <p>
                {item.decidedAt ? new Date(item.decidedAt).toLocaleString('vi-VN') : ''} ·{' '}
                {item.note}
              </p>
            </article>
          ))}
      </details>
    </Panel>
  );
}
