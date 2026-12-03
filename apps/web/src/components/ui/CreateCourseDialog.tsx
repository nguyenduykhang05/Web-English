import { useState, type FormEvent } from 'react';
import { apiJson } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Modal } from './Modal';
import { Button } from './Button';
export function CreateCourseDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [goal, setGoal] = useState('');
  const [level, setLevel] = useState('');
  const [busy, setBusy] = useState(false);
  const pushToast = useUIStore((state) => state.pushToast);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const result = await apiJson('/api/v1/courses', {
      method: 'POST',
      body: JSON.stringify({
        title: title.trim(),
        slug: slug.trim().toLowerCase(),
        description: description.trim(),
        goalType: goal,
        targetCefrRange: [level],
        isPublished: false,
        syllabusOutline: [],
      }),
    });
    setBusy(false);
    if (!result.ok) {
      pushToast({ tone: 'danger', title: 'Chưa tạo được khóa học', description: result.message });
      return;
    }
    pushToast({
      tone: 'success',
      title: 'Đã tạo khóa học',
      description: 'Thêm gói học, rồi mở đăng ký khi thông tin đã đầy đủ.',
    });
    setTitle('');
    setSlug('');
    setDescription('');
    setGoal('');
    setLevel('');
    onCreated();
  };
  return (
    <Modal open={open} onClose={onClose} title="Tạo khóa học">
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        <label className="flex flex-col gap-2">
          Tên khóa học
          <input
            required
            minLength={2}
            maxLength={160}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="rounded-lg border border-hairline p-3 bg-surface"
          />
        </label>
        <label className="flex flex-col gap-2">
          Mã đường dẫn
          <input
            required
            minLength={2}
            maxLength={100}
            pattern="[a-z0-9-]+"
            placeholder="giao-tiep-cong-viec"
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            className="rounded-lg border border-hairline p-3 bg-surface"
          />
        </label>
        <label className="flex flex-col gap-2">
          Mục đích học
          <select
            aria-label="Mục đích học"
            required
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            className="rounded-lg border border-hairline p-3 bg-surface"
          >
            <option value="">Chọn mục đích</option>
            {Object.entries({
              communication: 'Giao tiếp',
              ielts: 'IELTS',
              toeic: 'TOEIC',
              business: 'Công việc',
              interview: 'Phỏng vấn',
              kids: 'Tiếng Anh trẻ em',
              other: 'Khác',
            }).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-2">
          Trình độ khóa học
          <select
            aria-label="Trình độ khóa học"
            required
            value={level}
            onChange={(event) => setLevel(event.target.value)}
            className="rounded-lg border border-hairline p-3 bg-surface"
          >
            <option value="">Chọn trình độ</option>
            {['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-2">
          Nội dung khóa học
          <textarea
            required
            rows={4}
            maxLength={2000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="rounded-lg border border-hairline p-3 bg-surface"
          />
        </label>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            Đóng
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Đang tạo…' : 'Tạo khóa học'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
