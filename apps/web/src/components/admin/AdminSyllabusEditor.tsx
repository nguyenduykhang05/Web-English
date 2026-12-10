import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiJson, type ApiCourseDto, type ApiCourseSyllabusUnitDto } from '@/lib/apiClient';
import { SKILL_LABELS } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useUIStore } from '@/stores/useUIStore';

export function AdminSyllabusEditor({
  course,
  onClose,
  onSaved,
}: {
  course: ApiCourseDto;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [units, setUnits] = useState<ApiCourseSyllabusUnitDto[]>(
    () => course.syllabusUnits?.map((unit) => ({ ...unit })) ?? [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pushToast = useUIStore((state) => state.pushToast);
  const update = (index: number, patch: Partial<ApiCourseSyllabusUnitDto>) =>
    setUnits((previous) => previous.map((unit, i) => (i === index ? { ...unit, ...patch } : unit)));
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    const syllabusUnits = units.map((unit, i) => ({
      unitNumber: i + 1,
      title: unit.title.trim(),
      skillFocus: unit.skillFocus || undefined,
      summary: unit.summary?.trim() || undefined,
      materialUrl: unit.materialUrl?.trim() || undefined,
      homeworkHint: unit.homeworkHint?.trim() || undefined,
    }));
    const result = await apiJson('/api/v1/courses/' + (course.id || course._id), {
      method: 'PATCH',
      body: JSON.stringify({ syllabusUnits }),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    pushToast({ tone: 'success', title: 'Đã lưu giáo trình theo buổi' });
    onSaved();
    onClose();
  };
  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Giáo trình theo buổi"
      subtitle={course.title}
      maxWidthClass="max-w-2xl"
    >
      <form
        className="admin-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {!units.length && (
          <p className="admin-review-copy">
            Chưa có nội dung theo buổi. Thêm bài học để giáo viên sử dụng khi chuẩn bị lớp.
          </p>
        )}
        {units.map((unit, index) => (
          <fieldset className="admin-syllabus-unit" key={index} disabled={busy}>
            <legend>Buổi {index + 1}</legend>
            <div className="admin-form-grid">
              <label>
                Tên bài học
                <input
                  required
                  maxLength={160}
                  value={unit.title}
                  onChange={(event) => update(index, { title: event.target.value })}
                />
              </label>
              <label>
                Kỹ năng trọng tâm
                <select
                  value={unit.skillFocus || ''}
                  onChange={(event) =>
                    update(index, {
                      skillFocus: (event.target.value ||
                        undefined) as ApiCourseSyllabusUnitDto['skillFocus'],
                    })
                  }
                >
                  <option value="">Chọn kỹ năng</option>
                  {Object.entries(SKILL_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label.vi}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Nội dung / Mục tiêu
              <textarea
                maxLength={400}
                value={unit.summary || ''}
                onChange={(event) => update(index, { summary: event.target.value })}
              />
            </label>
            <label>
              Link tài liệu
              <input
                type="url"
                pattern="https?://.*"
                value={unit.materialUrl || ''}
                onChange={(event) => update(index, { materialUrl: event.target.value })}
              />
            </label>
            <label>
              Bài tập gợi ý
              <input
                maxLength={300}
                value={unit.homeworkHint || ''}
                onChange={(event) => update(index, { homeworkHint: event.target.value })}
              />
            </label>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => setUnits((previous) => previous.filter((_, i) => i !== index))}
            >
              <Trash2 size={13} />
              Xóa buổi {index + 1}
            </Button>
          </fieldset>
        ))}
        <Button
          variant="secondary"
          disabled={busy || units.length >= 60}
          onClick={() =>
            setUnits((previous) => [...previous, { unitNumber: previous.length + 1, title: '' }])
          }
        >
          <Plus size={14} />
          Thêm buổi học
        </Button>
        {error && (
          <p role="alert" className="admin-error">
            {error}
          </p>
        )}
        <div className="admin-dialog-actions">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Đóng
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Đang lưu…' : 'Lưu giáo trình'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
