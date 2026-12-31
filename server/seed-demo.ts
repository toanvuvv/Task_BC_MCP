// npm run demo: tạo dữ liệu mẫu ở data/demo.db (nếu chưa có) rồi chạy server trên đó. Không đụng tới data/task.db.
// Đăng nhập: tuan / demo-task-2026 (cả năm người cùng mật khẩu này). tuan là quản trị viên, thao quản lý khang và linh.
import { existsSync } from 'node:fs';
import { createUser } from './auth.ts';
import { openDb } from './db.ts';
import { createService, localDay, type Actor, type TaskStatus } from './service.ts';

const PATH = 'data/demo.db';
if (!existsSync(PATH)) await seed();
process.env.DB_PATH = PATH;
console.log('Tài khoản demo ở đầu file server/seed-demo.ts');
await import('./index.ts');

async function seed() {
  const db = openDb(PATH);
  const people = [['tuan', 'Trần Anh Tuấn'], ['thao', 'Nguyễn Thị Phương Thảo'], ['khang', 'Lê Minh Khang'], ['linh', 'Phạm Thuỳ Linh'], ['duc', 'Vũ Đức']];
  const ids: number[] = [];
  for (const [i, [username, name]] of people.entries()) ids.push(await createUser(db, { username, name, password: 'demo-task-2026', role: i ? 'member' : 'admin' }));

  let clock = Date.now();
  const service = createService(db, () => new Date(clock));
  const users = service.listUsers();
  const as = (i: number, via: 'web' | 'mcp' = 'web'): Actor => ({ user: users.find((u) => u.id === ids[i])!, via });
  const at = (daysAgo: number) => { clock = Date.now() - daysAgo * 864e5; };
  const inDays = (n: number) => localDay(new Date(Date.now() + n * 864e5));

  at(60);
  const project = (name: string, description: string, owner: number, due: number | null) =>
    service.createProject(as(0), { name, description, owner_id: ids[owner], deadline: due === null ? null : inDays(due) }).id;
  const crm = project('Zalo CRM', 'Quản lý nhiều tài khoản Zalo cho đội kinh doanh.', 0, 20);
  const crawl = project('AutoCrawl Shopee', 'Cào sản phẩm và hoa hồng Shopee Affiliate.', 2, 9);
  const video = project('Tool render video', 'Ghép giọng đọc, phụ đề và ảnh thành video ngắn.', 3, 35);
  const site = project('Website nội bộ và cổng tài liệu kỹ thuật cho toàn bộ nhân viên mới', '', 1, null);
  service.updateProject(as(0), site, { status: 'paused' });

  const feature = (p: number, name: string, spec = '') => service.createFeature(as(0), { project_id: p, name, spec }).id;
  const fInbox = feature(crm, 'Hộp thư nhiều nick', `## Mục tiêu\nMột màn hình xem tin của mọi nick, không phải đổi tài khoản.\n\n## Yêu cầu\n- Lọc theo nick, nhân viên, chưa đọc\n- Tin mới hiện trong **2 giây**\n- Mất kết nối thì tự nối lại\n\n## Xong khi\n1. 20 nick chạy cùng lúc không trễ\n2. Tải lại trang không mất vị trí đang đọc\n\n| Trạng thái | Màu |\n|---|---|\n| Chưa đọc | Đậm |\n| Quá 30 phút | Cam |\n`);
  const fCamp = feature(crm, 'Chiến dịch gửi tin', '## Mục tiêu\nGửi theo tệp khách, có khung giờ và hạn mức từng nick.\n');
  const fRole = feature(crm, 'Phân quyền nhân viên');
  const fJob = feature(crawl, 'Hàng đợi job cào', '## Yêu cầu\n- Chạy song song tối đa 5 job\n- Lỗi mạng thì thử lại 3 lần\n');
  const fRate = feature(crawl, 'Kiểm tra hoa hồng');
  const fVoice = feature(video, 'Giọng đọc tiếng Việt');
  const fSub = feature(video, 'Phụ đề tự động');

  type Row = [title: string, project: number | null, feature: number | null, who: number | null, status: TaskStatus, start: number, end: number, due: number | null, prio?: 'low' | 'high', blocked?: string];
  const rows: Row[] = [
    ['Gộp luồng tin nhắn của nhiều nick', crm, fInbox, 0, 'doing', 3, 0, 2, 'high'],
    ['Sửa lỗi mất tin khi socket nối lại', crm, fInbox, 2, 'review', 4, 0, 1, 'high'],
    ['Lọc hội thoại chưa đọc', crm, fInbox, 1, 'todo', 0, 0, 6],
    ['Màn chọn tệp khách', crm, fCamp, 1, 'doing', 2, 0, 3],
    ['Giới hạn số tin mỗi giờ theo nick', crm, fCamp, 4, 'doing', 8, 0, -2, 'high', 'Chờ Zalo trả lời về hạn mức mới'],
    ['Khung giờ gửi theo tổ chức', crm, fCamp, null, 'todo', 0, 0, 10],
    ['Vai trò quản lý xem được cả nhóm', crm, fRole, null, 'todo', 0, 0, null, 'low'],
    ['Thử lại job khi lỗi mạng', crawl, fJob, 2, 'doing', 1, 0, 4],
    ['Trang theo dõi tiến độ job', crawl, fJob, 3, 'todo', 0, 0, 5],
    ['Đối chiếu hoa hồng với file Shopee xuất ra và báo các dòng lệch theo từng cửa hàng', crawl, fRate, 4, 'review', 5, 0, -1],
    ['Chọn giọng đọc theo kênh', video, fVoice, 3, 'doing', 2, 0, 7],
    ['Căn phụ đề theo từng từ', video, fSub, 3, 'todo', 0, 0, 14],
    ['Gia hạn tên miền và chứng chỉ', null, null, 0, 'todo', 0, 0, 3, 'high'],
    ['Cài máy cho nhân viên mới', null, null, 4, 'todo', 0, 0, 1],
  ];
  const finished: [string, number | null, number | null, number][] = [
    ['Đăng nhập nick bằng QR', crm, fInbox, 0], ['Lưu phiên Zalo', crm, fInbox, 2], ['Danh sách hội thoại', crm, fInbox, 1], ['Proxy riêng từng nick', crm, null, 2],
    ['Tạo tệp khách từ Excel', crm, fCamp, 1], ['Kịch bản tin dùng lại', crm, fCamp, 4], ['Che số điện thoại', crm, fRole, 0], ['Nhật ký thao tác', crm, fRole, 4],
    ['Kết nối Shopee Affiliate', crawl, fJob, 2], ['Lưu cookie theo nước', crawl, fJob, 2], ['Xuất kho sản phẩm ra Excel', crawl, null, 3], ['Đọc file hoa hồng', crawl, fRate, 4],
    ['Hạn mức cào theo khách', crawl, fJob, 0], ['Ghép ảnh thành video', video, null, 3], ['Nối API giọng đọc', video, fVoice, 3], ['Mẫu khung 9:16', video, null, 1],
    ['Tách câu dài', video, fVoice, 3], ['Chuyển máy chủ sao lưu', null, null, 0], ['Sửa máy in tầng 2', null, null, 4], ['Đổi mật khẩu Wi-Fi', null, null, 4],
    ['Tìm khách theo tên không dấu', crm, null, 1], ['Ghim hội thoại', crm, fInbox, 1], ['Báo hết hạn cookie', crawl, fJob, 2], ['Tăng tốc render', video, null, 3],
    ['Thông báo trên điện thoại', crm, fInbox, 0], ['Gỡ gateway cũ', crm, null, 0],
  ];
  const doneAgo = [52, 50, 47, 44, 43, 40, 38, 36, 33, 31, 30, 27, 25, 24, 22, 19, 18, 16, 13, 12, 10, 9, 6, 5, 1.2, 0.4];
  for (const [i, [title, p, f, who]] of finished.entries()) {
    at(doneAgo[i] + 1 + (i % 4));
    const t = service.createTask(as(0), { title, project_id: p, feature_id: f, assignee_id: ids[who] });
    service.updateTask(as(who), t.id, { status: 'doing' });
    at(doneAgo[i]);
    service.updateTask(as(who, i % 5 ? 'web' : 'mcp'), t.id, { status: 'done' });
  }
  for (const [title, p, f, who, status, start, , due, priority, blocked] of rows) {
    at(start + 2);
    const t = service.createTask(as(0), { title, project_id: p, feature_id: f, assignee_id: who === null ? null : ids[who], priority, deadline: due === null ? null : inDays(due) });
    if (status !== 'todo') { at(start); service.updateTask(as(who!), t.id, { status: 'doing' }); }
    if (status === 'review') { at(0.5); service.updateTask(as(who!, 'mcp'), t.id, { status }); service.addNote(as(who!, 'mcp'), t.id, 'Đã đẩy code, chờ xem lại.'); }
    if (blocked) { at(1); service.updateTask(as(who!), t.id, { blocked_reason: blocked }); }
  }
  // Đặt nhóm sau cùng: phần trên cho mọi người tự chuyển task sang xong.
  service.setTeam(as(0), ids[1], [ids[2], ids[3]]);
  db.close();
}
