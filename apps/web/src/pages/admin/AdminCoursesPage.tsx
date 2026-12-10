import { SectionBanner } from '@/components/ui/SectionBanner';
import { useEffect, useState, type FormEvent } from 'react';
import { BookOpen, GraduationCap, PackagePlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiJson, ensureAdminSession, type ApiCourseDto, type ApiCourseSyllabusUnitDto } from '@/lib/apiClient';
import { formatVND } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { CreateCourseDialog } from '@/components/ui/CreateCourseDialog';
import { ErrorNotice } from '@/components/ui/States';
import { Panel } from '@/components/ui/Panel';

interface AdminPkgDisplay {
  id: string;
  code?: string;
  name: string;
  subtitle: string;
  sessionsCount: number;
  validityDays: number;
  priceVnd: number;
  courseTitle?: string;
}

export default function AdminCoursesPage() {
  const { lang, pushToast } = useUIStore();
  const [courses, setCourses] = useState<ApiCourseDto[]>([]);
  const [packagesList, setPackagesList] = useState<AdminPkgDisplay[]>([]);
  const [loadError, setLoadError] = useState('');

  // Create package modal
  const [createPkgOpen, setCreatePkgOpen] = useState(false);
  const [createCourseOpen, setCreateCourseOpen] = useState(false);
  const [pkgCourseId, setPkgCourseId] = useState('');
  const [pkgCode, setPkgCode] = useState('');
  const [pkgName, setPkgName] = useState('');
  const [pkgSessions, setPkgSessions] = useState(20);
  const [pkgDuration, setPkgDuration] = useState(60);
  const [pkgValidity, setPkgValidity] = useState(90);
  const [pkgPrice, setPkgPrice] = useState(6000000);
  const [submittingPkg, setSubmittingPkg] = useState(false);

  // Syllabus Units editor modal
  const [syllabusCourse, setSyllabusCourse] = useState<ApiCourseDto | null>(null);
  const [syllabusDraft, setSyllabusDraft] = useState<ApiCourseSyllabusUnitDto[]>([]);
  const [savingSyllabus, setSavingSyllabus] = useState(false);

  const openSyllabusEditor = (course: ApiCourseDto) => {
    setSyllabusCourse(course);
    setSyllabusDraft(
      course.syllabusUnits && course.syllabusUnits.length > 0
        ? course.syllabusUnits.map((u) => ({ ...u }))
        : [{ unitNumber: 1, title: 'Buổi 1: Đánh giá nền & mục tiêu', skillFocus: 'speaking', summary: '' }],
    );
  };

  const handleSaveSyllabus = async () => {
    if (!syllabusCourse) return;
    const cleaned = syllabusDraft
      .filter((u) => u.title.trim().length > 0)
      .map((u, idx) => ({
        unitNumber: idx + 1,
        title: u.title.trim(),
        skillFocus: u.skillFocus || undefined,
        summary: u.summary?.trim() || undefined,
        materialUrl: u.materialUrl?.trim() || undefined,
        homeworkHint: u.homeworkHint?.trim() || undefined,
      }));
    setSavingSyllabus(true);
    const res = await apiJson(`/api/v1/courses/${syllabusCourse.id ?? syllabusCourse._id}`, {
      method: 'PATCH',
      body: JSON.stringify({ syllabusUnits: cleaned }),
    });
    setSavingSyllabus(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chưa lưu được giáo trình', description: res.message });
      return;
    }
    pushToast({
      tone: 'success',
      title: `Đã lưu ${cleaned.length} bài giáo trình theo buổi`,
      description: syllabusCourse.title,
    });
    setSyllabusCourse(null);
    await loadCoursesAndPackages();
  };

  const loadCoursesAndPackages = async () => {
    await ensureAdminSession();
    const coursesRes = await apiJson<ApiCourseDto[]>('/api/v1/courses?includeUnpublished=true');
    setLoadError(coursesRes.ok ? '' : coursesRes.message);
    if (coursesRes.ok) {
      setCourses(coursesRes.data);
      if (!pkgCourseId && coursesRes.data[0]) {
        setPkgCourseId(coursesRes.data[0].id ?? coursesRes.data[0]._id ?? '');
      }
      const mappedPkgs = coursesRes.data.flatMap((c) =>
        c.packages.map((p) => ({
          id: p.id ?? p._id ?? p.code,
          code: p.code,
          name: p.name,
          subtitle: p.subtitle ?? c.title,
          sessionsCount: p.sessionsCount,
          validityDays: p.validityDays,
          priceVnd: p.priceVnd,
          courseTitle: c.title,
        })),
      );
      {
        setPackagesList(mappedPkgs);
      }
    }
  };

  useEffect(() => {
    void loadCoursesAndPackages();
  }, []);

  const handleCreatePackage = async (e: FormEvent) => {
    e.preventDefault();
    if (!pkgCode.trim() || !pkgName.trim() || !pkgCourseId) return;

    setSubmittingPkg(true);
    const res = await apiJson<unknown>('/api/v1/courses/packages', {
      method: 'POST',
      body: JSON.stringify({
        courseId: pkgCourseId,
        code: pkgCode.trim().toUpperCase(),
        name: pkgName.trim(),
        sessionsCount: Number(pkgSessions),
        durationMinutes: pkgDuration,
        validityDays: Number(pkgValidity),
        priceVnd: Number(pkgPrice),
        features: [],
        isActive: true,
      }),
    });
    setSubmittingPkg(false);

    if (res.ok) {
      pushToast({
        tone: 'success',
        title: lang === 'vi' ? 'Đã tạo gói học thành công' : 'Package created successfully',
      });
      setCreatePkgOpen(false);
      setPkgCode('');
      setPkgName('');
      await loadCoursesAndPackages();
    } else {
      pushToast({
        tone: 'danger',
        title: lang === 'vi' ? 'Không thể tạo gói học' : 'Failed to create package',
        description: res.message,
      });
    }
  };

  return (
    <div className="space-y-6">
      {loadError && (
        <ErrorNotice message={loadError} onRetry={() => void loadCoursesAndPackages()} />
      )}
      {/* Header */}
      <SectionBanner kind="study">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-ink flex items-center gap-2.5">
              <BookOpen className="h-6 w-6 text-accent" />
              <span>
                {lang === 'vi' ? 'Quản lý khoá học & Gói học' : 'Courses & Packages Management'}
              </span>
            </h1>
            <p className="text-sm text-ink-secondary mt-1">
              {lang === 'vi'
                ? 'Quản lý danh mục khoá học 1-1, thiết lập các gói số buổi, thời hạn và biểu phí học tập.'
                : 'Manage 1-on-1 course catalog, package configurations, validity periods and pricing tiers.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="secondary" size="sm" onClick={() => setCreateCourseOpen(true)}>
              Tạo khóa học
            </Button>
            <Link to="/admin/teachers">
              <Button variant="secondary" size="sm" className="gap-1.5">
                <GraduationCap className="h-3.5 w-3.5" />
                <span>{lang === 'vi' ? 'Quản lý giáo viên' : 'Manage Teachers'}</span>
              </Button>
            </Link>

            <Button
              variant="primary"
              size="sm"
              disabled={!courses.length}
              onClick={() => setCreatePkgOpen(true)}
              className="gap-1.5"
            >
              <PackagePlus className="h-3.5 w-3.5" />
              <span>{lang === 'vi' ? 'Tạo gói học mới' : 'New Package'}</span>
            </Button>
          </div>
        </div>
      </SectionBanner>

      {/* KPI Cards */}
      <div className="professional-metrics metrics-3 grid grid-cols-2 sm:grid-cols-3 gap-3.5">
        <Panel className="p-4">
          <div className="text-xs font-semibold text-ink-secondary">
            {lang === 'vi' ? 'Khoá học đang hoạt động' : 'Active Courses'}
          </div>
          <div className="text-2xl font-extrabold text-ink mt-1.5">
            {courses.filter((course) => course.isPublished).length}
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Chương trình đào tạo 1-1' : '1-on-1 curriculums'}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            {lang === 'vi' ? 'Gói học đang mở bán' : 'Published Packages'}
          </div>
          <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1.5">
            {packagesList.length}
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Các mức 10, 20, 30, 45 buổi' : 'Session packages'}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="text-xs font-medium text-ink-secondary">
            {lang === 'vi' ? 'Thời hạn tối đa' : 'Max Package Validity'}
          </div>
          <div className="text-2xl font-semibold text-ink mt-1.5">
            {packagesList.length
              ? Math.max(...packagesList.map((pkg) => pkg.validityDays)) +
                (lang === 'vi' ? ' ngày' : ' days')
              : 'Chưa có gói học'}
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Bảo lưu tối đa 30 ngày' : 'Max 30d freeze'}
          </div>
        </Panel>
      </div>

      {/* Course Catalog */}
      <Panel className="space-y-4">
        <div className="flex items-center justify-between border-b border-hairline pb-3">
          <div>
            <h2 className="text-base font-bold text-ink">
              {lang === 'vi' ? 'Danh mục các chương trình đào tạo' : 'Course Catalog'}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              {lang === 'vi'
                ? 'Các khoá học nền tảng định hướng theo mục tiêu và lộ trình 7 kỹ năng CEFR.'
                : 'Target-oriented courses built around CEFR 7-skills rubric.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {!courses.length && (
            <div className="workspace-empty">
              <h3>Chưa có khóa học</h3>
              <p>Tạo khóa học trước, sau đó thêm gói số buổi và học phí.</p>
              <Button onClick={() => setCreateCourseOpen(true)}>Tạo khóa học đầu tiên</Button>
            </div>
          )}
          {courses.map((c) => (
            <div
              key={c.id}
              className="p-4 rounded-xl border border-hairline bg-subtle/50 hover:bg-subtle/80 transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="font-bold text-ink text-sm">{c.title}</span>
                  <Badge tone={c.isPublished ? 'confirmed' : 'neutral'}>
                    {c.isPublished ? 'Đang mở' : 'Bản nháp'}
                  </Badge>
                </div>
                <p className="text-xs text-ink-secondary line-clamp-2">
                  {c.description || c.summary}
                </p>
              </div>

              <div className="mt-3 pt-3 border-t border-hairline/60 flex items-center justify-between text-xs text-ink-muted">
                <span className="font-mono">
                  {c.packages?.length ?? 0} gói học · {c.syllabusUnits?.length ?? 0} bài giáo trình
                </span>
                <span className="font-semibold text-accent">{c.targetAudience}</span>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => openSyllabusEditor(c)}
                >
                  Giáo trình theo buổi
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setPkgCourseId(c.id ?? c._id ?? '');
                    setCreatePkgOpen(true);
                  }}
                >
                  Thêm gói học
                </Button>
                <Button
                  size="sm"
                  disabled={!c.isPublished && !c.packages.some((item) => item.isActive)}
                  title={!c.packages.length ? 'Thêm gói học trước khi mở đăng ký' : undefined}
                  onClick={async () => {
                    const response = await apiJson(`/api/v1/courses/${c.id ?? c._id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ isPublished: !c.isPublished }),
                    });
                    if (response.ok) {
                      await loadCoursesAndPackages();
                      pushToast({
                        tone: 'success',
                        title: c.isPublished ? 'Đã ngừng nhận đăng ký' : 'Đã mở đăng ký khóa học',
                      });
                    } else
                      pushToast({
                        tone: 'danger',
                        title: 'Chưa cập nhật được khóa học',
                        description: response.message,
                      });
                  }}
                >
                  {c.isPublished ? 'Ngừng nhận đăng ký' : 'Mở đăng ký'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Panel>

      {/* Packages Table */}
      <Panel className="space-y-3">
        <div className="flex items-center justify-between border-b border-hairline pb-3">
          <div>
            <h2 className="text-base font-bold text-ink">
              {lang === 'vi' ? 'Bảng giá & Gói học buổi' : 'Packages & Pricing'}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              {lang === 'vi'
                ? 'Số buổi của gói sẽ được cộng cho học viên sau khi học phí được xác nhận.'
                : 'Ledger credited upon payment verification.'}
            </p>
          </div>
        </div>

        <div className="divide-y divide-hairline">
          {packagesList.map((pkg) => (
            <div key={pkg.id} className="py-3 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-bold text-ink">{pkg.name}</p>
                  {pkg.code && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-subtle text-ink-muted border border-hairline">
                      {pkg.code}
                    </span>
                  )}
                </div>
                <p className="text-xs text-ink-secondary mt-0.5">{pkg.subtitle}</p>
              </div>

              <div className="flex items-center gap-3">
                <Badge tone="neutral" className="font-mono">
                  {pkg.sessionsCount} buổi · {pkg.validityDays} ngày
                </Badge>
                <span className="font-mono text-base font-extrabold text-accent tabular-nums">
                  {formatVND(pkg.priceVnd)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </Panel>

      <CreateCourseDialog
        open={createCourseOpen}
        onClose={() => setCreateCourseOpen(false)}
        onCreated={() => {
          setCreateCourseOpen(false);
          void loadCoursesAndPackages();
        }}
      />

      {/* Syllabus Units Editor Modal */}
      {syllabusCourse && (
        <Modal
          open={Boolean(syllabusCourse)}
          onClose={() => setSyllabusCourse(null)}
          title={`Giáo trình theo buổi — ${syllabusCourse.title}`}
          subtitle="Thiết lập nội dung, kỹ năng trọng tâm, tài liệu và bài tập gợi ý cho từng buổi 1-1."
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-1">
            {syllabusDraft.map((unit, idx) => (
              <div
                key={idx}
                className="p-3 rounded-lg border border-hairline bg-subtle/40 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-ink">Buổi #{idx + 1}</strong>
                  <button
                    type="button"
                    className="text-ink-muted hover:text-red-500 cursor-pointer"
                    onClick={() => setSyllabusDraft((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    Xóa buổi
                  </button>
                </div>
                <div className="grid sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={unit.title}
                    onChange={(e) =>
                      setSyllabusDraft((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item)),
                      )
                    }
                    placeholder="Tên bài học buổi này..."
                    className="sm:col-span-2 h-8 px-2.5 rounded border border-hairline bg-surface text-ink"
                  />
                  <select
                    value={unit.skillFocus ?? 'speaking'}
                    onChange={(e) =>
                      setSyllabusDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                skillFocus: e.target.value as ApiCourseSyllabusUnitDto['skillFocus'],
                              }
                            : item,
                        ),
                      )
                    }
                    className="h-8 px-2 rounded border border-hairline bg-surface text-ink"
                  >
                    <option value="speaking">Speaking</option>
                    <option value="listening">Listening</option>
                    <option value="reading">Reading</option>
                    <option value="writing">Writing</option>
                    <option value="grammar">Grammar</option>
                    <option value="vocabulary">Vocabulary</option>
                    <option value="pronunciation">Pronunciation</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={unit.summary ?? ''}
                  onChange={(e) =>
                    setSyllabusDraft((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, summary: e.target.value } : item)),
                    )
                  }
                  placeholder="Mục tiêu / nội dung chính của buổi học..."
                  className="w-full h-8 px-2.5 rounded border border-hairline bg-surface text-ink"
                />
                <div className="grid sm:grid-cols-2 gap-2">
                  <input
                    type="url"
                    value={unit.materialUrl ?? ''}
                    onChange={(e) =>
                      setSyllabusDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, materialUrl: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="Link slide/PDF giáo trình (https://...)"
                    className="h-8 px-2.5 rounded border border-hairline bg-surface text-ink"
                  />
                  <input
                    type="text"
                    value={unit.homeworkHint ?? ''}
                    onChange={(e) =>
                      setSyllabusDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, homeworkHint: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="Gợi ý bài tập về nhà"
                    className="h-8 px-2.5 rounded border border-hairline bg-surface text-ink"
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-hairline mt-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setSyllabusDraft((prev) => [
                  ...prev,
                  {
                    unitNumber: prev.length + 1,
                    title: `Buổi ${prev.length + 1}: `,
                    skillFocus: 'speaking',
                    summary: '',
                  },
                ])
              }
            >
              + Thêm buổi học
            </Button>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => setSyllabusCourse(null)}>
                Đóng
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={savingSyllabus}
                onClick={() => void handleSaveSyllabus()}
              >
                {savingSyllabus ? 'Đang lưu...' : 'Lưu giáo trình'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {/* Create Package Modal */}
      <Modal
        open={createPkgOpen}
        onClose={() => setCreatePkgOpen(false)}
        title={lang === 'vi' ? 'Tạo gói học 1-1 mới' : 'Create New Course Package'}
        subtitle={
          lang === 'vi'
            ? 'Thiết lập mã gói, số buổi học và giá bán mở bán trên cổng đăng ký.'
            : 'Configure package code, session count and pricing.'
        }
      >
        <form onSubmit={handleCreatePackage} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">
              {lang === 'vi' ? 'Chọn khoá học trực thuộc' : 'Parent Course'}
            </label>
            <select
              value={pkgCourseId}
              onChange={(e) => setPkgCourseId(e.target.value)}
              className="w-full h-10 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                {lang === 'vi' ? 'Mã gói (In hoa)' : 'Package Code'}
              </label>
              <input
                type="text"
                required
                value={pkgCode}
                onChange={(e) => setPkgCode(e.target.value.toUpperCase())}
                placeholder="VD: VIP-20"
                className="w-full h-10 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm font-mono text-ink focus:border-accent"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                {lang === 'vi' ? 'Tên gói học' : 'Package Name'}
              </label>
              <input
                type="text"
                required
                value={pkgName}
                onChange={(e) => setPkgName(e.target.value)}
                placeholder="VD: Gói Bứt Phá 20 Buổi"
                className="w-full h-10 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="block text-xs font-semibold text-ink">
              Thời lượng mỗi buổi
              <select
                value={pkgDuration}
                onChange={(e) => setPkgDuration(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm"
              >
                {[25, 45, 60, 90, 120].map((duration) => (
                  <option key={duration} value={duration}>
                    {duration} phút
                  </option>
                ))}
              </select>
            </label>
            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                {lang === 'vi' ? 'Số buổi học' : 'Sessions'}
              </label>
              <input
                type="number"
                min="1"
                max="200"
                required
                value={pkgSessions}
                onChange={(e) => setPkgSessions(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                {lang === 'vi' ? 'Thời hạn (ngày)' : 'Validity (Days)'}
              </label>
              <input
                type="number"
                min="7"
                max="730"
                required
                value={pkgValidity}
                onChange={(e) => setPkgValidity(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                {lang === 'vi' ? 'Giá bán (VND)' : 'Price (VND)'}
              </label>
              <input
                type="number"
                step="50000"
                min="0"
                required
                value={pkgPrice}
                onChange={(e) => setPkgPrice(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
              />
            </div>
          </div>

          <p className="text-xs text-ink-muted">
            {lang === 'vi'
              ? `Biểu phí: ${formatVND(pkgPrice)} (${formatVND(Math.round(pkgPrice / (pkgSessions || 1)))}/buổi)`
              : `Calculated rate: ${formatVND(pkgPrice)}`}
          </p>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setCreatePkgOpen(false)}>
              {lang === 'vi' ? 'Huỷ' : 'Cancel'}
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={submittingPkg}>
              {submittingPkg ? '...' : lang === 'vi' ? 'Tạo gói học' : 'Create Package'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
