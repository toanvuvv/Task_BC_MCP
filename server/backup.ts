// npm run backup: chép DB đang chạy ra một file nguyên vẹn cạnh nó.
import { DatabaseSync } from 'node:sqlite';

const path = process.env.DB_PATH ?? 'data/task.db';
const out = path.replace(/\.db$/, '') + `-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
const db = new DatabaseSync(path, { readOnly: true });
db.prepare('VACUUM INTO ?').run(out);
db.close();
console.log(`Đã sao lưu ra ${out}`);
