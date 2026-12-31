# Byscom Task

Web quản lý task cho team IT: ai đang làm gì, project có feature và spec nào, dashboard số task xong. AI đọc ghi qua MCP.

## Chạy

Cần Node 22.18 trở lên.

```sh
npm install
npm run build
npm run demo     # xem thử với dữ liệu mẫu, tài khoản ở đầu server/seed-demo.ts
npm start        # chạy thật, dữ liệu ở data/task.db
```

Mở http://localhost:4600. Lần chạy thật đầu tiên, log in ra **mã cài đặt**: nhập mã đó trên web để tạo quản trị viên, rồi thêm thành viên ở Cài đặt.

**Phạm vi** (web và MCP như nhau): thành viên chỉ xem, sửa, xoá việc của mình; quản lý thêm việc của nhóm mình; quản trị viên thì tất cả. Web ẩn mọi thứ về người khác với thành viên không quản lý ai.

- Task thuộc về người làm; chưa giao thì thuộc về người tạo.
- Project hiện ra khi mình (hoặc nhóm mình) phụ trách, hoặc có task của mình trong đó; tiến độ chỉ đếm task mình được xem. Chỉ người phụ trách, quản lý của họ hoặc quản trị viên sửa, xoá project và feature; project còn task thì không xoá được.
- Chỉ quản trị viên quản lý tài khoản.

**Quản lý:** ở Cài đặt, quản trị viên bấm "Chọn nhóm" để chọn ai phụ trách ai. Với task của người có quản lý:

- Họ tự làm mọi thứ với việc của mình, kể cả chuyển xong, đổi ưu tiên và xoá, không cần duyệt. Riêng hạn: đặt được lúc tạo task, sau đó chỉ quản lý của họ hoặc quản trị viên đổi.
- Quản lý của họ và quản trị viên cũng làm được như vậy, thêm quyền đổi hạn, giao và chuyển việc trong nhóm.
- Một người có thể có nhiều quản lý. Chỉ có một cấp: quản lý không nằm dưới quản lý khác.

Sửa code: `npm run dev:api` và `npm run dev:web` (http://localhost:5180). Kiểm tra: `npm run typecheck`, `npm test`.

## Đưa lên server

```sh
docker build -t byscom-task .
docker run -d --name byscom-task --restart unless-stopped -p 127.0.0.1:4600:4600 -v byscom-task:/app/data byscom-task
docker logs byscom-task   # lấy mã cài đặt
```

Đặt sau Nginx hoặc Caddy có HTTPS. Bắt buộc HTTPS: ở chế độ production cookie đăng nhập không đi qua HTTP. Proxy phải gửi `X-Forwarded-For`; không mở cổng 4600 ra ngoài.

Sao lưu (chạy được khi app đang mở), file nằm trong volume cạnh `task.db`:

```sh
docker exec byscom-task npm run backup
```

| Biến | Mặc định |
|---|---|
| `PORT` | 4600 |
| `HOST` | `127.0.0.1`; production là `0.0.0.0` |
| `DB_PATH` | `data/task.db` |

## Nối AI

Vào **Cài đặt → Kết nối AI**, tạo khoá, chép lệnh hiện ra rồi dán vào Maus (Plugins → MCP servers → Add server) hoặc terminal có Claude Code. AI ghi dưới tên chủ khoá, lịch sử task đánh dấu là qua AI. Maus chỉ nhận địa chỉ HTTPS công khai.

Tool đọc: `get_stats`, `list_projects`, `get_project`, `list_tasks`, `get_task`. Tool ghi: `create_project`, `upsert_feature`, `create_task`, `update_task`, `add_note`. Không có tool xoá.

Báo cáo tuần: đặt lịch trong Maus, ví dụ "17h thứ 6 hằng tuần, đọc get_stats của Byscom Task và viết báo cáo: xong gì, ai đang giữ nhiều việc, việc nào trễ hoặc kẹt, tuần sau nên làm gì trước".

## Cấu trúc

- `server/service.ts`: toàn bộ luật và thống kê; web và MCP cùng gọi vào đây
- `server/permissions.ts`: luật phạm vi và quản lý, server và web dùng chung
- `server/app.ts`: REST và đăng nhập. `server/mcp.ts`: tool cho AI. `server/db.ts`: bảng và nâng cấp DB
- `web/src/views/`: các màn hình. Màu và font ở `web/src/tokens.css`
