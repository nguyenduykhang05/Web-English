import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, RefreshCw } from 'lucide-react';
import { apiJson, type ApiCourseDto, type ApiPackageDto } from '@/lib/apiClient';
import { formatVND } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { CreateCourseDialog } from '@/components/ui/CreateCourseDialog';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { AdminSyllabusEditor } from '@/components/admin/AdminSyllabusEditor';
import {
  AdminPage,
  AdminSection,
  AdminTabs,
  AdminSearch,
  AdminMetrics,
  AdminEmpty,
  AdminCourseIdentity,
  GOAL_NAMES,
} from '@/components/admin/AdminWorkspace';

type PackageRow = ApiPackageDto & {
  courseId: string;
  courseTitle: string;
  coursePublished: boolean;
};
const blankPackage = {
  courseId: '',
  code: '',
  name: '',
  sessionsCount: 12,
  durationMinutes: 60,
  validityDays: 90,
  priceVnd: '',
  isActive: true,
};

export default function AdminCoursesPage() {
  const [courses, setCourses] = useState<ApiCourseDto[]>([]);
  const [syllabusCourse, setSyllabusCourse] = useState<ApiCourseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'packages' ? 'packages' : 'courses';
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<ApiCourseDto | null>(null);
  const [courseTitle, setCourseTitle] = useState('');
  const [description, setDescription] = useState('');
  const [published, setPublished] = useState(false);
  const [pkgOpen, setPkgOpen] = useState(false);
  const [editingPackage, setEditingPackage] = useState<PackageRow | null>(null);
  const [pkg, setPkg] = useState(blankPackage);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const pushToast = useUIStore((state) => state.pushToast);
  const load = useCallback(async () => {
    setLoading(true);
    const result = await apiJson<ApiCourseDto[]>('/api/v1/courses?includeUnpublished=true');
    if (result.ok) {
      setCourses(result.data);
      setError('');
    } else setError(result.message);
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const packages = useMemo(
    () =>
      courses.flatMap((course) =>
        course.packages.map((item) => ({
          ...item,
          courseId: course.id || course._id || '',
          courseTitle: course.title,
          coursePublished: course.isPublished,
        })),
      ),
    [courses],
  );
  const filteredCourses = courses.filter((course) =>
    [course.title, GOAL_NAMES[course.goalType]].some((value) =>
      value?.toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi')),
    ),
  );
  const filteredPackages = packages.filter((item) =>
    [item.name, item.code, item.courseTitle].some((value) =>
      value?.toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi')),
    ),
  );
  const openPackage = (item?: PackageRow, courseId?: string) => {
    setEditingPackage(item || null);
    setPkg(
      item
        ? {
            courseId: item.courseId,
            code: item.code,
            name: item.name,
            sessionsCount: item.sessionsCount,
            durationMinutes: item.durationMinutes,
            validityDays: item.validityDays,
            priceVnd: String(item.priceVnd),
            isActive: item.isActive,
          }
        : { ...blankPackage, courseId: courseId || courses[0]?.id || courses[0]?._id || '' },
    );
    setFormError('');
    setPkgOpen(true);
  };
  const savePackage = async () => {
    if (busy) return;
    setBusy(true);
    setFormError('');
    const result = await apiJson(
      '/api/v1/courses/packages' +
        (editingPackage ? '/' + (editingPackage.id || editingPackage._id) : ''),
      {
        method: editingPackage ? 'PATCH' : 'POST',
        body: JSON.stringify({ ...pkg, priceVnd: Number(pkg.priceVnd) }),
      },
    );
    setBusy(false);
    if (result.ok) {
      setPkgOpen(false);
      pushToast({
        tone: 'success',
        title: editingPackage ? 'Đã cập nhật gói học' : 'Đã thêm gói học',
      });
      await load();
    } else setFormError(result.message);
  };
  const saveCourse = async () => {
    if (!editingCourse || busy) return;
    if (published && !editingCourse.packages.some((item) => item.isActive)) {
      setFormError('Thêm ít nhất một gói đang mở bán trước khi mở đăng ký khóa học.');
      return;
    }
    setBusy(true);
    setFormError('');
    const result = await apiJson('/api/v1/courses/' + (editingCourse.id || editingCourse._id), {
      method: 'PATCH',
      body: JSON.stringify({
        title: courseTitle.trim(),
        description: description.trim(),
        isPublished: published,
      }),
    });
    setBusy(false);
    if (result.ok) {
      setEditingCourse(null);
      pushToast({ tone: 'success', title: 'Đã cập nhật khóa học' });
      await load();
    } else setFormError(result.message);
  };
  return (
    <AdminPage
      title="Khóa học & gói học"
      description="Quản lý nội dung đào tạo, thời lượng và học phí trước khi mở đăng ký."
      actions={
        <>
          <Button variant="secondary" disabled={loading} onClick={() => void load()}>
            <RefreshCw size={15} />
            Cập nhật
          </Button>
          <Button variant="secondary" onClick={() => setCreateOpen(true)}>
            Tạo khóa học
          </Button>
          <Button disabled={!courses.length} onClick={() => openPackage()}>
            <Plus size={15} />
            Thêm gói học
          </Button>
        </>
      }
    >
      <AdminMetrics
        items={[
          {
            label: 'Khóa đang mở đăng ký',
            value: loading ? null : courses.filter((course) => course.isPublished).length,
          },
          {
            label: 'Gói đang mở bán',
            value: loading
              ? null
              : packages.filter((item) => item.isActive && item.coursePublished).length,
          },
          {
            label: 'Khóa học bản nháp',
            value: loading ? null : courses.filter((course) => !course.isPublished).length,
          },
        ]}
      />
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <AdminSection>
        <AdminTabs
          value={tab}
          onChange={(value) => {
            setParams({ tab: value });
            setQuery('');
          }}
          items={[
            { value: 'courses', label: 'Chương trình đào tạo', count: courses.length },
            { value: 'packages', label: 'Gói học & biểu phí', count: packages.length },
          ]}
        />
        <div className="admin-toolbar">
          <AdminSearch
            value={query}
            onChange={setQuery}
            label="Tìm khóa hoặc gói học"
            placeholder={
              tab === 'courses'
                ? 'Tên khóa học hoặc mục tiêu đào tạo…'
                : 'Tên gói, mã gói hoặc khóa học…'
            }
          />
        </div>
        {loading ? (
          <div className="admin-body">
            <LoadingSkeleton rows={4} />
          </div>
        ) : tab === 'courses' ? (
          !filteredCourses.length ? (
            <AdminEmpty
              title="Chưa có khóa học phù hợp"
              description="Tạo chương trình đào tạo, thêm gói học rồi mở đăng ký."
            />
          ) : (
            <div className="admin-table-scroll">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Chương trình</th>
                    <th>Mục tiêu</th>
                    <th>Gói học</th>
                    <th>Trạng thái</th>
                    <th className="admin-row-actions">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCourses.map((course) => (
                    <tr key={course.id || course._id}>
                      <td>
                        <AdminCourseIdentity
                          title={course.title}
                          description={course.description}
                        />
                      </td>
                      <td>
                        {GOAL_NAMES[course.goalType] || course.goalType}
                        <small>{course.targetCefrRange?.join(' – ')}</small>
                      </td>
                      <td>
                        {course.packages.length} gói
                        <small>
                          {course.packages.filter((item) => item.isActive).length} gói đang bật
                        </small>
                      </td>
                      <td>
                        <Badge tone={course.isPublished ? 'completed' : 'neutral'}>
                          {course.isPublished ? 'Đang mở đăng ký' : 'Bản nháp'}
                        </Badge>
                      </td>
                      <td className="admin-row-actions">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setSyllabusCourse(course)}
                        >
                          Giáo trình
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setEditingCourse(course);
                            setCourseTitle(course.title);
                            setDescription(course.description);
                            setPublished(course.isPublished);
                            setFormError('');
                          }}
                        >
                          Chỉnh sửa
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openPackage(undefined, course.id || course._id)}
                        >
                          Thêm gói
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : !filteredPackages.length ? (
          <AdminEmpty title="Chưa có gói học phù hợp" />
        ) : (
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Gói học / Chương trình</th>
                  <th>Quyền lợi buổi học</th>
                  <th>Học phí</th>
                  <th>Trạng thái</th>
                  <th className="admin-row-actions">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filteredPackages.map((item) => (
                  <tr key={item.id || item._id}>
                    <td>
                      <AdminCourseIdentity
                        title={item.name}
                        description={item.courseTitle + ' · ' + item.code}
                      />
                    </td>
                    <td>
                      {item.sessionsCount} buổi × {item.durationMinutes} phút
                      <small>Hạn dùng {item.validityDays} ngày</small>
                    </td>
                    <td className="admin-number">
                      {formatVND(item.priceVnd)}
                      <small>
                        {formatVND(Math.round(item.priceVnd / item.sessionsCount))}/buổi
                      </small>
                    </td>
                    <td>
                      <Badge tone={item.isActive && item.coursePublished ? 'completed' : 'neutral'}>
                        {!item.isActive
                          ? 'Ngừng bán'
                          : !item.coursePublished
                            ? 'Chờ mở khóa học'
                            : 'Đang mở bán'}
                      </Badge>
                    </td>
                    <td className="admin-row-actions">
                      <Button size="sm" variant="secondary" onClick={() => openPackage(item)}>
                        Thiết lập gói
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminSection>
      <CreateCourseDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          setCreateOpen(false);
          void load();
        }}
      />
      {syllabusCourse && (
        <AdminSyllabusEditor
          course={syllabusCourse}
          onClose={() => setSyllabusCourse(null)}
          onSaved={() => void load()}
        />
      )}
      <Modal
        open={Boolean(editingCourse)}
        onClose={() => {
          if (!busy) setEditingCourse(null);
        }}
        title="Chỉnh sửa khóa học"
      >
        <form
          className="admin-form"
          onSubmit={(e) => {
            e.preventDefault();
            void saveCourse();
          }}
        >
          <label>
            Tên khóa học
            <input
              required
              minLength={2}
              maxLength={160}
              value={courseTitle}
              onChange={(e) => setCourseTitle(e.target.value)}
            />
          </label>
          <label>
            Nội dung & đầu ra
            <textarea
              required
              minLength={10}
              maxLength={5000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label>
            Trạng thái đăng ký
            <select
              value={published ? 'published' : 'draft'}
              onChange={(e) => setPublished(e.target.value === 'published')}
            >
              <option value="draft">Bản nháp / Tạm dừng nhận đăng ký mới</option>
              <option value="published">Mở đăng ký</option>
            </select>
            <small>Thay đổi trạng thái không hủy các gói học viên đã mua.</small>
          </label>
          {formError && (
            <p className="admin-error" role="alert">
              {formError}
            </p>
          )}
          <div className="admin-dialog-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setEditingCourse(null)}>
              Hủy
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Đang lưu…' : 'Lưu khóa học'}
            </Button>
          </div>
        </form>
      </Modal>
      <Modal
        open={pkgOpen}
        onClose={() => {
          if (!busy) setPkgOpen(false);
        }}
        title={editingPackage ? 'Thiết lập gói học' : 'Thêm gói học'}
        maxWidthClass="max-w-2xl"
      >
        <form
          className="admin-form"
          onSubmit={(e) => {
            e.preventDefault();
            void savePackage();
          }}
        >
          <label>
            Chương trình đào tạo
            <select
              required
              disabled={Boolean(editingPackage)}
              value={pkg.courseId}
              onChange={(e) => setPkg({ ...pkg, courseId: e.target.value })}
            >
              <option value="">Chọn khóa học</option>
              {courses.map((course) => (
                <option key={course.id || course._id} value={course.id || course._id}>
                  {course.title}
                </option>
              ))}
            </select>
          </label>
          <div className="admin-form-grid">
            <label>
              Mã gói
              <input
                required
                minLength={2}
                maxLength={60}
                value={pkg.code}
                onChange={(e) => setPkg({ ...pkg, code: e.target.value.toUpperCase() })}
              />
            </label>
            <label>
              Tên gói
              <input
                required
                minLength={2}
                maxLength={160}
                value={pkg.name}
                onChange={(e) => setPkg({ ...pkg, name: e.target.value })}
              />
            </label>
            <label>
              Số buổi
              <input
                required
                type="number"
                min={1}
                max={200}
                step={1}
                value={pkg.sessionsCount}
                onChange={(e) => setPkg({ ...pkg, sessionsCount: Number(e.target.value) })}
              />
            </label>
            <label>
              Thời lượng một buổi
              <select
                value={pkg.durationMinutes}
                onChange={(e) => setPkg({ ...pkg, durationMinutes: Number(e.target.value) })}
              >
                {[
                  ...new Set([
                    60,
                    90,
                    120,
                    ...(editingPackage ? [editingPackage.durationMinutes] : []),
                  ]),
                ]
                  .sort((a, b) => a - b)
                  .map((value) => (
                    <option value={value} key={value}>
                      {value} phút
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Hạn dùng (ngày)
              <input
                required
                type="number"
                min={7}
                max={730}
                value={pkg.validityDays}
                onChange={(e) => setPkg({ ...pkg, validityDays: Number(e.target.value) })}
              />
            </label>
            <label>
              Học phí trọn gói (đ)
              <input
                required
                type="number"
                min={0}
                max={200000000}
                step={1000}
                value={pkg.priceVnd}
                onChange={(e) => setPkg({ ...pkg, priceVnd: e.target.value })}
              />
            </label>
          </div>
          <label>
            Trạng thái gói
            <select
              value={pkg.isActive ? 'active' : 'inactive'}
              onChange={(e) => setPkg({ ...pkg, isActive: e.target.value === 'active' })}
            >
              <option value="active">Bật gói cho đăng ký mới</option>
              <option value="inactive">Ngừng bán gói</option>
            </select>
          </label>
          {editingPackage && (
            <p className="admin-note">
              Thiết lập mới áp dụng cho đăng ký sau này. Số buổi, thời lượng và học phí của gói đã
              mua không bị thay đổi.
            </p>
          )}
          {formError && (
            <p className="admin-error" role="alert">
              {formError}
            </p>
          )}
          <div className="admin-dialog-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setPkgOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Đang lưu…' : editingPackage ? 'Lưu gói học' : 'Tạo gói học'}
            </Button>
          </div>
        </form>
      </Modal>
    </AdminPage>
  );
}
