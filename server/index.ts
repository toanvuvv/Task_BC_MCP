import { buildApp } from './app.ts';
import { openDb } from './db.ts';

const port = Number(process.env.PORT ?? 4600);
const production = process.env.NODE_ENV === 'production';
const db = openDb(process.env.DB_PATH ?? 'data/task.db');
// Production chạy sau proxy HTTPS: cookie chỉ đi qua HTTPS, IP thật lấy từ X-Forwarded-For.
const { app, setupCode } = await buildApp(db, { secureCookie: production, trustProxy: production });

await app.listen({ port, host: process.env.HOST ?? (production ? '0.0.0.0' : '127.0.0.1') });
console.log(`Byscom Task: http://localhost:${port}`);
if (setupCode) console.log(`Chưa có tài khoản. Mã cài đặt để tạo quản trị viên đầu tiên: ${setupCode}`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sig, async () => { await app.close(); db.close(); process.exit(0); });
}
