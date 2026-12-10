import { SectionBanner } from '@/components/ui/SectionBanner';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Clock,
  Copy,
  Edit2,
  FilePlus,
  FileText,
  Headphones,
  Layers,
  ListPlus,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { DiagnosticBankPanel } from '@/components/continuity/DiagnosticBankPanel';
import { apiJson, getAccessToken } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { TeacherPlacementGradingModal } from '@/components/placement/TeacherPlacementGradingModal';

export interface ApiPlacementQuestion {
  id: string;
  order: number;
  prompt: string;
  questionType: 'multiple_choice' | 'fill_in_blank' | 'short_answer' | 'audio_response';
  options?: string[];
  correctAnswer?: string;
  points?: number;
}

export interface ApiPlacementSection {
  id: string;
  partNumber: number;
  title: string;
  instructions: string;
  audioUrl?: string;
  readingPassage?: string;
  wordBank?: string[];
  questions: ApiPlacementQuestion[];
}

interface ApiPlacementTestDto {
  _id: string;
  title: string;
  description: string;
  targetGoal: string;
  paperLink: string;
  googleFormLink: string;
  instructions: string;
  durationMinutes: number;
  isActive: boolean;
  sections?: ApiPlacementSection[];
  createdAt: string;
}

interface ApiTeacherStub {
  userId: string;
  fullName: string;
  ratingAvg: number;
  reviewsCount?: number;
}

interface ApiPlacementSubmissionDto {
  _id: string;
  testId: string;
  testTitle: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentPhone?: string;
  targetGoal: string;
  paperLink: string;
  googleFormLink: string;
  submissionNote?: string;
  googleFormResponseEmail?: string;
  status: 'submitted' | 'assigned' | 'graded';
  submittedAt: string;
  assignedTeacherId?: string;
  assignedTeacherName?: string;
  assignedAt?: string;
  gradedTeacherName?: string;
  gradedAt?: string;
  overallScore?: number;
  cefrLevel?: string;
  teacherFeedback?: string;
  strengths?: string[];
  weaknesses?: string[];
  answers?: Record<string, string>;
  gradingQuestions?: { id: string; prompt: string; correctAnswer?: string; points?: number }[];
}

/**
 * Standard IELTS Band conversion from raw score (out of 40)
 */
export function calculateIeltsBand(
  rawScore: number,
  totalQuestions: number = 40,
): { band: number; cefr: string } {
  if (totalQuestions <= 0 || rawScore <= 0) return { band: 0, cefr: 'A1' };

  // Normalize raw score to a standard 40-question scale if test has fewer or more questions
  const normalized = Math.min(40, Math.round((rawScore / totalQuestions) * 40));

  let band = 1.0;
  if (normalized >= 39) band = 9.0;
  else if (normalized >= 37) band = 8.5;
  else if (normalized >= 35) band = 8.0;
  else if (normalized >= 33) band = 7.5;
  else if (normalized >= 30) band = 7.0;
  else if (normalized >= 27) band = 6.5;
  else if (normalized >= 23) band = 6.0;
  else if (normalized >= 19) band = 5.5;
  else if (normalized >= 15) band = 5.0;
  else if (normalized >= 13) band = 4.5;
  else if (normalized >= 10) band = 4.0;
  else if (normalized >= 8) band = 3.5;
  else if (normalized >= 6) band = 3.0;
  else if (normalized >= 4) band = 2.5;
  else if (normalized >= 1) band = 2.0;

  let cefr = 'A1';
  if (band >= 8.5) cefr = 'C2';
  else if (band >= 7.0) cefr = 'C1';
  else if (band >= 5.5) cefr = 'B2';
  else if (band >= 4.0) cefr = 'B1';
  else if (band >= 3.0) cefr = 'A2';

  return { band, cefr };
}

/**
 * IELTS-Optimized Raw Text Parser
 * Detects PART 1, PART 2, PASSAGE 1, question numbers, options, blanks, and answers.
 * Guarantees no empty sections are created.
 */
export function parseIeltsRawText(text: string): ApiPlacementSection[] {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const sections: ApiPlacementSection[] = [];

  const partRegex = /^(?:part|phần|passage|section)\s*(\d+)[:\-\s]*(.*)/i;
  const questionRegex = /^(?:câu|question|q|#)?\s*(\d+)[.:)-]\s*(.*)/i;
  const optionRegex = /^([A-Da-d])[.:)-]\s*(.*)/;
  const answerRegex = /^(?:đáp án|câu trả lời|key|answer)[.:\s]*([^\n]+)/i;

  let currentSec: ApiPlacementSection = {
    id: `sec-${Date.now()}-1`,
    partNumber: 1,
    title: 'PART 1: LISTENING / READING',
    instructions: 'Đọc kỹ đề bài và trả lời các câu hỏi bên dưới:',
    questions: [],
  };

  let currentQ: {
    num: number;
    promptLines: string[];
    options: string[];
    correctAnswer?: string;
  } | null = null;

  const pushCurrentQuestion = () => {
    if (!currentQ) return;
    const prompt = currentQ.promptLines.join(' ').trim() || `Question ${currentQ.num}`;
    const hasOptions = currentQ.options.length > 0;
    const isFill =
      !hasOptions && (prompt.includes('____') || prompt.includes('...') || prompt.includes('['));

    currentSec.questions.push({
      id: `q-${Date.now()}-${currentQ.num}-${Math.random().toString(36).slice(2, 6)}`,
      order: currentQ.num,
      prompt,
      questionType: hasOptions ? 'multiple_choice' : isFill ? 'fill_in_blank' : 'short_answer',
      options: hasOptions ? currentQ.options : undefined,
      correctAnswer: currentQ.correctAnswer,
      points: 1, // IELTS Standard: 1 point per question
    });
    currentQ = null;
  };

  for (const line of lines) {
    const partMatch = line.match(partRegex);
    if (partMatch) {
      pushCurrentQuestion();
      if (currentSec.questions.length > 0) {
        sections.push(currentSec);
      }
      const partNum = parseInt(partMatch[1], 10) || sections.length + 1;
      currentSec = {
        id: `sec-${Date.now()}-${partNum}`,
        partNumber: partNum,
        title: line.toUpperCase(),
        instructions: 'Trả lời các câu hỏi trong phần này:',
        questions: [],
      };
      continue;
    }

    const qMatch = line.match(questionRegex);
    if (qMatch) {
      pushCurrentQuestion();
      const num = parseInt(qMatch[1], 10);
      currentQ = {
        num: isNaN(num) ? currentSec.questions.length + 1 : num,
        promptLines: qMatch[2] ? [qMatch[2]] : [],
        options: [],
      };
      continue;
    }

    if (!currentQ) {
      if (line.toLowerCase().includes('complete') || line.toLowerCase().includes('write')) {
        currentSec.instructions = line;
      }
      continue;
    }

    const ansMatch = line.match(answerRegex);
    if (ansMatch) {
      currentQ.correctAnswer = ansMatch[1].trim();
      continue;
    }

    const optMatch = line.match(optionRegex);
    if (optMatch) {
      const optText = optMatch[2] ? optMatch[2].trim() : optMatch[1].toUpperCase();
      currentQ.options.push(optText);
      continue;
    }

    currentQ.promptLines.push(line);
  }

  pushCurrentQuestion();
  if (currentSec.questions.length > 0) {
    sections.push(currentSec);
  }

  return sections;
}

const SAMPLE_IELTS_FIGHTER = `PART 1: LISTENING - Questions 1-5 (New Apartment)
Complete the notes below. Write NO MORE THAN ONE WORD for each answer.

Câu 1: General: partly furnished, no 1 ______ are allowed
Đáp án: pets

Câu 2: Kitchen: has a brand new 2 ______
Đáp án: fridge

Câu 3: Rent: $150 per 3 ______
A. week
B. month
C. quarter
D. year
Đáp án: A

Câu 4: Deposit: equal to 4 ______ weeks rent
Đáp án: 2

Câu 5: Move in date: next 5 ______
Đáp án: Monday`;

const SAMPLE_IELTS_FULL = `PART 1: LISTENING - Questions 1-5
Câu 1: General: partly furnished, no 1 ______ are allowed
Đáp án: pets

Câu 2: Kitchen: has a brand new ______
Đáp án: fridge

Câu 3: Rent: $150 per ______
A. week
B. month
C. quarter
D. year
Đáp án: A

Câu 4: Deposit: equal to ______ weeks rent
Đáp án: 2

Câu 5: Move in date: next ______
Đáp án: Monday

PART 2: READING - Questions 6-10
Câu 6: What was the primary characteristic of meals in the past?
A. High reliance on fast-food chains
B. Fresh and locally sourced ingredients
C. Pre-packaged meals
D. Foreign imports
Đáp án: B

Câu 7: What has facilitated easy import and export of international cuisine?
A. Government regulations
B. Social media trends
C. Advances in transportation
D. Restaurant chains
Đáp án: C

Câu 8: Modern dietary shift is driven by increased ______ awareness.
Đáp án: health

Câu 9: Fast food products have altered people's ______ habits.
Đáp án: eating

Câu 10: Which product demand has increased due to health consciousness?
A. Processed meat
B. Organic and plant-based
C. Sugary beverages
D. Frozen snacks
Đáp án: B`;

export default function AdminPlacementPage() {
  const { lang, pushToast } = useUIStore();
  const [activeTab, setActiveTab] = useState<'tests' | 'submissions'>('submissions');
  const [tests, setTests] = useState<ApiPlacementTestDto[]>([]);
  const [submissions, setSubmissions] = useState<ApiPlacementSubmissionDto[]>([]);
  const [teachers, setTeachers] = useState<ApiTeacherStub[]>([]);
  const [loading, setLoading] = useState(false);

  // Modal create/edit test
  const [showCreateTestModal, setShowCreateTestModal] = useState(false);
  const [editingTestId, setEditingTestId] = useState<string | null>(null);
  const [modalTab, setModalTab] = useState<'builder' | 'paste'>('builder');

  // Direct test fields (header bar)
  const [newTitle, setNewTitle] = useState('');
  const [newTargetGoal, setNewTargetGoal] = useState('ielts');
  const [newDuration, setNewDuration] = useState(30);
  const [newSections, setNewSections] = useState<ApiPlacementSection[]>([]);
  const [savingTest, setSavingTest] = useState(false);

  // Raw text importer state
  const [rawText, setRawText] = useState('');

  // Expanded sections tracking
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});

  // Teacher assignment state
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [selectedTeacherBySubId, setSelectedTeacherBySubId] = useState<Record<string, string>>({});
  const [gradingTarget, setGradingTarget] = useState<ApiPlacementSubmissionDto | null>(null);

  const loadData = useCallback(async () => {
    if (!getAccessToken()) return;
    setLoading(true);
    try {
      const [testsRes, subsRes, teachersRes] = await Promise.all([
        apiJson<ApiPlacementTestDto[]>('/api/v1/learning-paths/placement-tests/admin'),
        apiJson<ApiPlacementSubmissionDto[]>('/api/v1/learning-paths/placement-submissions'),
        apiJson<{ items: ApiTeacherStub[] }>('/api/v1/teachers'),
      ]);

      if (testsRes.ok) {
        const list = Array.isArray(testsRes.data) ? testsRes.data : [];
        setTests(list);
      } else {
        setTests([]);
      }
      if (subsRes.ok) {
        const list = Array.isArray(subsRes.data) ? subsRes.data : [];
        setSubmissions(list);
      } else {
        setSubmissions([]);
      }
      if (teachersRes.ok) {
        const list = Array.isArray(teachersRes.data?.items)
          ? teachersRes.data.items
          : Array.isArray(teachersRes.data)
            ? (teachersRes.data as unknown as ApiTeacherStub[])
            : [];
        setTeachers(list);
      } else {
        setTeachers([]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Clean empty sections helper
  const cleanEmptySections = (sections: ApiPlacementSection[]) => {
    const withQuestions = sections.filter((s) => s.questions && s.questions.length > 0);
    return withQuestions.length > 0 ? withQuestions : sections.slice(0, 1);
  };

  const handleOpenCreateModal = () => {
    setEditingTestId(null);
    setNewTitle('');
    setNewTargetGoal('ielts');
    setNewDuration(30);
    setNewSections([
      {
        id: `sec-${Date.now()}-1`,
        partNumber: 1,
        title: 'PART 1: LISTENING & READING (IELTS Test)',
        instructions: 'Đọc kỹ đề bài và trả lời các câu hỏi bên dưới:',
        questions: [],
      },
    ]);
    setRawText('');
    setModalTab('builder');
    setShowCreateTestModal(true);
  };

  const handleOpenEditModal = (t: ApiPlacementTestDto) => {
    setEditingTestId(t._id);
    setNewTitle(t.title);
    setNewTargetGoal(t.targetGoal || 'ielts');
    setNewDuration(t.durationMinutes || 30);
    const cleaned = cleanEmptySections(t.sections || []);
    setNewSections(
      cleaned.length > 0
        ? cleaned
        : [
            {
              id: `sec-${Date.now()}-1`,
              partNumber: 1,
              title: 'PART 1: LISTENING & READING (IELTS Test)',
              instructions: 'Đọc kỹ đề bài và trả lời các câu hỏi bên dưới:',
              questions: [],
            },
          ],
    );
    setRawText('');
    setModalTab('builder');
    setShowCreateTestModal(true);
  };

  // Section & Question Helpers for Form Builder
  const handleAddSection = () => {
    const nextPart = newSections.length + 1;
    const newSec: ApiPlacementSection = {
      id: `sec-${Date.now()}-${nextPart}`,
      partNumber: nextPart,
      title: `PART ${nextPart}: IELTS QUESTIONS`,
      instructions: 'Đọc kỹ đề bài hoặc nghe đoạn băng để hoàn thành các câu hỏi bên dưới.',
      questions: [],
    };
    setNewSections((prev) => [...prev, newSec]);
    setExpandedSections((prev) => ({ ...prev, [newSec.id]: true }));
  };

  const handleUpdateSection = (
    sIdx: number,
    field: keyof ApiPlacementSection,
    val: ApiPlacementSection[keyof ApiPlacementSection],
  ) => {
    setNewSections((prev) => {
      const copy = [...prev];
      copy[sIdx] = { ...copy[sIdx], [field]: val };
      return copy;
    });
  };

  const handleDeleteSection = (sIdx: number) => {
    if (!confirm('Bạn có chắc chắn muốn xóa phần thi này và toàn bộ câu hỏi bên trong?')) return;
    setNewSections((prev) => {
      const filtered = prev.filter((_, idx) => idx !== sIdx);
      if (filtered.length === 0) {
        return [
          {
            id: `sec-${Date.now()}-1`,
            partNumber: 1,
            title: 'PART 1: LISTENING & READING',
            instructions: 'Trả lời các câu hỏi bên dưới:',
            questions: [],
          },
        ];
      }
      let currentOrder = 1;
      return filtered.map((s, idx) => ({
        ...s,
        partNumber: idx + 1,
        questions: s.questions.map((q) => ({ ...q, order: currentOrder++ })),
      }));
    });
  };

  const handlePruneEmptySections = () => {
    setNewSections((prev) => {
      const filtered = prev.filter((s) => s.questions.length > 0);
      if (filtered.length === 0) {
        return [
          {
            id: `sec-${Date.now()}-1`,
            partNumber: 1,
            title: 'PART 1: LISTENING & READING',
            instructions: 'Trả lời các câu hỏi bên dưới:',
            questions: [],
          },
        ];
      }
      let currentOrder = 1;
      return filtered.map((s, idx) => ({
        ...s,
        partNumber: idx + 1,
        questions: s.questions.map((q) => ({ ...q, order: currentOrder++ })),
      }));
    });
    pushToast({ tone: 'success', title: 'Đã dọn dẹp các phần thi trống' });
  };

  const handleAddQuestion = (
    sIdx: number,
    type: 'multiple_choice' | 'fill_in_blank' | 'short_answer' = 'multiple_choice',
  ) => {
    setNewSections((prev) => {
      let sectionsCopy = [...prev];
      if (sectionsCopy.length === 0) {
        sectionsCopy = [
          {
            id: `sec-${Date.now()}-1`,
            partNumber: 1,
            title: 'PART 1: LISTENING & READING',
            instructions: 'Trả lời các câu hỏi bên dưới:',
            questions: [],
          },
        ];
        sIdx = 0;
      }

      const totalExistingQ = sectionsCopy.reduce((acc, s) => acc + s.questions.length, 0);
      const newQ: ApiPlacementQuestion = {
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        order: totalExistingQ + 1,
        prompt: `Question ${totalExistingQ + 1}: `,
        questionType: type,
        options: type === 'multiple_choice' ? ['A', 'B', 'C', 'D'] : undefined,
        correctAnswer: type === 'multiple_choice' ? 'A' : '',
        points: 1, // 1 point per question (IELTS standard)
      };

      const targetSec = { ...sectionsCopy[sIdx] };
      targetSec.questions = [...targetSec.questions, newQ];
      sectionsCopy[sIdx] = targetSec;
      return sectionsCopy;
    });
  };

  const handleUpdateQuestion = (
    sIdx: number,
    qIdx: number,
    patch: Partial<ApiPlacementQuestion>,
  ) => {
    setNewSections((prev) => {
      const copy = [...prev];
      const targetSec = { ...copy[sIdx] };
      const qList = [...targetSec.questions];
      qList[qIdx] = { ...qList[qIdx], ...patch };
      targetSec.questions = qList;
      copy[sIdx] = targetSec;
      return copy;
    });
  };

  const handleDeleteQuestion = (sIdx: number, qIdx: number) => {
    setNewSections((prev) => {
      const copy = [...prev];
      const targetSec = { ...copy[sIdx] };
      targetSec.questions = targetSec.questions.filter((_, idx) => idx !== qIdx);
      copy[sIdx] = targetSec;

      let currentOrder = 1;
      return copy.map((sec) => ({
        ...sec,
        questions: sec.questions.map((q) => ({ ...q, order: currentOrder++ })),
      }));
    });
  };

  const handleDuplicateQuestion = (sIdx: number, qIdx: number) => {
    setNewSections((prev) => {
      const copy = [...prev];
      const targetSec = { ...copy[sIdx] };
      const original = targetSec.questions[qIdx];
      const duplicated: ApiPlacementQuestion = {
        ...original,
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        prompt: `${original.prompt} (Bản sao)`,
      };
      targetSec.questions.splice(qIdx + 1, 0, duplicated);
      copy[sIdx] = targetSec;

      let currentOrder = 1;
      return copy.map((sec) => ({
        ...sec,
        questions: sec.questions.map((q) => ({ ...q, order: currentOrder++ })),
      }));
    });
  };

  const handleMoveQuestion = (sIdx: number, qIdx: number, direction: 'up' | 'down') => {
    setNewSections((prev) => {
      const copy = [...prev];
      const targetSec = { ...copy[sIdx] };
      const targetIdx = direction === 'up' ? qIdx - 1 : qIdx + 1;
      if (targetIdx < 0 || targetIdx >= targetSec.questions.length) return prev;

      const temp = targetSec.questions[qIdx];
      targetSec.questions[qIdx] = targetSec.questions[targetIdx];
      targetSec.questions[targetIdx] = temp;
      copy[sIdx] = targetSec;

      let currentOrder = 1;
      return copy.map((sec) => ({
        ...sec,
        questions: sec.questions.map((q) => ({ ...q, order: currentOrder++ })),
      }));
    });
  };

  const handleAddOption = (sIdx: number, qIdx: number) => {
    setNewSections((prev) => {
      const copy = [...prev];
      const q = copy[sIdx].questions[qIdx];
      const currentOpts = q.options || [];
      const nextLetter = String.fromCharCode(65 + currentOpts.length);
      const newOpts = [...currentOpts, nextLetter];
      copy[sIdx].questions[qIdx] = { ...q, options: newOpts };
      return copy;
    });
  };

  const handleUpdateOption = (sIdx: number, qIdx: number, optIdx: number, val: string) => {
    setNewSections((prev) => {
      const copy = [...prev];
      const q = copy[sIdx].questions[qIdx];
      const currentOpts = [...(q.options || [])];
      currentOpts[optIdx] = val;
      copy[sIdx].questions[qIdx] = { ...q, options: currentOpts };
      return copy;
    });
  };

  const handleDeleteOption = (sIdx: number, qIdx: number, optIdx: number) => {
    setNewSections((prev) => {
      const copy = [...prev];
      const q = copy[sIdx].questions[qIdx];
      const currentOpts = (q.options || []).filter((_, idx) => idx !== optIdx);
      copy[sIdx].questions[qIdx] = { ...q, options: currentOpts };
      return copy;
    });
  };

  const handleParseRawText = () => {
    if (!rawText.trim()) {
      pushToast({
        tone: 'danger',
        title: 'Chưa có nội dung',
        description: 'Vui lòng dán văn bản đề thi từ Word/PDF vào ô bên dưới.',
      });
      return;
    }

    const parsedSections = parseIeltsRawText(rawText);
    const parsedQCount = parsedSections.reduce((sum, s) => sum + s.questions.length, 0);

    if (parsedQCount === 0) {
      pushToast({
        tone: 'danger',
        title: 'Không nhận diện được câu hỏi',
        description:
          'Vui lòng kiểm tra định dạng (ví dụ: Câu 1: ... và A. B. C. D hoặc Đáp án: ...)',
      });
      return;
    }

    setNewSections(parsedSections);
    setModalTab('builder');
    pushToast({
      tone: 'success',
      title: `Đã trích xuất ${parsedQCount} câu hỏi (${parsedSections.length} phần thi)`,
      description: 'Hệ thống đã tự động tính điểm theo chuẩn IELTS (1 câu = 1 điểm).',
    });
  };

  const handleSaveTest = async () => {
    if (!newTitle.trim()) {
      pushToast({
        tone: 'danger',
        title: 'Thiếu thông tin',
        description: 'Vui lòng nhập tiêu đề đề kiểm tra.',
      });
      return;
    }

    setSavingTest(true);
    try {
      // Ensure all questions have 1 point (IELTS rule) and clean empty sections
      const cleanedSections = cleanEmptySections(newSections).map((s) => ({
        ...s,
        questions: s.questions.map((q) => ({
          ...q,
          points: 1,
        })),
      }));

      const payload = {
        title: newTitle.trim(),
        description: `Đề thi kiểm tra năng lực tiếng Anh ${cleanedSections.reduce((sum, s) => sum + s.questions.length, 0)} câu hỏi theo thang điểm IELTS.`,
        targetGoal: newTargetGoal,
        paperLink: '',
        googleFormLink: '',
        instructions:
          'Đọc kỹ đề bài, chọn đáp án đúng hoặc điền từ vào ô trống. Mỗi câu đúng tính 1 điểm theo thang điểm IELTS.',
        durationMinutes: Number(newDuration) || 30,
        isActive: true,
        sections: cleanedSections,
      };

      const url = editingTestId
        ? `/api/v1/learning-paths/placement-tests/${editingTestId}`
        : '/api/v1/learning-paths/placement-tests';
      const method = editingTestId ? 'PUT' : 'POST';

      const res = await apiJson<{ data: ApiPlacementTestDto }>(url, {
        method,
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        pushToast({
          tone: 'success',
          title: editingTestId ? 'Đã cập nhật đề thi thành công!' : 'Đã tạo đề kiểm tra IELTS mới!',
          description: 'Học viên có thể vào phòng thi online làm bài trực tiếp theo cấu hình mới.',
        });
        setShowCreateTestModal(false);
        setEditingTestId(null);
        void loadData();
      } else {
        pushToast({ tone: 'danger', title: 'Lỗi lưu đề', description: res.message });
      }
    } finally {
      setSavingTest(false);
    }
  };

  const handleDeleteTest = async (id: string) => {
    if (!confirm('Bạn có chắc chắn muốn xóa đề kiểm tra này?')) return;
    const res = await apiJson(`/api/v1/learning-paths/placement-tests/${id}`, { method: 'DELETE' });
    if (res.ok) {
      pushToast({ tone: 'success', title: 'Đã xóa đề kiểm tra' });
      setTests((prev) => prev.filter((t) => t._id !== id));
    } else {
      pushToast({ tone: 'danger', title: 'Lỗi xóa đề', description: res.message });
    }
  };

  const handleAssignTeacher = async (submissionId: string) => {
    const teacherId = selectedTeacherBySubId[submissionId];
    if (!teacherId) {
      pushToast({
        tone: 'danger',
        title: 'Chưa chọn giáo viên',
        description: 'Vui lòng chọn 1 giáo viên để phân công chấm bài.',
      });
      return;
    }

    setAssigningId(submissionId);
    try {
      const res = await apiJson<ApiPlacementSubmissionDto>(
        `/api/v1/learning-paths/placement-submissions/${submissionId}/assign`,
        {
          method: 'POST',
          body: JSON.stringify({ teacherId }),
        },
      );

      if (res.ok) {
        const assignedName = res.data.assignedTeacherName ?? 'giáo viên';
        pushToast({
          tone: 'success',
          title: 'Đã phân công giáo viên thành công!',
          description: `Bài nộp đã được chuyển tới giáo viên ${assignedName} để chấm điểm.`,
        });
        void loadData();
      } else {
        pushToast({ tone: 'danger', title: 'Lỗi phân công', description: res.message });
      }
    } finally {
      setAssigningId(null);
    }
  };

  const safeSubmissions = Array.isArray(submissions) ? submissions : [];
  const safeTests = Array.isArray(tests) ? tests : [];
  const safeTeachers = Array.isArray(teachers) ? teachers : [];
  const pendingSubmissionsCount = safeSubmissions.filter((s) => s.status === 'submitted').length;
  const totalQuestionsCount = newSections.reduce(
    (sum, s) => sum + (s.questions ? s.questions.length : 0),
    0,
  );
  const maxIeltsBand = calculateIeltsBand(totalQuestionsCount, totalQuestionsCount);

  return (
    <div className="space-y-6">
      <DiagnosticBankPanel />
      {/* Top Banner & Header */}
      <SectionBanner kind="insight">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-ink flex items-center gap-2.5">
              <Award className="h-6 w-6 text-accent" />
              <span>
                {lang === 'vi'
                  ? 'Đề kiểm tra đầu vào & Phân công chấm bài'
                  : 'Placement Tests & Grading'}
              </span>
            </h1>
            <p className="text-sm text-ink-secondary mt-0.5">
              {lang === 'vi'
                ? 'Tự soạn đề thi tiếng Anh chấm điểm theo thang IELTS (Band 1.0 - 9.0), dán đề nhanh từ Word/PDF và phân công giảng viên chấm điểm.'
                : 'Author IELTS diagnostic tests (Band 1.0 - 9.0), paste raw Word/PDF tests, manage submissions and assign teachers.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              size="md"
              onClick={handleOpenCreateModal}
              className="font-bold shadow-sm"
            >
              <FilePlus className="h-4 w-4 mr-1.5" />
              <span>Thêm đề kiểm tra mới</span>
            </Button>
          </div>
        </div>
      </SectionBanner>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-hairline pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('submissions')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold ui-transition cursor-pointer ${
            activeTab === 'submissions'
              ? 'bg-accent text-white shadow-xs'
              : 'text-ink-secondary hover:bg-subtle hover:text-ink'
          }`}
        >
          <Users className="h-4 w-4" />
          <span>Bài nộp của Học viên ({safeSubmissions.length})</span>
          {pendingSubmissionsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-900 text-[11px] font-extrabold">
              {pendingSubmissionsCount} chờ phân công
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('tests')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold ui-transition cursor-pointer ${
            activeTab === 'tests'
              ? 'bg-accent text-white shadow-xs'
              : 'text-ink-secondary hover:bg-subtle hover:text-ink'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>Danh sách Đề thi ({safeTests.length})</span>
        </button>
      </div>

      {loading ? (
        <Panel className="py-12 text-center text-sm text-ink-muted flex flex-col items-center gap-3">
          <div className="h-6 w-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
          <span>Đang tải dữ liệu học vụ...</span>
        </Panel>
      ) : activeTab === 'submissions' ? (
        /* Submissions & Assign Table */
        <div className="space-y-4">
          {safeSubmissions.length === 0 ? (
            <Panel className="py-12 text-center text-ink-muted text-sm">
              Chưa có bài nộp kiểm tra đầu vào nào từ học viên.
            </Panel>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-hairline bg-surface">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-hairline bg-subtle/60 text-ink-secondary font-semibold">
                    <th className="py-3 px-4">Học viên</th>
                    <th className="py-3 px-4">Đề thi</th>
                    <th className="py-3 px-4">Thời gian nộp</th>
                    <th className="py-3 px-4">Điểm / Kết quả</th>
                    <th className="py-3 px-4">Trạng thái</th>
                    <th className="py-3 px-4">Giáo viên phụ trách chấm</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {safeSubmissions.map((sub) => {
                    const isGraded = sub.status === 'graded';
                    const isAssigned = sub.status === 'assigned';

                    return (
                      <tr key={sub._id} className="hover:bg-subtle/30 ui-transition">
                        <td className="py-3.5 px-4">
                          <p className="font-bold text-ink">{sub.studentName}</p>
                          <p className="text-[11px] text-ink-muted">{sub.studentEmail}</p>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-ink line-clamp-1">{sub.testTitle}</p>
                          <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded bg-subtle text-[10px] text-ink-secondary uppercase">
                            Mục tiêu: {sub.targetGoal}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-ink-muted">
                          {new Date(sub.submittedAt).toLocaleString('vi-VN')}
                        </td>
                        <td className="py-3.5 px-4">
                          {sub.overallScore !== undefined ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-extrabold text-xs">
                              IELTS Band {sub.overallScore} (
                              {sub.cefrLevel || (sub.overallScore <= 1.0 ? 'A1' : 'B1')})
                            </span>
                          ) : (
                            <span className="text-ink-muted font-mono">Chờ chấm điểm</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {isGraded ? (
                            <Badge tone="completed">
                              <CheckCircle2 className="h-3 w-3 mr-1 inline" />
                              Đã chấm: Band {sub.overallScore}
                            </Badge>
                          ) : isAssigned ? (
                            <Badge tone="confirmed">
                              <Clock className="h-3 w-3 mr-1 inline" />
                              Đang chấm: {sub.assignedTeacherName}
                            </Badge>
                          ) : (
                            <Badge tone="proposed">
                              <AlertCircle className="h-3 w-3 mr-1 inline" />
                              Chờ phân công
                            </Badge>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {isGraded ? (
                            <span className="text-ink font-semibold flex items-center gap-1.5">
                              <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                              {sub.gradedTeacherName || sub.assignedTeacherName}
                            </span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <select
                                value={
                                  selectedTeacherBySubId[sub._id] ?? sub.assignedTeacherId ?? ''
                                }
                                onChange={(e) =>
                                  setSelectedTeacherBySubId((prev) => ({
                                    ...prev,
                                    [sub._id]: e.target.value,
                                  }))
                                }
                                className="px-2.5 py-1.5 rounded-xl bg-subtle border border-hairline text-xs text-ink focus:outline-hidden focus:border-accent"
                              >
                                <option value="">-- Chọn giảng viên chấm --</option>
                                {safeTeachers.map((t) => (
                                  <option key={t.userId} value={t.userId}>
                                    {t.fullName} (
                                    {t.reviewsCount
                                      ? t.ratingAvg.toFixed(1) + '/5'
                                      : 'Chưa có đánh giá'}
                                    )
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {!isGraded && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={assigningId === sub._id}
                                onClick={() => void handleAssignTeacher(sub._id)}
                                className="font-bold shrink-0 text-xs"
                              >
                                <span>
                                  {assigningId === sub._id
                                    ? 'Đang lưu...'
                                    : isAssigned
                                      ? 'Đổi GV chấm'
                                      : 'Phân công chấm'}
                                </span>
                              </Button>
                            )}
                            <Button
                              variant={isGraded ? 'secondary' : 'primary'}
                              size="sm"
                              onClick={() => setGradingTarget(sub)}
                              className="font-bold shrink-0 text-xs bg-accent text-white hover:opacity-95 shadow-xs"
                            >
                              <Sparkles className="h-3 w-3 mr-1" />
                              <span>{isGraded ? 'Xem lại nhận xét' : 'Xem & Chấm'}</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Tests Management Table */
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {safeTests.map((test) => {
              const qCount = test.sections?.flatMap((s) => s.questions)?.length || 0;

              return (
                <Panel key={test._id} className="space-y-3 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="px-2 py-0.5 rounded-lg bg-accent/10 text-accent font-bold text-xs uppercase">
                        Mục tiêu: {test.targetGoal}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Badge tone={test.isActive ? 'completed' : 'neutral'}>
                          {test.isActive ? 'Đang mở' : 'Đã khóa'}
                        </Badge>
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(test)}
                          title="Chỉnh sửa câu hỏi đề thi"
                          className="p-1 rounded-lg hover:bg-amber-500/15 text-ink-muted hover:text-amber-600 ui-transition cursor-pointer"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <h4 className="font-bold text-sm text-ink leading-snug">{test.title}</h4>
                    <p className="text-xs text-ink-secondary line-clamp-2">{test.description}</p>

                    {/* IELTS Scale Badge */}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[var(--primary-subtle)] text-[var(--accent-text)] text-[11px] font-bold">
                        <Award className="h-3 w-3" />
                        {qCount} câu hỏi · Thang điểm IELTS Band (1.0 - 9.0)
                      </span>
                    </div>

                    <p className="text-xs text-ink-muted flex items-center gap-1 font-mono pt-1">
                      <Clock className="h-3.5 w-3.5" />
                      Thời lượng: {test.durationMinutes} phút
                    </p>
                  </div>

                  <div className="pt-2 border-t border-hairline space-y-2">
                    <div className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenEditModal(test)}
                        className="flex-1 font-bold text-xs"
                      >
                        <Edit2 className="h-3.5 w-3.5 mr-1" />
                        <span>Chỉnh sửa câu hỏi</span>
                      </Button>

                      <button
                        type="button"
                        onClick={() => void handleDeleteTest(test._id)}
                        aria-label="Xóa đề"
                        title="Xóa đề kiểm tra"
                        className="p-1.5 rounded-xl hover:bg-red-500/10 text-ink-muted hover:text-red-600 ui-transition cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <Link
                      to={`/placement/exam/${test._id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-accent text-white text-xs font-bold hover:opacity-95 ui-transition shadow-xs"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      <span>Mở phòng làm bài (Trang riêng biệt)</span>
                    </Link>
                  </div>
                </Panel>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal: IELTS Test Builder & Raw Text Importer */}
      {showCreateTestModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-[var(--modal-backdrop)] overflow-y-auto">
          <div className="relative w-full max-w-4xl lg:max-w-5xl rounded-[12px] bg-surface border border-hairline shadow-[0_24px_48px_rgba(0,0,0,0.45)] p-4 sm:p-6 space-y-4 my-auto max-h-[94vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-hairline pb-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-accent/10 flex items-center justify-center text-accent">
                  <Award className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-ink">
                    <span>
                      {editingTestId
                        ? 'Biên soạn & Chỉnh sửa đề thi IELTS'
                        : 'Tạo mới đề kiểm tra năng lực IELTS'}
                    </span>
                  </h3>
                  <p className="text-xs text-ink-secondary">
                    Thang điểm chuẩn IELTS (1 câu = 1 điểm) · Quy đổi Band 1.0 - 9.0
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowCreateTestModal(false)}
                className="p-1 rounded-full hover:bg-subtle text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Direct Header Bar: Title, Duration, Goal */}
            <div className="p-3.5 rounded-2xl bg-subtle/70 border border-hairline grid grid-cols-1 sm:grid-cols-12 gap-3 shrink-0">
              <div className="sm:col-span-6">
                <label className="block font-semibold text-ink mb-1 text-xs">
                  Tiêu đề đề thi *
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="ví dụ: IELTS Fighter - Progress Test 2: Listening & Reading"
                  className="w-full px-3 py-1.5 rounded-xl bg-surface border border-hairline text-ink text-xs focus:outline-hidden focus:border-accent font-semibold"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block font-semibold text-ink mb-1 text-xs">Mục tiêu</label>
                <select
                  value={newTargetGoal}
                  onChange={(e) => setNewTargetGoal(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-surface border border-hairline text-ink text-xs focus:outline-hidden focus:border-accent font-medium cursor-pointer"
                >
                  <option value="ielts">IELTS (Listening &amp; Reading)</option>
                  <option value="toeic">TOEIC</option>
                  <option value="communication">Giao tiếp phản xạ</option>
                  <option value="business">Tiếng Anh công sở</option>
                  <option value="all">Tất cả mục tiêu</option>
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="block font-semibold text-ink mb-1 text-xs">
                  Thời lượng (phút)
                </label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={newDuration}
                  onChange={(e) => setNewDuration(Number(e.target.value))}
                  className="w-full px-3 py-1.5 rounded-xl bg-surface border border-hairline text-ink text-xs focus:outline-hidden focus:border-accent font-medium"
                />
              </div>
            </div>

            {/* Modal Navigation Tabs (Only 2 Tabs) */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModalTab('builder')}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold ui-transition cursor-pointer ${
                    modalTab === 'builder'
                      ? 'bg-amber-500 text-slate-950 font-extrabold shadow-xs'
                      : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Soạn đề thi &amp; Câu hỏi ({totalQuestionsCount} câu)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModalTab('paste')}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold ui-transition cursor-pointer ${
                    modalTab === 'paste'
                      ? 'bg-[var(--primary)] text-white shadow-xs'
                      : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                  }`}
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  <span>Dán đề nhanh từ Word / PDF</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                {newSections.some((s) => s.questions.length === 0) && (
                  <button
                    type="button"
                    onClick={handlePruneEmptySections}
                    className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    Dọn các phần thi trống
                  </button>
                )}
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto pr-1 space-y-4 text-xs">
              {/* TAB 1: IELTS Form Builder */}
              {modalTab === 'builder' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-subtle/50 p-3 rounded-2xl border border-hairline">
                    <div className="space-y-0.5">
                      <h4 className="font-bold text-ink flex items-center gap-1.5">
                        <Award className="h-4 w-4 text-amber-500" />
                        <span>
                          Danh sách Phần thi IELTS ({newSections.length} phần ·{' '}
                          {totalQuestionsCount} câu hỏi)
                        </span>
                      </h4>
                      <p className="text-ink-secondary text-[11px]">
                        Mỗi câu đúng = 1 điểm theo chuẩn IELTS. Điểm cuối cùng sẽ tự động quy đổi
                        sang IELTS Band (1.0 - 9.0).
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAddSection}
                        className="px-3 py-1.5 rounded-xl bg-surface border border-hairline hover:bg-subtle text-ink font-bold text-xs ui-transition cursor-pointer flex items-center gap-1"
                      >
                        <ListPlus className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                        <span>+ Thêm Phần thi (Part)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleAddQuestion(newSections.length > 0 ? newSections.length - 1 : 0)
                        }
                        className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs ui-transition cursor-pointer flex items-center gap-1 shadow-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>+ Thêm câu hỏi</span>
                      </button>
                    </div>
                  </div>

                  {newSections.length === 0 ? (
                    <div className="text-center py-10 px-4 rounded-2xl border border-dashed border-hairline space-y-3 bg-subtle/30">
                      <Layers className="h-10 w-10 text-ink-muted mx-auto" />
                      <div className="space-y-1">
                        <p className="font-bold text-ink">Chưa có câu hỏi nào trong đề thi này</p>
                        <p className="text-ink-secondary text-xs max-w-md mx-auto">
                          Bạn có thể tự thêm câu hỏi thủ công hoặc bấm tab{' '}
                          <b>&quot;Dán đề nhanh từ Word / PDF&quot;</b> để nhập hàng loạt.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleAddQuestion(0)}
                          className="font-bold"
                        >
                          <Plus className="h-4 w-4 mr-1" />
                          <span>+ Thêm câu hỏi đầu tiên</span>
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setModalTab('paste')}
                          className="font-bold"
                        >
                          <ClipboardPaste className="h-4 w-4 mr-1 text-[var(--accent-text)]" />
                          <span>Dán văn bản từ Word / PDF</span>
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {newSections.map((sec, sIdx) => {
                        const isExpanded = expandedSections[sec.id] ?? true;

                        return (
                          <div
                            key={sec.id}
                            className="rounded-2xl border border-hairline bg-surface shadow-xs overflow-hidden space-y-3"
                          >
                            {/* Section Header */}
                            <div className="p-3.5 bg-subtle/60 border-b border-hairline flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSections((prev) => ({
                                      ...prev,
                                      [sec.id]: !isExpanded,
                                    }))
                                  }
                                  className="p-1 rounded-lg hover:bg-surface text-ink-muted hover:text-ink cursor-pointer"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="h-4 w-4" />
                                  ) : (
                                    <ChevronRight className="h-4 w-4" />
                                  )}
                                </button>
                                <span className="font-extrabold text-accent text-xs">
                                  PHẦN {sec.partNumber}:
                                </span>
                                <input
                                  type="text"
                                  value={sec.title}
                                  onChange={(e) =>
                                    handleUpdateSection(sIdx, 'title', e.target.value)
                                  }
                                  placeholder="Tiêu đề phần thi (ví dụ: PART 1: LISTENING - Questions 1-5)"
                                  className="flex-1 px-2.5 py-1 rounded-lg bg-surface border border-hairline text-ink font-bold text-xs focus:outline-hidden focus:border-accent"
                                />
                              </div>

                              <div className="flex items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[11px] font-bold font-mono">
                                  {sec.questions.length} câu hỏi
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleAddQuestion(sIdx)}
                                  title="Thêm câu hỏi vào phần này"
                                  className="px-2 py-1 rounded-lg bg-surface hover:bg-amber-500 hover:text-slate-950 border border-hairline text-ink text-xs font-bold ui-transition cursor-pointer flex items-center gap-1"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>Thêm câu</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSection(sIdx)}
                                  title="Xóa phần thi này"
                                  className="p-1 rounded-lg hover:bg-red-500/10 text-ink-muted hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>

                            {/* Section Context (Instructions, Audio, Reading passage) */}
                            {isExpanded && (
                              <div className="p-4 space-y-4">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-xl bg-subtle/30 border border-hairline">
                                  <div>
                                    <label className="block font-semibold text-ink mb-1">
                                      Hướng dẫn phần thi này
                                    </label>
                                    <input
                                      type="text"
                                      value={sec.instructions}
                                      onChange={(e) =>
                                        handleUpdateSection(sIdx, 'instructions', e.target.value)
                                      }
                                      placeholder="ví dụ: Complete the notes below. Write NO MORE THAN ONE WORD for each answer."
                                      className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-ink text-xs focus:outline-hidden focus:border-accent"
                                    />
                                  </div>

                                  <div>
                                    <label className="block font-semibold text-ink mb-1 flex items-center gap-1">
                                      <Headphones className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                                      <span>Link file âm thanh nghe (Audio MP3) - Tùy chọn</span>
                                    </label>
                                    <input
                                      type="url"
                                      value={sec.audioUrl || ''}
                                      onChange={(e) =>
                                        handleUpdateSection(sIdx, 'audioUrl', e.target.value)
                                      }
                                      placeholder="https://...link file mp3 nghe"
                                      className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-ink text-xs focus:outline-hidden focus:border-accent"
                                    />
                                  </div>

                                  <div className="md:col-span-2">
                                    <label className="block font-semibold text-ink mb-1 flex items-center gap-1">
                                      <BookOpen className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                                      <span>
                                        Đoạn văn đọc hiểu hoặc ngữ cảnh bài thi (Tùy chọn)
                                      </span>
                                    </label>
                                    <textarea
                                      rows={2}
                                      value={sec.readingPassage || ''}
                                      onChange={(e) =>
                                        handleUpdateSection(sIdx, 'readingPassage', e.target.value)
                                      }
                                      placeholder="Nhập đoạn văn bản bài đọc nếu có..."
                                      className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-ink text-xs focus:outline-hidden focus:border-accent"
                                    />
                                  </div>
                                </div>

                                {/* Questions List */}
                                <div className="space-y-3.5 pt-1">
                                  {sec.questions.map((q, qIdx) => (
                                    <div
                                      key={q.id}
                                      className="p-3.5 rounded-2xl border border-hairline bg-surface hover:border-accent/40 ui-transition space-y-3 shadow-xs"
                                    >
                                      {/* Question Top Row: Number, Type, Points & Actions */}
                                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
                                        <div className="flex items-center gap-2">
                                          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-accent text-white font-mono font-bold text-xs">
                                            {q.order}
                                          </span>
                                          <span className="font-bold text-ink">Câu {q.order}</span>

                                          {/* Type Selector */}
                                          <select
                                            value={q.questionType}
                                            onChange={(e) =>
                                              handleUpdateQuestion(sIdx, qIdx, {
                                                questionType: e.target
                                                  .value as ApiPlacementQuestion['questionType'],
                                                options:
                                                  e.target.value === 'multiple_choice'
                                                    ? q.options && q.options.length > 0
                                                      ? q.options
                                                      : ['A', 'B', 'C', 'D']
                                                    : undefined,
                                              })
                                            }
                                            className="px-2.5 py-1 rounded-lg bg-subtle border border-hairline text-ink font-semibold text-xs focus:outline-hidden focus:border-accent cursor-pointer"
                                          >
                                            <option value="multiple_choice">
                                              🔘 Trắc nghiệm (Multiple Choice)
                                            </option>
                                            <option value="fill_in_blank">
                                              ✏️ Điền vào chỗ trống (Fill in blank)
                                            </option>
                                            <option value="short_answer">
                                              📝 Tự luận / Trả lời ngắn (Short Answer)
                                            </option>
                                          </select>
                                        </div>

                                        <div className="flex items-center gap-2">
                                          <span className="px-2 py-0.5 rounded bg-subtle font-mono text-[11px] text-ink font-bold">
                                            1 điểm (IELTS)
                                          </span>

                                          <div className="flex items-center gap-1 border-l border-hairline pl-2">
                                            <button
                                              type="button"
                                              onClick={() => handleMoveQuestion(sIdx, qIdx, 'up')}
                                              disabled={qIdx === 0}
                                              title="Di chuyển lên"
                                              className="p-1 rounded-md hover:bg-subtle text-ink-muted hover:text-ink disabled:opacity-30 cursor-pointer"
                                            >
                                              <ArrowUp className="h-3.5 w-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleMoveQuestion(sIdx, qIdx, 'down')}
                                              disabled={qIdx === sec.questions.length - 1}
                                              title="Di chuyển xuống"
                                              className="p-1 rounded-md hover:bg-subtle text-ink-muted hover:text-ink disabled:opacity-30 cursor-pointer"
                                            >
                                              <ArrowDown className="h-3.5 w-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleDuplicateQuestion(sIdx, qIdx)}
                                              title="Nhân bản câu hỏi"
                                              className="p-1 rounded-md hover:bg-subtle text-ink-muted hover:text-accent cursor-pointer"
                                            >
                                              <Copy className="h-3.5 w-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteQuestion(sIdx, qIdx)}
                                              title="Xóa câu hỏi"
                                              className="p-1 rounded-md hover:bg-red-500/10 text-ink-muted hover:text-red-600 cursor-pointer"
                                            >
                                              <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                          </div>
                                        </div>
                                      </div>

                                      {/* Prompt Input */}
                                      <div>
                                        <label className="block font-semibold text-ink mb-1">
                                          Nội dung câu hỏi (Prompt)
                                        </label>
                                        <textarea
                                          rows={2}
                                          value={q.prompt}
                                          onChange={(e) =>
                                            handleUpdateQuestion(sIdx, qIdx, {
                                              prompt: e.target.value,
                                            })
                                          }
                                          placeholder="ví dụ: General: partly furnished, no 1 ______ are allowed hoặc What was the primary characteristic...?"
                                          className="w-full px-3 py-1.5 rounded-xl bg-subtle border border-hairline text-ink text-xs focus:outline-hidden focus:border-accent"
                                        />
                                      </div>

                                      {/* Case 1: Multiple Choice Options */}
                                      {q.questionType === 'multiple_choice' && (
                                        <div className="space-y-2 pt-1">
                                          <div className="flex items-center justify-between">
                                            <span className="font-semibold text-ink-secondary text-[11px]">
                                              Các phương án lựa chọn (Bấm nút tròn để chọn đáp án
                                              đúng):
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => handleAddOption(sIdx, qIdx)}
                                              className="text-[11px] font-bold text-accent hover:underline flex items-center gap-1 cursor-pointer"
                                            >
                                              <Plus className="h-3 w-3" />
                                              <span>Thêm phương án</span>
                                            </button>
                                          </div>

                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            {(q.options || ['A', 'B', 'C', 'D']).map(
                                              (opt, oIdx) => {
                                                const optLetter = String.fromCharCode(65 + oIdx);
                                                const isCorrect =
                                                  q.correctAnswer === opt ||
                                                  q.correctAnswer === optLetter ||
                                                  q.correctAnswer?.toUpperCase() === optLetter;

                                                return (
                                                  <div
                                                    key={oIdx}
                                                    className={`flex items-center gap-2 p-2 rounded-xl border ui-transition ${
                                                      isCorrect
                                                        ? 'border-emerald-500 bg-emerald-500/10'
                                                        : 'border-hairline bg-surface'
                                                    }`}
                                                  >
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        handleUpdateQuestion(sIdx, qIdx, {
                                                          correctAnswer: optLetter,
                                                        })
                                                      }
                                                      title={
                                                        isCorrect
                                                          ? 'Đáp án đúng'
                                                          : 'Click để đặt làm đáp án đúng'
                                                      }
                                                      className={`h-6 w-6 rounded-full flex items-center justify-center font-bold text-xs shrink-0 cursor-pointer ${
                                                        isCorrect
                                                          ? 'bg-emerald-500 text-white shadow-xs'
                                                          : 'bg-subtle text-ink-secondary hover:bg-accent/20'
                                                      }`}
                                                    >
                                                      {optLetter}
                                                    </button>

                                                    <input
                                                      type="text"
                                                      value={opt}
                                                      onChange={(e) =>
                                                        handleUpdateOption(
                                                          sIdx,
                                                          qIdx,
                                                          oIdx,
                                                          e.target.value,
                                                        )
                                                      }
                                                      placeholder={`Phương án ${optLetter}`}
                                                      className="flex-1 px-2 py-1 rounded-lg bg-surface border border-hairline text-ink text-xs focus:outline-hidden focus:border-accent"
                                                    />

                                                    {isCorrect && (
                                                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                                                        Đúng
                                                      </span>
                                                    )}

                                                    {(q.options?.length || 0) > 2 && (
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          handleDeleteOption(sIdx, qIdx, oIdx)
                                                        }
                                                        className="p-1 rounded-md text-ink-muted hover:text-red-500 cursor-pointer"
                                                      >
                                                        <Trash2 className="h-3 w-3" />
                                                      </button>
                                                    )}
                                                  </div>
                                                );
                                              },
                                            )}
                                          </div>
                                        </div>
                                      )}

                                      {/* Case 2: Fill in the blank key */}
                                      {q.questionType === 'fill_in_blank' && (
                                        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1.5">
                                          <label className="block font-bold text-ink">
                                            Từ / Cụm từ đáp án chuẩn (Answer Key):
                                          </label>
                                          <input
                                            type="text"
                                            value={q.correctAnswer || ''}
                                            onChange={(e) =>
                                              handleUpdateQuestion(sIdx, qIdx, {
                                                correctAnswer: e.target.value,
                                              })
                                            }
                                            placeholder="ví dụ: pets (hoặc: 2, Monday, fridge...)"
                                            className="w-full px-3 py-1.5 rounded-lg bg-surface border border-hairline text-ink font-mono font-bold text-xs focus:outline-hidden focus:border-accent"
                                          />
                                          <p className="text-[11px] text-ink-secondary">
                                            Học viên gõ đúng từ này (không phân biệt hoa/thường) sẽ
                                            được tính 1 điểm.
                                          </p>
                                        </div>
                                      )}

                                      {/* Case 3: Short answer / Essay rubric */}
                                      {q.questionType === 'short_answer' && (
                                        <div className="p-3 rounded-[8px] bg-[var(--primary-subtle)] border border-[var(--accent-border)] space-y-1.5">
                                          <label className="block font-bold text-ink">
                                            Gợi ý đáp án &amp; Tiêu chí chấm cho Giáo viên:
                                          </label>
                                          <input
                                            type="text"
                                            value={q.correctAnswer || ''}
                                            onChange={(e) =>
                                              handleUpdateQuestion(sIdx, qIdx, {
                                                correctAnswer: e.target.value,
                                              })
                                            }
                                            placeholder="ví dụ: Nêu được 2 lý do và ngữ pháp chính xác..."
                                            className="w-full px-3 py-1.5 rounded-lg bg-surface border border-hairline text-ink text-xs focus:outline-hidden focus:border-accent"
                                          />
                                        </div>
                                      )}
                                    </div>
                                  ))}

                                  {/* Add question inside this section */}
                                  <div className="pt-2 flex items-center justify-between">
                                    <button
                                      type="button"
                                      onClick={() => handleAddQuestion(sIdx, 'multiple_choice')}
                                      className="px-3 py-1.5 rounded-xl bg-surface border border-hairline hover:bg-subtle text-ink font-bold text-xs ui-transition cursor-pointer flex items-center gap-1.5"
                                    >
                                      <Plus className="h-3.5 w-3.5 text-accent" />
                                      <span>+ Thêm câu trắc nghiệm</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleAddQuestion(sIdx, 'fill_in_blank')}
                                      className="px-3 py-1.5 rounded-xl bg-surface border border-hairline hover:bg-subtle text-ink font-bold text-xs ui-transition cursor-pointer flex items-center gap-1.5"
                                    >
                                      <Plus className="h-3.5 w-3.5 text-amber-500" />
                                      <span>+ Thêm câu điền từ</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleAddQuestion(sIdx, 'short_answer')}
                                      className="px-3 py-1.5 rounded-xl bg-surface border border-hairline hover:bg-subtle text-ink font-bold text-xs ui-transition cursor-pointer flex items-center gap-1.5"
                                    >
                                      <Plus className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                                      <span>+ Thêm câu tự luận</span>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: Raw Text Importer */}
              {modalTab === 'paste' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-2xl bg-[var(--primary-subtle)] border border-[var(--accent-border)] space-y-2">
                    <h4 className="font-bold text-ink flex items-center gap-1.5 text-xs sm:text-sm">
                      <ClipboardPaste className="h-4 w-4 text-[var(--accent-text)]" />
                      <span>Dán nhanh đề thi từ Word hoặc PDF</span>
                    </h4>
                    <p className="text-ink-secondary text-[11px] leading-relaxed">
                      Copy nội dung đề thi từ Word hoặc PDF (như IELTS Fighter, Cambridge IELTS...)
                      và dán vào khung bên dưới. Hệ thống sẽ tự động nhận diện các phần (PART 1,
                      PART 2...), câu hỏi, đáp án A-B-C-D và câu điền từ.
                    </p>
                  </div>

                  {/* Preset quick buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold text-ink-secondary">Dán đề mẫu:</span>
                    <button
                      type="button"
                      onClick={() => setRawText(SAMPLE_IELTS_FIGHTER)}
                      className="px-2.5 py-1 rounded-lg bg-subtle hover:bg-amber-500/20 text-ink text-[11px] font-bold ui-transition cursor-pointer"
                    >
                      📋 Mẫu IELTS Fighter (Progress Test 2 - 5 câu)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRawText(SAMPLE_IELTS_FULL)}
                      className="px-2.5 py-1 rounded-lg bg-subtle hover:bg-[var(--primary-subtle)] text-ink text-[11px] font-bold ui-transition cursor-pointer"
                    >
                      📋 Mẫu Đề IELTS 10 câu (Part 1 &amp; Part 2)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRawText('')}
                      className="px-2.5 py-1 rounded-lg bg-subtle hover:bg-red-500/10 text-ink-muted hover:text-red-500 text-[11px] font-bold ui-transition cursor-pointer ml-auto"
                    >
                      Xóa khung
                    </button>
                  </div>

                  {/* Textarea for pasting */}
                  <div>
                    <textarea
                      rows={12}
                      value={rawText}
                      onChange={(e) => setRawText(e.target.value)}
                      placeholder={`Dán văn bản đề thi tại đây...\n\nVí dụ:\nPART 1: LISTENING\nCâu 1: General: partly furnished, no 1 ______ are allowed\nĐáp án: pets\n\nCâu 2: Rent: $150 per ______\nA. week\nB. month\nC. year\nĐáp án: A`}
                      className="w-full p-3.5 rounded-2xl bg-subtle border border-hairline font-mono text-xs text-ink focus:outline-hidden focus:border-accent leading-relaxed"
                    />
                  </div>

                  {/* Process Button */}
                  <div className="flex items-center justify-between pt-1">
                    <p className="text-[11px] text-ink-muted">
                      Sau khi bấm chuyển đổi, bạn có thể chỉnh sửa lại từng câu ở tab{' '}
                      <b>&quot;Soạn đề thi &amp; Câu hỏi&quot;</b> trước khi lưu.
                    </p>

                    <Button
                      variant="primary"
                      size="md"
                      onClick={handleParseRawText}
                      className="bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white font-semibold"
                    >
                      <Sparkles className="h-4 w-4 mr-1.5" />
                      <span>⚡ Phân tích &amp; Chuyển đổi thành câu hỏi</span>
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Bottom Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-3 shrink-0">
              <div className="text-xs text-ink-secondary flex items-center gap-2">
                <span className="font-bold text-ink">Tổng kết:</span>
                <span className="px-2 py-0.5 rounded-md bg-subtle font-mono text-ink">
                  {newSections.length} phần thi
                </span>
                <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 font-mono font-bold">
                  {totalQuestionsCount} câu hỏi
                </span>
                <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-mono font-bold">
                  Thang điểm: IELTS Band (Đạt tối đa: Band {maxIeltsBand.band})
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => setShowCreateTestModal(false)}>
                  <span>Hủy</span>
                </Button>

                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void handleSaveTest()}
                  disabled={savingTest}
                  className="font-bold shadow-sm"
                >
                  <span>
                    {savingTest
                      ? 'Đang lưu...'
                      : editingTestId
                        ? 'Lưu thay đổi'
                        : 'Tạo đề kiểm tra'}
                  </span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Teacher/Admin Placement Grading & Evaluation Modal */}
      {gradingTarget && (
        <TeacherPlacementGradingModal
          submission={gradingTarget}
          onClose={() => setGradingTarget(null)}
          onGraded={() => {
            void loadData();
            setGradingTarget(null);
          }}
        />
      )}
    </div>
  );
}
