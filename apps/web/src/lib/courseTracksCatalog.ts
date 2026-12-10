import type { GoalType } from '@/types/domain';

export type CourseTrackId = 'ielts' | 'toeic' | 'communication' | 'business';

export interface CourseStageDef {
  title: string;
  focus: string;
  description: string;
}

export interface CourseLevelDef {
  id: string;
  code: string;
  name: string;
  rangeLabel: string;
  sessionsCount: number;
  durationLabel: string;
  cefrHint: 'A1' | 'A2' | 'B1' | 'B2' | 'C1';
  summary: string;
  stages: [CourseStageDef, CourseStageDef, CourseStageDef];
}

export interface CourseTrackDef {
  id: CourseTrackId;
  tabLabel: string;
  title: string;
  goalType: GoalType;
  subtitle: string;
  levels: CourseLevelDef[];
}

export const COURSE_TRACKS: CourseTrackDef[] = [
  {
    id: 'ielts',
    tabLabel: 'IELTS',
    title: 'Lộ trình đào tạo IELTS 1-1',
    goalType: 'ielts',
    subtitle: 'Từng bậc từ Mất gốc → Band 6.5+ & Luyện đề 1 kèm 1 cùng giảng viên.',
    levels: [
      {
        id: 'ielts-beginner',
        code: 'BG',
        name: 'Beginner',
        rangeLabel: 'Mất gốc → A1',
        sessionsCount: 21,
        durationLabel: '2 tháng',
        cefrHint: 'A1',
        summary:
          'Xây nền tảng căn bản về ngữ pháp, từ vựng cốt lõi và phát âm chuẩn trước khi bước vào học thuật.',
        stages: [
          {
            title: 'Chỉnh phát âm IPA & trọng âm cơ bản',
            focus: 'Phát âm · Ngữ âm',
            description: 'Chuẩn hóa 44 âm IPA, âm cuối và nối âm đơn giản trong câu ngắn.',
          },
          {
            title: 'Ngữ pháp cốt lõi & mẫu câu đơn',
            focus: 'Ngữ pháp · Từ vựng',
            description: 'Nắm chắc từ loại, 4 thì nền tảng và vốn 400 từ vựng sinh hoạt.',
          },
          {
            title: 'Nghe hiểu câu ngắn & phản xạ giới thiệu bản thân',
            focus: 'Nghe · Nói 1-1',
            description: 'Thực hành hỏi đáp 1-1 theo chủ đề quen thuộc và đánh giá lên bậc Basic IELTS.',
          },
        ],
      },
      {
        id: 'ielts-basic',
        code: 'BA',
        name: 'Basic IELTS',
        rangeLabel: 'Mất gốc → 2.0+',
        sessionsCount: 21,
        durationLabel: '2 tháng',
        cefrHint: 'A1',
        summary: 'Hình thành cấu trúc câu hoàn chỉnh và làm quen định dạng câu hỏi IELTS cơ bản.',
        stages: [
          {
            title: 'Mở rộng câu ghép & cấu trúc mô tả',
            focus: 'Ngữ pháp · Viết câu',
            description: 'Lắp ghép mệnh đề cơ bản để diễn đạt thói quen, sở thích và sự việc.',
          },
          {
            title: 'Nghe – Đọc bắt ý chính theo ngữ cảnh',
            focus: 'Nghe · Đọc',
            description: 'Nhận diện từ khóa trong đoạn hội thoại và đoạn văn ngắn 150–200 từ.',
          },
          {
            title: 'Speaking Part 1 chủ đề gần gũi',
            focus: 'Nói 1-1',
            description: 'Trả lời trôi chảy 2–3 câu mỗi lượt với phát âm rõ ràng cùng giảng viên.',
          },
        ],
      },
      {
        id: 'ielts-pre',
        code: 'PR',
        name: 'Pre IELTS',
        rangeLabel: '2.0 → 3.0+',
        sessionsCount: 21,
        durationLabel: '2 tháng',
        cefrHint: 'A2',
        summary: 'Củng cố 4 kỹ năng nền và chiến thuật đọc hiểu, nghe hiểu bài thi IELTS sơ cấp.',
        stages: [
          {
            title: 'Từ vựng học thuật sơ cấp & Collocations',
            focus: 'Từ vựng',
            description: 'Mở rộng 600 từ vựng chủ đề Education, Environment, Technology.',
          },
          {
            title: 'Đọc Skimming/Scanning & Listening Section 1–2',
            focus: 'Nghe · Đọc',
            description: 'Xử lý dạng điền từ, trắc nghiệm ngắn và tránh bẫy thông tin.',
          },
          {
            title: 'Lập dàn ý đoạn văn & Speaking Part 1–2 mở đầu',
            focus: 'Viết · Nói 1-1',
            description: 'Xây đoạn văn mạch lạc 100–120 từ và kể chuyện 1 phút không ngắt quãng.',
          },
        ],
      },
      {
        id: 'ielts-pre-foundation',
        code: 'PF',
        name: 'Pre Foundation',
        rangeLabel: '3.0 → 4.0+',
        sessionsCount: 22,
        durationLabel: '2 tháng',
        cefrHint: 'A2',
        summary: 'Làm quen toàn bộ 4 phần thi IELTS và đạt độ chính xác ổn định ở câu phức.',
        stages: [
          {
            title: 'Câu phức, mệnh đề quan hệ & bị động',
            focus: 'Ngữ pháp',
            description: 'Ứng dụng cấu trúc nâng band vào cả Speaking và Writing.',
          },
          {
            title: 'Writing Task 1 biểu đồ cơ bản & Task 2 đoạn thân bài',
            focus: 'Viết học thuật',
            description: 'Mô tả số liệu chính xác theo thì và viết lập luận có ví dụ.',
          },
          {
            title: 'Mock Speaking Part 1 & Part 2 có phản hồi',
            focus: 'Nói 1-1',
            description: 'Rèn tốc độ suy nghĩ 1 phút cho Cue Card và sửa lỗi phát âm trực tiếp.',
          },
        ],
      },
      {
        id: 'ielts-foundation',
        code: 'FD',
        name: 'Foundation',
        rangeLabel: '4.0 → 5.0+',
        sessionsCount: 27,
        durationLabel: '2,5 tháng',
        cefrHint: 'B1',
        summary: 'Chuyển sang giai đoạn luyện chiến thuật từng dạng bài cho cả 4 kỹ năng.',
        stages: [
          {
            title: 'Listening Section 3–4 & Reading True/False/Not Given',
            focus: 'Nghe · Đọc',
            description: 'Xử lý bài nghe học thuật nhiều người nói và dạng suy luận.',
          },
          {
            title: 'Writing Task 1 đầy đủ & Task 2 Essay 4 đoạn',
            focus: 'Viết học thuật',
            description: 'Hoàn thiện Line/Bar/Pie/Table và các dạng Opinion/Discussion Essay.',
          },
          {
            title: 'Speaking Part 2–3 mở rộng quan điểm',
            focus: 'Nói 1-1',
            description: 'Trả lời câu hỏi trừu tượng có lý do, so sánh và liên hệ thực tế.',
          },
        ],
      },
      {
        id: 'ielts-intensive',
        code: 'IN',
        name: 'Intensive',
        rangeLabel: '5.0 → 5.5+',
        sessionsCount: 27,
        durationLabel: '2,5 tháng',
        cefrHint: 'B1',
        summary: 'Tăng tốc độ làm bài và độ đa dạng từ vựng, cấu trúc câu để vượt ngưỡng 5.5+.',
        stages: [
          {
            title: 'Paraphrase học thuật & Matching Headings',
            focus: 'Đọc · Từ vựng',
            description: 'Nhận diện đồng nghĩa tinh tế trong bài đọc dài 800–900 từ.',
          },
          {
            title: 'Writing nâng cấp Coherence & Lexical Resource',
            focus: 'Viết học thuật',
            description: 'Loại bỏ lặp từ, dùng liên kết logic tự nhiên và câu điều kiện nâng cao.',
          },
          {
            title: 'Fluency Drill Part 1–3 chấm theo 4 tiêu chí',
            focus: 'Nói 1-1',
            description: 'Sửa phát âm, ngữ điệu và kéo dài câu trả lời tự nhiên cùng coach 1-1.',
          },
        ],
      },
      {
        id: 'ielts-fighter-a',
        code: 'FA',
        name: 'Fighter A',
        rangeLabel: '5.5 → 6.0+',
        sessionsCount: 27,
        durationLabel: '2,5 tháng',
        cefrHint: 'B2',
        summary: 'Chuẩn hóa tư duy phản biện, xử lý dạng bài Map/Process và đạt ổn định Band 6.0+.',
        stages: [
          {
            title: 'Writing Task 1 Map/Process & Task 2 Two-part Essay',
            focus: 'Viết học thuật',
            description: 'Triển khai lập luận sắc bén với dẫn chứng học thuật chuẩn xác.',
          },
          {
            title: 'Listening/Reading tốc độ cao dưới áp lực thời gian',
            focus: 'Nghe · Đọc',
            description: 'Giữ độ chính xác ≥27/40 câu đúng trên đề thi tiêu chuẩn.',
          },
          {
            title: 'Speaking Part 3 phản biện đa chiều',
            focus: 'Nói 1-1',
            description: 'Sử dụng thành thạo từ nối học thuật và điều chỉnh ngữ điệu nhấn ý.',
          },
        ],
      },
      {
        id: 'ielts-fighter-b',
        code: 'FB',
        name: 'Fighter B',
        rangeLabel: '6.0 → 6.5+',
        sessionsCount: 27,
        durationLabel: '2,5 tháng',
        cefrHint: 'B2',
        summary: 'Hoàn thiện phong độ Band 6.5+, tinh chỉnh lỗi nhỏ về ngữ pháp và sắc thái từ ngữ.',
        stages: [
          {
            title: 'Writing Task 1–2 chấm chi tiết nâng Band 6.5+',
            focus: 'Viết học thuật',
            description: 'Tối ưu Task Achievement và cấu trúc câu phức ít lỗi ngữ pháp.',
          },
          {
            title: 'Reading & Listening chiến thuật bẫy Band 7.0',
            focus: 'Nghe · Đọc',
            description: 'Làm chủ dạng Multiple Choice dài và Matching Information.',
          },
          {
            title: 'Mock Speaking 1-1 chuẩn phòng thi thực tế',
            focus: 'Nói 1-1',
            description: 'Thi thử 15 phút ghi âm và phân tích bảng điểm 4 tiêu chí sau buổi.',
          },
        ],
      },
      {
        id: 'ielts-exam-sprint',
        code: 'EX',
        name: 'Tổng ôn & Luyện đề',
        rangeLabel: '5.5+ tăng 0.5 band',
        sessionsCount: 12,
        durationLabel: '2 tháng',
        cefrHint: 'C1',
        summary: 'Giai đoạn nước rút sửa lỗi cá nhân trên bộ đề sát ngày thi thực tế.',
        stages: [
          {
            title: 'Full Test 4 kỹ năng & phân tích điểm rơi',
            focus: 'Đánh giá tổng hợp',
            description: 'Khoanh vùng chính xác kỹ năng đang kéo điểm để bù kịp thời.',
          },
          {
            title: 'Chữa bài Writing & Speaking trọng điểm theo bộ dự đoán',
            focus: 'Viết · Nói 1-1',
            description: 'Luyện đề mới nhất theo quý và tinh chỉnh bài mẫu cá nhân hóa.',
          },
          {
            title: 'Tổng duyệt chiến thuật phòng thi trước ngày thi',
            focus: 'Tổng ôn',
            description: 'Ổn định tâm lý, phân bổ thời gian và rà soát checklist lỗi hay gặp.',
          },
        ],
      },
    ],
  },
  {
    id: 'toeic',
    tabLabel: 'TOEIC',
    title: 'Lộ trình đào tạo TOEIC 1-1',
    goalType: 'toeic',
    subtitle: 'Từng bậc từ Mất gốc → TOEIC 850+ với chiến thuật nghe đọc & giao tiếp công việc.',
    levels: [
      {
        id: 'toeic-beginner',
        code: 'BG',
        name: 'TOEIC Beginner',
        rangeLabel: 'Mất gốc → 300+',
        sessionsCount: 18,
        durationLabel: '2 tháng',
        cefrHint: 'A1',
        summary: 'Xây nền từ vựng công sở căn bản và ngữ pháp câu đơn, thì cơ bản trong TOEIC.',
        stages: [
          {
            title: 'Từ loại, chia thì căn bản & trật tự câu',
            focus: 'Ngữ pháp Part 5',
            description: 'Nhận diện nhanh danh từ, động từ, tính từ và trạng từ trong câu.',
          },
          {
            title: 'Listening Part 1–2 phát âm & bẫy từ đồng âm',
            focus: 'Nghe Part 1–2',
            description: 'Nghe mô tả tranh và câu hỏi Wh-/Yes-No tốc độ chuẩn.',
          },
          {
            title: 'Đọc thông báo ngắn & từ vựng văn phòng thiết yếu',
            focus: 'Đọc · Từ vựng',
            description: 'Nắm 400 từ vựng quen thuộc về lịch họp, văn phòng, đơn hàng.',
          },
        ],
      },
      {
        id: 'toeic-pre',
        code: 'PR',
        name: 'Pre TOEIC',
        rangeLabel: '300 → 450+',
        sessionsCount: 20,
        durationLabel: '2 tháng',
        cefrHint: 'A2',
        summary: 'Tăng tốc làm chủ Part 1, 2, 5 và mở rộng đoạn hội thoại Part 3, Part 6.',
        stages: [
          {
            title: 'Mệnh đề quan hệ, giới từ & liên từ TOEIC',
            focus: 'Ngữ pháp Part 5–6',
            description: 'Giải quyết nhanh các câu chọn từ vựng và cấu trúc câu nối.',
          },
          {
            title: 'Listening Part 3 hội thoại 2–3 người',
            focus: 'Nghe Part 3',
            description: 'Kỹ thuật đọc trước câu hỏi và bắt từ khóa chuyển ý.',
          },
          {
            title: 'Reading Part 7 đoạn đơn (Email, Memo, Notice)',
            focus: 'Đọc Part 7',
            description: 'Tìm thông tin chi tiết và suy luận mục đích văn bản.',
          },
        ],
      },
      {
        id: 'toeic-foundation',
        code: 'FD',
        name: 'TOEIC Foundation',
        rangeLabel: '450 → 600+',
        sessionsCount: 24,
        durationLabel: '2,5 tháng',
        cefrHint: 'B1',
        summary: 'Đạt chuẩn đầu ra đại học & doanh nghiệp với phản xạ đọc lướt đoạn kép Part 7.',
        stages: [
          {
            title: 'Listening Part 3–4 biểu đồ & ý ngầm',
            focus: 'Nghe Part 3–4',
            description: 'Xử lý câu hỏi kết hợp bảng biểu và câu trích dẫn hàm ý.',
          },
          {
            title: 'Reading Part 7 đoạn đôi & kiểm soát tốc độ',
            focus: 'Đọc Part 7',
            description: 'Liên kết thông tin giữa 2 văn bản và tối ưu 75 phút làm bài.',
          },
          {
            title: 'Luyện đề chuẩn format & chữa lỗi bẫy kinh điển',
            focus: 'Thực chiến 1-1',
            description: 'Phân tích từng câu sai và củng cố nhóm từ vựng kinh doanh.',
          },
        ],
      },
      {
        id: 'toeic-intensive',
        code: 'IN',
        name: 'TOEIC Intensive',
        rangeLabel: '600 → 750+',
        sessionsCount: 24,
        durationLabel: '2,5 tháng',
        cefrHint: 'B2',
        summary: 'Chinh phục toàn bộ đoạn ba Part 7 và bẫy Paraphrase tốc độ cao.',
        stages: [
          {
            title: 'Paraphrase nâng cao trong Part 3, 4 & Part 7',
            focus: 'Nghe · Đọc',
            description: 'Nhận diện biến đổi từ đồng nghĩa ở các câu phân loại band 750.',
          },
          {
            title: 'Đoạn ba (Triple Passages) & câu chèn đoạn',
            focus: 'Đọc Part 7',
            description: 'Đọc tổng hợp 3 văn bản liên quan trong dưới 4 phút mỗi cụm.',
          },
          {
            title: 'TOEIC Speaking & Writing bổ trợ môi trường làm việc',
            focus: 'Ứng dụng 1-1',
            description: 'Luyện trình bày quan điểm và viết email phản hồi công việc.',
          },
        ],
      },
      {
        id: 'toeic-master',
        code: 'MS',
        name: 'TOEIC Master & Luyện đề',
        rangeLabel: '750 → 850+',
        sessionsCount: 16,
        durationLabel: '1,5 tháng',
        cefrHint: 'C1',
        summary: 'Tổng ôn bộ đề khó, triệt tiêu lỗi chủ quan để chạm mốc 850–950+.',
        stages: [
          {
            title: 'Full Test 200 câu canh giờ thực chiến',
            focus: 'Thi thử 1-1',
            description: 'Rà soát sức bền tập trung 120 phút liên tục và phân bổ nhịp làm bài.',
          },
          {
            title: 'Chữa sâu câu bẫy từ vựng ngữ cảnh khó',
            focus: 'Phân tích lỗi',
            description: 'Xử lý triệt để các câu sai dưới 10 câu toàn đề.',
          },
          {
            title: 'Chiến lược tối đa điểm trước ngày thi',
            focus: 'Tổng ôn',
            description: 'Ôn tập sổ tay lỗi cá nhân và chốt mục tiêu điểm mong muốn.',
          },
        ],
      },
    ],
  },
  {
    id: 'communication',
    tabLabel: 'Giao tiếp',
    title: 'Lộ trình Giao tiếp 1-1',
    goalType: 'communication',
    subtitle: 'Từng bậc từ Mất gốc → Phản xạ giao tiếp tự tin đời sống, du lịch và hội thoại tự nhiên.',
    levels: [
      {
        id: 'comm-starter',
        code: 'ST',
        name: 'Starter',
        rangeLabel: 'Mất gốc → A1',
        sessionsCount: 16,
        durationLabel: '1,5 tháng',
        cefrHint: 'A1',
        summary: 'Phá bỏ rào cản ngại nói, chuẩn hóa khẩu hình phát âm và mẫu câu chào hỏi hằng ngày.',
        stages: [
          {
            title: 'Chuẩn hóa 44 âm IPA & ngữ điệu cơ bản',
            focus: 'Phát âm',
            description: 'Sửa lỗi phát âm tiếng Việt khi đọc phụ âm cuối và nối âm.',
          },
          {
            title: 'Mẫu câu hỏi – đáp sinh hoạt hằng ngày',
            focus: 'Phản xạ nói',
            description: 'Giao tiếp tại quán ăn, siêu thị, hỏi đường và giới thiệu gia đình.',
          },
          {
            title: 'Nghe phản xạ tốc độ chậm – vừa cùng giáo viên',
            focus: 'Nghe · Nói 1-1',
            description: 'Luyện hội thoại 2 chiều không phụ đề tiếng Việt.',
          },
        ],
      },
      {
        id: 'comm-elementary',
        code: 'EL',
        name: 'Elementary',
        rangeLabel: 'A1 → A2',
        sessionsCount: 20,
        durationLabel: '2 tháng',
        cefrHint: 'A2',
        summary: 'Mở rộng chủ đề đời sống, du lịch và diễn đạt sự việc ở quá khứ, tương lai.',
        stages: [
          {
            title: 'Kể chuyện cuối tuần & kế hoạch sắp tới',
            focus: 'Phản xạ thì',
            description: 'Dùng tự nhiên quá khứ đơn, tương lai gần trong hội thoại.',
          },
          {
            title: 'Tình huống sân bay, khách sạn & du lịch',
            focus: 'Thực hành',
            description: 'Roleplay đặt phòng, xử lý sự cố và nhờ hỗ trợ.',
          },
          {
            title: 'Mở rộng câu bằng từ nối & cảm xúc tự nhiên',
            focus: 'Nói 1-1',
            description: 'Tránh trả lời cụt 1 câu; duy trì hội thoại 3–5 lượt liền mạch.',
          },
        ],
      },
      {
        id: 'comm-pre-int',
        code: 'PI',
        name: 'Pre-Intermediate',
        rangeLabel: 'A2 → B1',
        sessionsCount: 24,
        durationLabel: '2,5 tháng',
        cefrHint: 'B1',
        summary: 'Giao tiếp trôi chảy các chủ đề xã hội, phim ảnh, công nghệ và bày tỏ quan điểm.',
        stages: [
          {
            title: 'Cụm động từ & thành ngữ giao tiếp thông dụng',
            focus: 'Từ vựng nói',
            description: 'Nói tự nhiên như người bản ngữ thay vì dịch từng chữ.',
          },
          {
            title: 'Tranh luận nhẹ nhàng & nêu lý do thuyết phục',
            focus: 'Tư duy nói',
            description: 'Trình bày đồng tình, phản đối lịch sự và đưa ví dụ minh họa.',
          },
          {
            title: 'Nghe hiểu giọng đa vùng & tốc độ tự nhiên',
            focus: 'Nghe · Nói 1-1',
            description: 'Làm quen podcast ngắn và đối đáp trực tiếp cùng giảng viên.',
          },
        ],
      },
      {
        id: 'comm-fluency',
        code: 'FL',
        name: 'Fluency & Phản xạ',
        rangeLabel: 'B1 → B2+',
        sessionsCount: 24,
        durationLabel: '2,5 tháng',
        cefrHint: 'B2',
        summary: 'Phản xạ không cần dịch trong đầu, làm chủ ngữ điệu tự tin trong mọi cuộc trò chuyện.',
        stages: [
          {
            title: 'Ngữ điệu nhấn cảm xúc & nói liền mạch tốc độ cao',
            focus: 'Phát âm nâng cao',
            description: 'Điều chỉnh nhịp ngắt nghỉ, giảm tốc hoặc nhấn mạnh đúng trọng tâm.',
          },
          {
            title: 'Thảo luận tin tức, văn hóa & tình huống bất ngờ',
            focus: 'Ứng biến 1-1',
            description: 'Phản hồi ngay lập tức các câu hỏi mở rộng không chuẩn bị trước.',
          },
          {
            title: 'Tổng kết phản xạ & đánh giá CEFR B2+',
            focus: 'Đầu ra',
            description: 'Phỏng vấn mô phỏng 20 phút đánh giá toàn diện độ trôi chảy.',
          },
        ],
      },
    ],
  },
  {
    id: 'business',
    tabLabel: 'Công sở',
    title: 'Lộ trình Tiếng Anh Công sở 1-1',
    goalType: 'business',
    subtitle: 'Từng bậc từ Giao tiếp văn phòng căn bản → Thuyết trình, họp & Đàm phán chuyên nghiệp.',
    levels: [
      {
        id: 'biz-beginner',
        code: 'OB',
        name: 'Office Beginner',
        rangeLabel: 'Cơ bản → A2+',
        sessionsCount: 16,
        durationLabel: '1,5 tháng',
        cefrHint: 'A2',
        summary: 'Làm quen thuật ngữ văn phòng, giới thiệu vai trò công việc và trao đổi hằng ngày với đồng nghiệp.',
        stages: [
          {
            title: 'Giới thiệu công ty, phòng ban & lịch làm việc',
            focus: 'Từ vựng công sở',
            description: 'Mô tả nhiệm vụ hằng ngày, xin phép và hẹn lịch họp ngắn.',
          },
          {
            title: 'Email thông báo & phản hồi cơ bản',
            focus: 'Viết email',
            description: 'Cấu trúc mở đầu, nội dung chính và kết thúc email chuẩn mực.',
          },
          {
            title: 'Small talk & nghe điện thoại văn phòng',
            focus: 'Nghe · Nói 1-1',
            description: 'Tiếp nhận cuộc gọi, ghi lại thông tin và xác nhận lại nội dung.',
          },
        ],
      },
      {
        id: 'biz-pro',
        code: 'WP',
        name: 'Workplace Pro',
        rangeLabel: 'Email, họp & báo cáo',
        sessionsCount: 20,
        durationLabel: '2 tháng',
        cefrHint: 'B1',
        summary: 'Điều phối cuộc họp trực tuyến, báo cáo tiến độ dự án và viết email xử lý vấn đề.',
        stages: [
          {
            title: 'Họp dự án, cập nhật tiến độ & nêu vướng mắc',
            focus: 'Hội họp 1-1',
            description: 'Trình bày rõ ràng mốc công việc, rủi ro và đề xuất phương án.',
          },
          {
            title: 'Email phàn nàn, thương lượng deadline & báo cáo',
            focus: 'Viết chuyên nghiệp',
            description: 'Giữ văn phong lịch sự nhưng dứt khoát khi trao đổi với đối tác.',
          },
          {
            title: 'Phỏng vấn & đánh giá hiệu suất bằng tiếng Anh',
            focus: 'Thực hành 1-1',
            description: 'Mô phỏng trả lời STAR cho câu hỏi năng lực và thành tích.',
          },
        ],
      },
      {
        id: 'biz-executive',
        code: 'EX',
        name: 'Executive & Đàm phán',
        rangeLabel: 'Thuyết trình & quản lý',
        sessionsCount: 24,
        durationLabel: '2,5 tháng',
        cefrHint: 'B2',
        summary: 'Thuyết trình số liệu trước ban lãnh đạo, phản biện Q&A và đàm phán hợp đồng.',
        stages: [
          {
            title: 'Thuyết trình báo cáo kinh doanh & đọc số liệu',
            focus: 'Thuyết trình',
            description: 'Dẫn dắt slide mạch lạc, nhấn mạnh xu hướng và kết luận hành động.',
          },
          {
            title: 'Đàm phán điều khoản, giá cả & xử lý phản đối',
            focus: 'Đàm phán 1-1',
            description: 'Roleplay tình huống đàm phán thực tế theo ngành của học viên.',
          },
          {
            title: 'Chốt Q&A áp lực cao & đánh giá năng lực lãnh đạo',
            focus: 'Tổng kết',
            description: 'Diễn tập buổi trình bày hoàn chỉnh và nhận nhận xét chi tiết.',
          },
        ],
      },
    ],
  },
];

export function getTrackById(trackId?: string | null): CourseTrackDef {
  return COURSE_TRACKS.find((t) => t.id === trackId) ?? COURSE_TRACKS[0];
}

export function getTrackByGoalType(goalType?: string | null): CourseTrackDef | undefined {
  if (!goalType) return undefined;
  return COURSE_TRACKS.find((t) => t.goalType === goalType);
}

const CEFR_RANK: Record<string, number> = {
  A1: 1,
  A2: 2,
  B1: 3,
  B2: 4,
  C1: 5,
  C2: 6,
};

export function resolveUnlockedLevelIndex(
  track: CourseTrackDef,
  currentCefr?: string | null,
  hasEnrolledInTrack?: boolean,
): number {
  if (!hasEnrolledInTrack) return -1;
  const studentRank = CEFR_RANK[(currentCefr ?? 'A1').toUpperCase()] ?? 1;
  const idx = track.levels.findIndex((lv) => (CEFR_RANK[lv.cefrHint] ?? 1) >= studentRank);
  return idx >= 0 ? idx : track.levels.length - 1;
}
