import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { apiJson } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { AdminSearch, AdminPager, AdminEmpty } from '@/components/admin/AdminWorkspace';

interface Question {
  id: string;
  target: string;
  level: string;
  skill: string;
  prompt: string;
  options: string[];
  correct: number;
  active: boolean;
}
const TARGETS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'IELTS 5.5', 'IELTS 6.5', 'IELTS 7.5'];
const SKILLS: Record<string, string> = {
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  reading: 'Đọc hiểu',
  writing: 'Nhận diện cấu trúc viết',
};
const blank = {
  id: '',
  target: 'B1',
  level: 'B1',
  skill: 'grammar',
  prompt: '',
  options: ['', '', '', ''],
  correct: '' as number | '',
  active: true,
};

export function DiagnosticBankPanel() {
  const [items, setItems] = useState<Question[]>([]);
  const [form, setForm] = useState<typeof blank | null>(null);
  const [target, setTarget] = useState('B1');
  const [query, setQuery] = useState('');
  const [state, setState] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const pushToast = useUIStore((ui) => ui.pushToast);
  const load = useCallback(async () => {
    setLoading(true);
    const result = await apiJson<Question[]>('/api/v1/learning-paths/level-bank');
    if (result.ok) {
      setItems(result.data);
      setError('');
    } else setError(result.message);
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const filtered = items.filter(
    (question) =>
      (!target || question.target === target) &&
      (!state || String(question.active) === state) &&
      question.prompt.toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi')),
  );
  const save = async () => {
    if (!form || busy || form.correct === '') return;
    if (
      new Set(form.options.map((option) => option.trim().toLowerCase())).size !==
      form.options.length
    ) {
      setFormError('Các phương án trả lời phải khác nhau.');
      return;
    }
    setBusy(true);
    const result = await apiJson(
      '/api/v1/learning-paths/level-bank' + (form.id ? '/' + form.id : ''),
      { method: form.id ? 'PUT' : 'POST', body: JSON.stringify(form) },
    );
    setBusy(false);
    if (result.ok) {
      setForm(null);
      pushToast({ tone: 'success', title: 'Đã lưu câu hỏi kiểm tra' });
      await load();
    } else setFormError(result.message);
  };
  return (
    <>
      <header className="admin-section-heading">
        <div>
          <h2>Ngân hàng kiểm tra trình độ</h2>
          <p>
            {loading
              ? 'Đang tải câu hỏi…'
              : items.length +
                ' câu hỏi · ' +
                items.filter((question) => question.active).length +
                ' câu đang sử dụng'}
          </p>
        </div>
        <div className="admin-actions">
          <Button variant="secondary" size="sm" disabled={loading} onClick={() => void load()}>
            <RefreshCw size={14} />
            Cập nhật
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setForm({ ...blank, options: [...blank.options] });
              setFormError('');
            }}
          >
            <Plus size={14} />
            Thêm câu hỏi
          </Button>
        </div>
      </header>
      {error && (
        <div className="admin-body">
          <ErrorNotice message={error} onRetry={() => void load()} />
        </div>
      )}
      <div className="admin-toolbar">
        <AdminSearch
          value={query}
          onChange={(value) => {
            setQuery(value);
            setPage(1);
          }}
          label="Tìm câu hỏi"
          placeholder="Tìm nội dung câu hỏi…"
        />
        <select
          aria-label="Mức đề kiểm tra"
          value={target}
          onChange={(e) => {
            setTarget(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả mức đề</option>
          {TARGETS.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <select
          aria-label="Trạng thái câu hỏi"
          value={state}
          onChange={(e) => {
            setState(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Mọi trạng thái</option>
          <option value="true">Đang sử dụng</option>
          <option value="false">Đã ngừng sử dụng</option>
        </select>
      </div>
      {loading ? (
        <div className="admin-body">
          <LoadingSkeleton rows={4} />
        </div>
      ) : !filtered.length ? (
        <AdminEmpty
          title="Không có câu hỏi phù hợp"
          description="Đổi mức đề hoặc từ khóa tìm kiếm để xem câu hỏi khác."
        />
      ) : (
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Nội dung câu hỏi</th>
                <th>Mức đề / Kỹ năng</th>
                <th>Trạng thái</th>
                <th className="admin-row-actions">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice((page - 1) * 15, page * 15).map((question) => (
                <tr key={question.id}>
                  <td>
                    <strong className="admin-course-description">{question.prompt}</strong>
                    <small>
                      {question.options.length} phương án · Đáp án:{' '}
                      {String.fromCharCode(65 + question.correct)}
                    </small>
                  </td>
                  <td>
                    {question.target}
                    <small>{SKILLS[question.skill] || question.skill}</small>
                  </td>
                  <td>
                    <Badge tone={question.active ? 'completed' : 'neutral'}>
                      {question.active ? 'Đang sử dụng' : 'Đã ngừng'}
                    </Badge>
                  </td>
                  <td className="admin-row-actions">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setForm({ ...question, options: [...question.options] });
                        setFormError('');
                      }}
                    >
                      Chỉnh câu hỏi
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <AdminPager
        page={page}
        total={filtered.length}
        limit={15}
        onChange={setPage}
        disabled={loading}
      />
      <Modal
        open={Boolean(form)}
        onClose={() => {
          if (!busy) setForm(null);
        }}
        title={form?.id ? 'Chỉnh câu hỏi kiểm tra' : 'Thêm câu hỏi kiểm tra'}
        maxWidthClass="max-w-2xl"
      >
        {form && (
          <form
            className="admin-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <p className="admin-note">
              Thay đổi áp dụng cho lượt kiểm tra mới. Bài đang làm và lịch sử vẫn giữ nội dung đã
              giao.
            </p>
            <div className="admin-form-grid">
              <label>
                Mức đề
                <select
                  value={form.target}
                  onChange={(e) => {
                    const value = e.target.value;
                    setForm({
                      ...form,
                      target: value,
                      level:
                        (
                          { 'IELTS 5.5': 'B1', 'IELTS 6.5': 'B2', 'IELTS 7.5': 'C1' } as Record<
                            string,
                            string
                          >
                        )[value] || value,
                    });
                  }}
                >
                  {TARGETS.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label>
                Kỹ năng
                <select
                  value={form.skill}
                  onChange={(e) => setForm({ ...form, skill: e.target.value })}
                >
                  {Object.entries(SKILLS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Nội dung câu hỏi
              <textarea
                required
                minLength={5}
                maxLength={1500}
                value={form.prompt}
                onChange={(e) => setForm({ ...form, prompt: e.target.value })}
              />
            </label>
            <div className="admin-form-grid">
              {form.options.map((option, index) => (
                <label key={index}>
                  Phương án {String.fromCharCode(65 + index)}
                  <input
                    required
                    maxLength={300}
                    value={option}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        options: form.options.map((value, number) =>
                          number === index ? e.target.value : value,
                        ),
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <div className="admin-actions">
              <Button
                size="sm"
                variant="secondary"
                disabled={form.options.length >= 6}
                onClick={() => setForm({ ...form, options: [...form.options, ''] })}
              >
                Thêm phương án
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={form.options.length <= 2}
                onClick={() =>
                  setForm({
                    ...form,
                    options: form.options.slice(0, -1),
                    correct: Number(form.correct) >= form.options.length - 1 ? '' : form.correct,
                  })
                }
              >
                Bỏ phương án cuối
              </Button>
            </div>
            <label>
              Đáp án đúng
              <select
                aria-label="Đáp án đúng"
                required
                value={form.correct}
                onChange={(e) =>
                  setForm({ ...form, correct: e.target.value === '' ? '' : Number(e.target.value) })
                }
              >
                <option value="">Chọn đáp án đúng</option>
                {form.options.map((option, index) => (
                  <option key={index} value={index}>
                    {String.fromCharCode(65 + index)} · {option || 'Chưa nhập phương án'}
                  </option>
                ))}
              </select>
            </label>
            <label className="admin-checkbox">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
              <span>Sử dụng câu hỏi cho các lượt kiểm tra mới</span>
            </label>
            {formError && (
              <p className="admin-error" role="alert">
                {formError}
              </p>
            )}
            <div className="admin-dialog-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setForm(null)}>
                Hủy
              </Button>
              <Button type="submit" disabled={busy || form.correct === ''}>
                {busy ? 'Đang lưu…' : 'Lưu câu hỏi'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
