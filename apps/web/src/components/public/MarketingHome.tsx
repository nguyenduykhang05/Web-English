import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ClipboardCheck,
  Compass,
  GraduationCap,
  Headphones,
  Layers3,
  MessageCircle,
  Mic,
  Route,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  Users,
  Video,
  Volume2,
} from 'lucide-react';
import {
  apiJson,
  getStoredAuthUser,
  type ApiCourseDto,
  type ApiTeacherDto,
  type ApiVocabCardDto,
  type ApiVocabDeckDto,
} from '@/lib/apiClient';
import { getInitials, formatVND } from '@/lib/utils';
import { learningEntry } from '@/lib/learningDestinations';
import { playPronunciation } from '@/lib/practiceHelpers';
import { useUIStore } from '@/stores/useUIStore';
import { LearningVisual } from '@/components/ui/LearningVisual';
import { LearningActivities } from '@/components/ui/LearningActivities';

const GOALS: Record<string, [string, string]> = {
  business: ['Tiếng Anh công sở', 'Workplace English'],
  communication: ['Giao tiếp hằng ngày', 'Everyday English'],
  ielts: ['Luyện thi IELTS', 'IELTS preparation'],
  toeic: ['Luyện thi TOEIC', 'TOEIC preparation'],
  kids: ['Tiếng Anh cho trẻ', 'English for children'],
  interview: ['Tiếng Anh phỏng vấn', 'Interview English'],
  other: ['Tiếng Anh theo mục tiêu', 'Goal-based English'],
};

function WordPreview() {
  const vi = useUIStore((state) => state.lang === 'vi');
  const [words, setWords] = useState<ApiVocabCardDto[]>([]);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const decks = await apiJson<ApiVocabDeckDto[]>('/api/v1/practice/decks');
        const deck = decks.ok && decks.data.find((item) => item.isSystem && item.cardsCount > 0);
        if (deck) {
          const result = await apiJson<{ cards: ApiVocabCardDto[] }>(
            '/api/v1/practice/decks/' + deck.id,
          );
          if (!cancelled && result.ok) setWords(result.data.cards.slice(0, 3));
        }
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const word = words[index];
  return (
    <div className="marketing-word-preview">
      <div className="word-preview-label">
        <BookOpen aria-hidden="true" />
        <span>{vi ? 'THỬ MỘT THẺ TỪ VỰNG' : 'TRY A VOCABULARY CARD'}</span>
      </div>
      {!loaded ? (
        <div className="marketing-loading" role="status">
          {vi ? 'Đang mở bộ từ vựng…' : 'Opening the vocabulary deck…'}
        </div>
      ) : word ? (
        <>
          <button
            className="word-preview-flip"
            type="button"
            aria-pressed={flipped}
            aria-label={vi ? 'Lật thẻ từ vựng giới thiệu' : 'Flip the vocabulary preview'}
            onClick={() => setFlipped((value) => !value)}
          >
            <span className="word-preview-hint">
              {flipped
                ? vi
                  ? 'NGHĨA & CÁCH DÙNG'
                  : 'MEANING & USAGE'
                : vi
                  ? 'CHẠM ĐỂ LẬT THẺ'
                  : 'TAP TO FLIP'}
            </span>
            <strong>{flipped ? word.meaningVi : word.term}</strong>
            <span>{flipped ? word.exampleEn : word.ipa}</span>
          </button>
          <div className="word-preview-controls">
            <button type="button" onClick={() => playPronunciation(word.term, word.audioUrl)}>
              <Volume2 aria-hidden="true" />
              {vi ? 'Nghe phát âm' : 'Pronunciation'}
            </button>
            <span>
              {index + 1} / {words.length}
            </span>
            <button
              type="button"
              onClick={() => {
                setIndex((value) => (value + 1) % words.length);
                setFlipped(false);
              }}
            >
              {vi ? 'Từ tiếp theo' : 'Next word'}
            </button>
          </div>
        </>
      ) : (
        <p>
          {vi
            ? 'Đăng nhập để mở bộ từ vựng và lưu lịch ôn của bạn.'
            : 'Sign in to open a vocabulary deck and keep your review schedule.'}
        </p>
      )}
      <small>
        {vi
          ? 'Từ thư viện học tập. Đăng nhập để lưu lượt ôn của bạn.'
          : 'From the learning library. Sign in to save your reviews.'}
      </small>
    </div>
  );
}

export default function MarketingHome({ family = false }: { family?: boolean }) {
  const vi = useUIStore((state) => state.lang === 'vi');
  const say = (vietnamese: string, english: string) => (vi ? vietnamese : english);
  const user = getStoredAuthUser();
  const [courses, setCourses] = useState<ApiCourseDto[]>([]);
  const [teachers, setTeachers] = useState<ApiTeacherDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState({ courses: false, teachers: false });
  const [step, setStep] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const tabId = useId();
  const requestVersion = useRef(0);
  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    const [catalog, team] = await Promise.all([
      apiJson<ApiCourseDto[]>('/api/v1/courses'),
      apiJson<{ items: ApiTeacherDto[] }>('/api/v1/teachers'),
    ]);
    if (version !== requestVersion.current) return;
    if (catalog.ok) setCourses(catalog.data);
    if (team.ok) setTeachers(team.data.items);
    setFailed({ courses: !catalog.ok, teachers: !team.ok });
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
    return () => {
      requestVersion.current++;
    };
  }, [load]);
  const steps = [
    {
      icon: ClipboardCheck,
      title: say('Hiểu năng lực hiện tại', 'Understand your starting point'),
      short: say(
        'Bắt đầu từ mục tiêu và kết quả đánh giá.',
        'Start with your goals and an assessment.',
      ),
      titleDetail: say('Một điểm bắt đầu rõ ràng.', 'A clear place to start.'),
      body: say(
        'Bạn muốn tự tin giao tiếp, sử dụng tiếng Anh trong công việc hay chuẩn bị cho một kỳ thi? Hồ sơ và bài đánh giá giúp giáo viên hiểu bạn cần gì trước khi lên kế hoạch.',
        'Everyday conversations, English at work, or an upcoming exam? Your profile and assessment help your teacher understand what matters to you before planning your lessons.',
      ),
      list: vi
        ? [
            'Chọn mục đích và trình độ mong muốn',
            'Ghi nhận những kỹ năng đã được đánh giá',
            'Trao đổi điểm mạnh và nội dung cần cải thiện',
          ]
        : [
            'Choose your purpose and target level',
            'Record the skills that have been assessed',
            'Discuss strengths and areas to develop',
          ],
      image: 'study-studio',
      label: say('HIỂU BẠN TRƯỚC KHI DẠY', 'UNDERSTAND FIRST. TEACH SECOND.'),
    },
    {
      icon: Route,
      title: say('Cùng giáo viên lập kế hoạch', 'Make a plan with your teacher'),
      short: say('Lộ trình riêng, lịch học phù hợp.', 'Your own path, at a time that fits.'),
      titleDetail: say('Có người đồng hành, có hướng đi.', 'A teacher beside you. A path ahead.'),
      body: say(
        'Chọn giáo viên phù hợp, thống nhất lộ trình và gửi khung giờ học. Bạn có thể đặt từng buổi hoặc đăng ký giáo viên đồng hành trong suốt lộ trình.',
        'Choose a teacher, agree on a learning path, and propose lesson times. Book individual lessons or work with the same teacher throughout your path.',
      ),
      list: vi
        ? [
            'Đối chiếu lịch rảnh của cả hai bên',
            'Giáo viên xác nhận lịch học đồng hành',
            'Theo dõi số buổi đã học và số buổi còn lại',
          ]
        : [
            'Find availability that works for both of you',
            'Your teacher confirms ongoing lesson times',
            'Keep track of completed and remaining lessons',
          ],
      image: 'schedule-studio',
      label: say('MỘT KẾ HOẠCH PHÙ HỢP VỚI BẠN', 'A PLAN THAT FITS YOUR LIFE'),
    },
    {
      icon: Video,
      title: say('Học, luyện tập và tiến bộ', 'Learn, practice, and progress'),
      short: say(
        'Phản hồi sau từng buổi, điều chỉnh có căn cứ.',
        'Feedback after lessons. Evidence for every adjustment.',
      ),
      titleDetail: say(
        'Mỗi buổi học đều có bước tiếp theo.',
        'Every lesson leads to the next step.',
      ),
      body: say(
        'Vào phòng học trực tuyến, thực hành với giáo viên và nhận bài tập theo nội dung vừa học. Kết quả kiểm tra và nhận xét giúp rà soát phần lộ trình tiếp theo.',
        'Meet your teacher in the online classroom and practice what you have learned. Assignments, assessment results, and teacher feedback inform the next part of your path.',
      ),
      list: vi
        ? [
            'Phòng học, ghi chú và trao đổi trong cùng một nơi',
            'Bài tập tự luận và trắc nghiệm tự chấm',
            'Giữ lại tiến độ đã học khi cập nhật lộ trình',
          ]
        : [
            'Lessons, notes, and conversations in one place',
            'Written assignments and automatically marked quizzes',
            'Keep completed work when your path is updated',
          ],
      image: 'english-tutoring',
      label: say('TIẾN BỘ TỪ VIỆC HỌC THỰC TẾ', 'PROGRESS ROOTED IN REAL LEARNING'),
    },
  ];
  const current = steps[step];
  const Icon = current.icon;
  const register = user ? learningEntry(undefined, user) : '/auth/register';
  const goalLabel = (goal: string) => GOALS[goal]?.[vi ? 0 : 1] ?? goal;
  const faq = vi
    ? [
        [
          'Mình nên bắt đầu từ đâu?',
          'Tạo tài khoản học viên, chọn mục tiêu và hoàn thành bài đánh giá phù hợp. Giáo viên sẽ xem kết quả, trao đổi với bạn và rà soát lộ trình trước khi bắt đầu học.',
        ],
        [
          'Có thể học cùng một giáo viên suốt lộ trình không?',
          'Có. Bạn chọn gói học và gửi yêu cầu đồng hành kèm buổi học đầu tiên. Khi giáo viên chấp nhận, lịch được thiết lập cho cả hai bên và giáo viên có thể theo dõi lộ trình của bạn.',
        ],
        [
          'Một buổi học kéo dài bao lâu? Có đổi lịch được không?',
          'Buổi học kéo dài từ 60 đến 120 phút, theo gói học và khung giờ rảnh. Bạn có thể gửi yêu cầu đổi lịch; lịch học đồng hành chỉ được thay đổi sau khi giáo viên xác nhận. Điều kiện hủy và đổi lịch được hiển thị khi thao tác.',
        ],
        [
          'Mình sẽ học trực tuyến ở đâu?',
          'Bạn vào phòng học ngay trên WebEnglish. Bạn có thể vào phòng khi chưa bật camera hoặc micro. Giáo viên cũng có thể sử dụng liên kết Meet hoặc Zoom khi cần.',
        ],
        [
          'Lộ trình có thay đổi khi mình tiến bộ không?',
          'Kết quả bài kiểm tra và đánh giá sau buổi học là căn cứ để rà soát lộ trình. Giáo viên duyệt các điều chỉnh cho phần còn lại; những chặng và buổi đã hoàn thành được giữ lại.',
        ],
      ]
    : [
        [
          'Where should I start?',
          'Create a learner account, choose your goal, and complete an appropriate assessment. A teacher reviews your results and discusses your learning path before lessons begin.',
        ],
        [
          'Can I stay with the same teacher?',
          'Yes. Choose a package and request an ongoing teacher together with your first lesson time. Once accepted, both schedules are updated and your teacher can follow your learning path.',
        ],
        [
          'How long is a lesson? Can I reschedule?',
          'Lessons last 60–120 minutes, according to the package and mutual availability. You can request a change; ongoing lessons change only after teacher confirmation. Cancellation and rescheduling conditions are shown when you make a request.',
        ],
        [
          'Where do online lessons take place?',
          'Join the classroom directly on WebEnglish. You can enter without turning on your camera or microphone. Your teacher can also use a Meet or Zoom link when needed.',
        ],
        [
          'Does my path change as I progress?',
          'Assessment results and lesson feedback inform reviews of your path. Your teacher approves changes to the remaining plan, while completed stages and lessons are preserved.',
        ],
      ];
  return (
    <div className="marketing-home">
      <section className="marketing-hero marketing-wrap" aria-labelledby="welcome-title">
        <div className="marketing-hero-copy marketing-enter">
          <span className="marketing-eyebrow">
            <Sparkles aria-hidden="true" />
            {say('TIẾNG ANH 1 KÈM 1, DÀNH RIÊNG CHO BẠN', 'ONE-TO-ONE ENGLISH. BUILT AROUND YOU.')}
          </span>
          <h1 id="welcome-title">
            {family
              ? say('Cùng con học tốt.', 'Help them learn.')
              : say('Tiếng Anh của bạn.', 'Your English.')}
            <br />
            <em>
              {family
                ? say('Theo cách phù hợp với con.', 'In a way that fits them.')
                : say('Lộ trình của riêng bạn.', 'Your own way forward.')}
            </em>
          </h1>
          <p>
            {family
              ? say(
                  'Một giáo viên đồng hành, một kế hoạch phù hợp với năng lực và những nhận xét cụ thể để gia đình hiểu rõ việc học của con.',
                  'A teacher by their side, a plan matched to their ability, and meaningful feedback to help your family understand their learning.',
                )
              : say(
                  'Học trực tuyến cùng giáo viên, luyện tập theo mục tiêu và nhìn thấy tiến bộ từ từng buổi học. Tất cả được kết nối trong một không gian học tập.',
                  'Learn online with a teacher, practice toward your goals, and follow your progress after every lesson. All connected in one learning space.',
                )}
          </p>
          <div className="marketing-actions">
            <Link className="marketing-button is-primary" to={register}>
              {user
                ? say('Tiếp tục hành trình của bạn', 'Continue your learning')
                : say('Bắt đầu hành trình của bạn', 'Start your learning journey')}
            </Link>
            <a className="marketing-button is-secondary" href="#how-it-works">
              <Compass aria-hidden="true" />
              {say('Khám phá cách học', 'See how it works')}
            </a>
          </div>
          <div className="marketing-hero-notes">
            <span>
              <CheckCheck aria-hidden="true" />
              {say('Học cùng giáo viên', 'Learn with a teacher')}
            </span>
            <span>
              <CheckCheck aria-hidden="true" />
              {say('Tiến độ có căn cứ', 'Evidence-led progress')}
            </span>
          </div>
        </div>
        <div className="marketing-hero-scene marketing-enter">
          <div className="marketing-scene-top">
            <span className="scene-brand">
              <Video aria-hidden="true" />
              WebEnglish Classroom
            </span>
            <span>{say('Một giáo viên · Một học viên', 'One teacher · One learner')}</span>
          </div>
          <LearningVisual showCaption={false} />
          <div className="marketing-scene-caption">
            <span className="scene-caption-icon">
              <MessageCircle aria-hidden="true" />
            </span>
            <div>
              <strong>
                {say(
                  'Thêm tự tin trong từng cuộc trò chuyện.',
                  'More confidence in every conversation.',
                )}
              </strong>
              <span>
                {say(
                  'Không gian học 1 kèm 1, kết nối việc học và luyện tập.',
                  'One-to-one learning, connected to your everyday practice.',
                )}
              </span>
            </div>
          </div>
          <div className="marketing-scene-stamp">
            <Route aria-hidden="true" />
            <span>
              {say('Mục tiêu riêng.', 'Your own goal.')}
              <strong>{say('Có người đồng hành.', 'A teacher beside you.')}</strong>
            </span>
          </div>
        </div>
      </section>

      <section
        className="marketing-pillars marketing-wrap"
        aria-label={say('Cách WebEnglish hỗ trợ bạn', 'How WebEnglish supports you')}
      >
        {[
          {
            icon: Users,
            title: say('Sự tập trung dành cho bạn', 'Attention that is yours'),
            text: say(
              'Một giáo viên, một học viên trong mỗi buổi học.',
              'One teacher and one learner in each lesson.',
            ),
          },
          {
            icon: Target,
            title: say('Học theo điều bạn cần', 'Learn what matters to you'),
            text: say(
              'Mục tiêu và năng lực làm căn cứ cho lộ trình.',
              'Your goals and ability shape your learning path.',
            ),
          },
          {
            icon: ClipboardCheck,
            title: say('Hiểu mình đã tiến bộ ở đâu', 'Know how you are progressing'),
            text: say(
              'Theo dõi bài tập, nhận xét và kết quả đánh giá.',
              'Follow assignments, feedback, and assessments.',
            ),
          },
        ].map(({ icon: PillarIcon, title, text }) => (
          <div key={title}>
            <span>
              <PillarIcon aria-hidden="true" />
            </span>
            <div>
              <h2>{title}</h2>
              <p>{text}</p>
            </div>
          </div>
        ))}
      </section>

      <section id="how-it-works" className="marketing-section marketing-wrap">
        <div className="marketing-section-heading">
          <div>
            <span className="marketing-eyebrow">
              {say('MỘT HÀNH TRÌNH CÓ ĐỊNH HƯỚNG', 'A LEARNING JOURNEY WITH DIRECTION')}
            </span>
            <h2>
              {say('Biết mình cần gì.', 'Know what you need.')}
              <br />
              {say('Học đúng điều đó.', 'Learn what takes you forward.')}
            </h2>
          </div>
          <p>
            {say(
              'Từ buổi đánh giá đầu tiên đến những lần tự tin sử dụng tiếng Anh, bạn luôn biết bước tiếp theo của mình.',
              'From your first assessment to using English with confidence, always know your next step.',
            )}
          </p>
        </div>
        <div className="marketing-journey">
          <div
            className="journey-tabs"
            role="tablist"
            aria-label={say('Hành trình học tập', 'The learning journey')}
            aria-orientation="vertical"
          >
            {steps.map(({ icon: StepIcon, title, short }, index) => (
              <button
                key={title}
                ref={(element) => {
                  tabs.current[index] = element;
                }}
                id={tabId + '-tab-' + index}
                role="tab"
                type="button"
                aria-selected={step === index}
                aria-controls={tabId + '-panel'}
                tabIndex={step === index ? 0 : -1}
                onClick={() => setStep(index)}
                onKeyDown={(event) => {
                  let next = index;
                  if (event.key === 'ArrowDown' || event.key === 'ArrowRight')
                    next = (index + 1) % steps.length;
                  else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft')
                    next = (index + steps.length - 1) % steps.length;
                  else if (event.key === 'Home') next = 0;
                  else if (event.key === 'End') next = steps.length - 1;
                  else return;
                  event.preventDefault();
                  setStep(next);
                  tabs.current[next]?.focus();
                }}
              >
                <span className="journey-tab-icon">
                  <StepIcon aria-hidden="true" />
                </span>
                <span>
                  <strong>{title}</strong>
                  <small>{short}</small>
                </span>
                <ChevronDown className="journey-tab-chevron" aria-hidden="true" />
              </button>
            ))}
          </div>
          <div
            className={'journey-panel journey-tone-' + step}
            id={tabId + '-panel'}
            role="tabpanel"
            aria-labelledby={tabId + '-tab-' + step}
            tabIndex={0}
          >
            <div className="journey-panel-copy">
              <span className="marketing-eyebrow">
                <Icon aria-hidden="true" />
                {current.label}
              </span>
              <h3>{current.titleDetail}</h3>
              <p>{current.body}</p>
              <ul>
                {current.list.map((item) => (
                  <li key={item}>
                    <Check aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <img
              src={'/visuals/' + current.image + '.png'}
              alt=""
              width={1536}
              height={1024}
              loading="lazy"
              decoding="async"
            />
          </div>
        </div>
      </section>

      <section id="roadmap" className="marketing-path-section">
        <div className="marketing-wrap marketing-path-grid">
          <div>
            <span className="marketing-eyebrow">
              <Route aria-hidden="true" />
              {say('LỘ TRÌNH CÁ NHÂN HÓA', 'YOUR PERSONAL LEARNING PATH')}
            </span>
            <h2>
              {say('Một lộ trình biết', 'A path that moves')}
              <br />
              <em>{say('tiến lên cùng bạn.', 'forward with you.')}</em>
            </h2>
            <p>
              {say(
                'Kế hoạch học không nằm yên sau buổi đầu tiên. Kết quả bài kiểm tra và đánh giá sau buổi học giúp giáo viên rà soát phần tiếp theo, trong khi tiến độ đã hoàn thành vẫn được giữ lại.',
                'Your plan does not stand still after the first lesson. Assessment results and lesson feedback help your teacher review what comes next, while completed progress stays with you.',
              )}
            </p>
            <Link className="marketing-text-link" to={register}>
              {say('Xây dựng lộ trình của bạn', 'Build your learning path')}
            </Link>
          </div>
          <div
            className="marketing-path-diagram"
            aria-label={say(
              'Lộ trình được cập nhật từ đánh giá và phản hồi',
              'How assessments and feedback inform your path',
            )}
          >
            <div className="path-diagram-heading">
              <span>
                <Layers3 aria-hidden="true" />
                {say('Mỗi bước học đều có cơ sở', 'A reason behind each step')}
              </span>
              <Route aria-hidden="true" />
            </div>
            {[
              {
                icon: Target,
                title: say('Mục tiêu của bạn', 'Your learning goal'),
                text: say('Giao tiếp, công việc hoặc kỳ thi', 'Conversations, work, or an exam'),
              },
              {
                icon: ClipboardCheck,
                title: say('Kết quả đánh giá', 'Assessment evidence'),
                text: say(
                  'Kỹ năng đã được kiểm tra và nhận xét',
                  'Skills that have been assessed and reviewed',
                ),
              },
              {
                icon: Users,
                title: say('Giáo viên rà soát', 'Your teacher reviews'),
                text: say('Thống nhất nội dung và nhịp độ học', 'Agree on content and pace'),
              },
              {
                icon: Route,
                title: say('Điều chỉnh bước tiếp theo', 'Adapt what comes next'),
                text: say(
                  'Giữ lại toàn bộ phần đã hoàn thành',
                  'Preserve everything already completed',
                ),
              },
            ].map(({ icon: NodeIcon, title, text }) => (
              <div className="path-diagram-node" key={title}>
                <span>
                  <NodeIcon aria-hidden="true" />
                </span>
                <div>
                  <strong>{title}</strong>
                  <p>{text}</p>
                </div>
              </div>
            ))}
            <p className="path-diagram-footnote">
              <ShieldCheck aria-hidden="true" />
              {say(
                'Điều chỉnh được giáo viên xem xét và phê duyệt.',
                'Changes are reviewed and approved by your teacher.',
              )}
            </p>
          </div>
        </div>
      </section>

      <section id="packages" className="marketing-section marketing-wrap">
        <div className="marketing-section-heading">
          <div>
            <span className="marketing-eyebrow">
              {say('KHÓA HỌC & GÓI HỌC', 'COURSES & LESSON PACKAGES')}
            </span>
            <h2>
              {say('Chọn điều bạn', 'Choose what you')}
              <br />
              {say('muốn giỏi hơn.', 'want to get better at.')}
            </h2>
          </div>
          <p>
            {say(
              'Khám phá các khóa học đang được mở trên hệ thống. Nội dung, số buổi và học phí hiển thị theo từng gói học.',
              'Explore the courses currently offered. Each package shows its content, lesson count, and tuition.',
            )}
          </p>
        </div>
        {loading ? (
          <div className="catalog-skeleton" role="status">
            {say('Đang tải khóa học…', 'Loading courses…')}
          </div>
        ) : failed.courses ? (
          <div className="marketing-empty" role="status">
            <BookOpen aria-hidden="true" />
            <h3>{say('Chưa tải được khóa học', 'Courses could not be loaded')}</h3>
            <p>
              {say('Bạn có thể thử tải lại danh mục.', 'Please try loading the catalog again.')}
            </p>
            <button type="button" onClick={() => void load()}>
              {say('Thử lại', 'Try again')}
            </button>
          </div>
        ) : courses.length ? (
          <div className={'marketing-courses' + (courses.length === 1 ? ' has-one-course' : '')}>
            {courses.map((course) => {
              const packages = course.packages.filter((item) => item.isActive);
              return (
                <article className="marketing-course" key={course.id ?? course._id}>
                  <div className="course-illustration">
                    <span>{goalLabel(course.goalType)}</span>
                    <BookOpen aria-hidden="true" />
                    <div className="course-illustration-note">
                      <GraduationCap aria-hidden="true" />
                      {say('HỌC TRỰC TUYẾN 1 KÈM 1', 'LIVE ONE-TO-ONE LEARNING')}
                    </div>
                  </div>
                  <div className="course-copy">
                    <h3>{course.title}</h3>
                    <p>{course.description}</p>
                    <div className="course-packages">
                      {packages.length ? (
                        packages.map((pkg) => (
                          <div key={pkg.code}>
                            <div>
                              <strong>{pkg.name}</strong>
                              <span>
                                <CalendarDays aria-hidden="true" />
                                {pkg.sessionsCount} {say('buổi', 'lessons')}
                                <span>·</span>
                                {pkg.durationMinutes} {say('phút/buổi', 'min/lesson')}
                              </span>
                            </div>
                            <b>{formatVND(pkg.priceVnd)}</b>
                          </div>
                        ))
                      ) : (
                        <p>
                          {say(
                            'Chưa có gói học mở đăng ký.',
                            'No packages are currently open for enrollment.',
                          )}
                        </p>
                      )}
                    </div>
                    <Link
                      className="marketing-button is-primary"
                      to={user?.role === 'student' ? '/student/billing' : register}
                    >
                      {user
                        ? say('Xem gói học của bạn', 'Explore lesson packages')
                        : say('Tạo tài khoản để đăng ký', 'Create an account to enroll')}
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="marketing-empty">
            <BookOpen aria-hidden="true" />
            <h3>{say('Chưa có khóa học được công bố', 'No courses have been published yet')}</h3>
            <p>
              {say(
                'Các khóa học sẽ xuất hiện khi trung tâm mở đăng ký.',
                'Courses appear here when enrollment opens.',
              )}
            </p>
          </div>
        )}
      </section>

      <section className="marketing-practice-section">
        <div className="marketing-wrap marketing-practice-grid">
          <div>
            <span className="marketing-eyebrow">
              <Headphones aria-hidden="true" />
              {say('LUYỆN TẬP GIỮA CÁC BUỔI HỌC', 'KEEP LEARNING BETWEEN LESSONS')}
            </span>
            <h2>
              {say('Buổi học kết thúc.', 'The lesson ends.')}
              <br />
              <em>{say('Việc học vẫn tiếp tục.', 'The learning continues.')}</em>
            </h2>
            <p>
              {say(
                'Giữ nhịp học bằng những hoạt động vừa sức: ôn từ đến lượt, nghe từng câu và hoàn thành bài giáo viên giao. Kiến thức của buổi học trở thành điều bạn có thể sử dụng.',
                'Build a steady rhythm: review vocabulary, listen sentence by sentence, and complete your teacher’s assignments. Turn what you learn in class into English you can use.',
              )}
            </p>
            <div className="practice-feature-list">
              <span>
                <BookOpen aria-hidden="true" />
                {say('Thẻ từ & lịch ôn', 'Flashcards & review schedules')}
              </span>
              <span>
                <Mic aria-hidden="true" />
                {say('Nghe & luyện phát âm', 'Listening & pronunciation')}
              </span>
              <span>
                <ClipboardCheck aria-hidden="true" />
                {say('Bài tập & nhận xét', 'Assignments & feedback')}
              </span>
            </div>
          </div>
          <WordPreview />
        </div>
        <div className="marketing-wrap">
          <LearningActivities publicEntry />
        </div>
      </section>

      <section id="teachers" className="marketing-section marketing-wrap">
        <div className="marketing-section-heading">
          <div>
            <span className="marketing-eyebrow">
              {say('GIÁO VIÊN ĐỒNG HÀNH', 'TEACHERS ALONG THE WAY')}
            </span>
            <h2>
              {say('Học cùng người', 'Learn with someone')}
              <br />
              {say('hiểu mục tiêu của bạn.', 'who understands your goals.')}
            </h2>
          </div>
          <p>
            {say(
              'Tìm hiểu chuyên môn và cách giảng dạy của giáo viên đã được duyệt hồ sơ. Lịch nhận lớp được hiển thị theo tình trạng thực tế.',
              'Explore the expertise and approach of teachers whose profiles have been approved. Availability reflects their current teaching commitments.',
            )}
          </p>
        </div>
        {loading ? (
          <div className="catalog-skeleton" role="status">
            {say('Đang tải giáo viên…', 'Loading teachers…')}
          </div>
        ) : failed.teachers ? (
          <div className="marketing-empty" role="status">
            <Users aria-hidden="true" />
            <h3>{say('Chưa tải được danh sách giáo viên', 'Teachers could not be loaded')}</h3>
            <button type="button" onClick={() => void load()}>
              {say('Thử lại', 'Try again')}
            </button>
          </div>
        ) : teachers.length ? (
          <div className="marketing-teachers">
            {teachers.map((teacher) => (
              <article className="marketing-teacher" key={teacher.id}>
                <div className="teacher-card-header">
                  <span className="teacher-initials" aria-hidden="true">
                    {getInitials(teacher.fullName)}
                  </span>
                  <div>
                    <h3>{teacher.fullName}</h3>
                    <span>
                      {teacher.cefrLevels.join(' · ') ||
                        say('Giáo viên tiếng Anh', 'English teacher')}
                    </span>
                  </div>
                </div>
                <p>
                  {teacher.bio ||
                    say(
                      'Trao đổi với giáo viên để tìm hiểu cách học phù hợp.',
                      'Talk with this teacher about an approach that fits you.',
                    )}
                </p>
                <div className="teacher-specialties">
                  {teacher.specialties.map((specialty) => (
                    <span key={specialty}>{goalLabel(specialty)}</span>
                  ))}
                </div>
                <div className="teacher-card-bottom">
                  <span>
                    {teacher.reviewsCount > 0 ? (
                      <>
                        <Star aria-hidden="true" />
                        {teacher.ratingAvg.toFixed(1)} / 5{' '}
                        <small>
                          ({teacher.reviewsCount} {say('đánh giá', 'reviews')})
                        </small>
                      </>
                    ) : (
                      say('Chưa có đánh giá', 'No reviews yet')
                    )}
                  </span>
                  <span className="teacher-availability">
                    {teacher.isAvailableForPairing
                      ? say('Đang nhận học viên', 'Accepting learners')
                      : say('Đang đồng hành cùng học viên', 'Currently teaching')}
                  </span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="marketing-empty">
            <Users aria-hidden="true" />
            <h3>{say('Chưa có giáo viên nhận lớp', 'No teachers are currently listed')}</h3>
            <p>
              {say(
                'Danh sách hiển thị các giáo viên đã được trung tâm duyệt.',
                'Teachers appear here once their profiles have been approved.',
              )}
            </p>
          </div>
        )}
        <div className="marketing-teacher-note">
          <ShieldCheck aria-hidden="true" />
          <p>
            {say(
              'Giáo viên có thể theo dõi mục tiêu, lộ trình và kết quả học tập để chuẩn bị nội dung cho từng buổi học.',
              'Your teacher can follow your goals, path, and results to prepare for each lesson.',
            )}
          </p>
        </div>
      </section>

      <section
        className="marketing-faq-section marketing-wrap"
        aria-labelledby="marketing-faq-title"
      >
        <div>
          <span className="marketing-eyebrow">{say('TRƯỚC KHI BẮT ĐẦU', 'BEFORE YOU BEGIN')}</span>
          <h2 id="marketing-faq-title">
            {say('Có thể bạn', 'You might be')}
            <br />
            {say('đang băn khoăn.', 'wondering.')}
          </h2>
          <p>
            {say(
              'Hiểu rõ cách học để bắt đầu thoải mái hơn.',
              'Get to know the process and start with confidence.',
            )}
          </p>
        </div>
        <div className="marketing-faq-list">
          {faq.map(([question, answer]) => (
            <details key={question}>
              <summary>
                {question}
                <ChevronDown aria-hidden="true" />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>
      <section className="marketing-final-section marketing-wrap">
        <div className="marketing-final-copy">
          <span className="marketing-eyebrow">
            <Sparkles aria-hidden="true" />
            {say('BẮT ĐẦU BẰNG MỘT MỤC TIÊU', 'START WITH A GOAL')}
          </span>
          <h2>
            {say('Bước tiếp theo của bạn', 'Your next step')}
            <br />
            <em>{say('có thể bắt đầu hôm nay.', 'can start today.')}</em>
          </h2>
          <p>
            {say(
              'Chia sẻ điều bạn muốn đạt được. Cùng giáo viên tìm cách học phù hợp.',
              'Share what you want to achieve. Find a way to learn with your teacher.',
            )}
          </p>
        </div>
        <div className="marketing-final-actions">
          <Link className="marketing-button is-light" to={register}>
            {user
              ? say('Vào không gian của bạn', 'Go to your workspace')
              : say('Tạo tài khoản học viên', 'Create a learner account')}
          </Link>
          <span>
            {say('Đã có tài khoản?', 'Already have an account?')}{' '}
            <Link to={learningEntry(undefined, user)}>{say('Đăng nhập', 'Sign in')}</Link>
          </span>
        </div>
      </section>
    </div>
  );
}
