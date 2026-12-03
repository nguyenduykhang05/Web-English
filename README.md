# WebEnglish 1-1 Platform

Nền tảng quản trị và giảng dạy tiếng Anh **1 kèm 1 trực tuyến** xây dựng theo kiến trúc monorepo TypeScript (`apps/api`, `apps/web`, `packages/shared`).

## Khởi chạy nhanh từ máy sạch (1–2 lệnh)

> **Yêu cầu tiên quyết**: Node.js `22+ LTS` và MongoDB 7+ (chạy cục bộ tại `localhost:27017` hoặc dùng `docker compose up -d` để bật sẵn MongoDB Replica Set + Mailpit).

1. Cài đặt phụ thuộc:
   ```bash
   npm install
   ```
2. Chuẩn bị cấu hình và build gói dùng chung:
   ```bash
   npm.cmd run setup
   ```
3. Khởi động backend và frontend bằng một lệnh:
   ```bash
   npm.cmd run dev
   ```

Dự án dùng database `webenglish`. Khởi động không nạp hồ sơ, điểm số, lộ trình hoặc hóa đơn minh họa. Các bài kiểm thử dùng MongoDB tạm và tự dọn sau khi chạy.

- **Web Portal**: `http://localhost:5173`
- **Tài liệu OpenAPI / Swagger UI**: `http://localhost:4000/api/docs`

---

## Tài khoản kiểm thử cục bộ

Các tài khoản đã được tạo trong database cục bộ của dự án:

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Quản trị viên | `admin@gmail.com` | `12345678` |
| Giáo viên | `teacher@gmail.com` | `12345678` |
| Học viên | `student@gmail.com` | `12345678` |

Tài khoản mới chưa có điểm hoặc kết quả học tập. Giáo viên hoàn thiện hồ sơ và lịch rảnh để admin duyệt; học viên chọn mục tiêu và làm bài kiểm tra để xây dựng lộ trình.

---

## Tài liệu Kiến trúc & Nghiệm thu

- Đặc tả tổng thể: [docs/SPEC.md](docs/SPEC.md)
- Quy tắc bắt buộc cho AI Agents: [AGENTS.md](AGENTS.md)
- Mô hình dữ liệu & Mermaid ERD (33 collections): [docs/DATA_MODEL.md](docs/DATA_MODEL.md)
- Kiến trúc hệ thống & Sequence diagrams: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Hướng dẫn sử dụng theo 3 vai trò: [docs/USER_GUIDE.md](docs/USER_GUIDE.md)
- Kịch bản Demo 10 phút (8 bước): [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md)
- Luồng đào tạo theo yêu cầu khách hàng: [docs/CUSTOMER_WORKFLOW.md](docs/CUSTOMER_WORKFLOW.md)
- Báo cáo Nghiệm thu Độc lập (Phase 7): [docs/TEST_REPORT.md](docs/TEST_REPORT.md)
- Hạng mục mở rộng hậu MVP: [docs/BACKLOG.md](docs/BACKLOG.md)
- Tiến độ & Bàn giao ngữ cảnh: [docs/PROGRESS.md](docs/PROGRESS.md) · [docs/HANDOFF.md](docs/HANDOFF.md)

---

## Lệnh kiểm tra chất lượng

```bash
npm run lint       # ESLint trên apps/api, apps/web, packages/shared
npm run typecheck  # TypeScript strict trên cả 3 workspaces
npm run build      # Build shared -> api -> web
npm test           # Vitest unit & integration tests
npm run test:e2e   # Playwright E2E tests
npm run seed       # Chỉ dùng với database kiểm thử riêng; chặn database webenglish
```
