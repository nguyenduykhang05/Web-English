import type { ApiCourseExamDto } from '@/lib/apiClient';
import { downloadCourseResult } from '@/lib/apiClient';
import { SKILL_LABELS } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import type { SkillKey } from '@/types/domain';
import { Button } from '@/components/ui/Button';

export function CourseResultDetails({ exam }: { exam: ApiCourseExamDto }) {
  const pushToast = useUIStore((state) => state.pushToast);
  if (exam.status !== 'graded') return null;
  const scores = Object.entries(exam.assessedSkillScores ?? {});
  return (
    <div className="space-y-3 text-sm text-ink-secondary">
      <p><strong className="text-ink">Bước tiếp theo: </strong>{exam.nextSteps || 'Trao đổi với giáo viên về kế hoạch học tiếp theo.'}</p>
      {scores.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <caption className="text-left pb-2">Điểm kỹ năng trên thang 100; mốc so sánh được lưu trước bài thi.</caption>
            <thead><tr className="border-b border-hairline"><th scope="col" className="py-2">Kỹ năng</th><th scope="col">Trước bài thi</th><th scope="col">Bài thi</th><th scope="col">Thay đổi</th></tr></thead>
            <tbody>{scores.map(([skill, score]) => {
              const before = exam.baselineMeasuredSkills?.includes(skill) ? exam.baselineSkillScores?.[skill as SkillKey] : undefined;
              const delta = typeof before === 'number' && typeof score === 'number' ? Number((score - before).toFixed(1)) : null;
              return <tr key={skill} className="border-b border-hairline"><th scope="row" className="py-2 font-medium">{SKILL_LABELS[skill as SkillKey].vi}</th><td>{before ?? '—'}</td><td>{score}</td><td>{delta === null ? '—' : `${delta > 0 ? '+' : ''}${delta}`}</td></tr>;
            })}</tbody>
          </table>
        </div>
      )}
      <ul className="space-y-1 text-xs break-words">
        {exam.deliveryReceipts.map((receipt, index) => (
          <li key={`${receipt.channel}-${index}`}>
            {receipt.channel.toUpperCase()} · {receipt.target} · {receipt.status === 'simulated' || receipt.provider === 'mock'
              ? 'Gửi thử (mô phỏng)' : !receipt.delivered ? 'Gửi thất bại' : receipt.channel === 'in_app'
                ? 'Đã lưu trong tài khoản' : 'Nhà cung cấp đã nhận yêu cầu gửi'}
          </li>
        ))}
      </ul>
      <Button size="sm" variant="secondary" onClick={async () => {
        if (!await downloadCourseResult(exam.id)) pushToast({ tone: 'danger', title: 'Không tải được phiếu kết quả. Vui lòng thử lại.' });
      }}>Tải phiếu kết quả (CSV)</Button>
    </div>
  );
}
