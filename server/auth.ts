import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Db } from './db.ts';
import { AppError, type User } from './service.ts';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const SESSION_DAYS = 30;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const USER_COLS = 'u.id, u.username, u.name, u.role, u.active';

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scryptAsync(pw, salt, 64)).toString('hex')}`;
}

async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await scryptAsync(pw, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

// Tên sai vẫn băm một lần, để thời gian trả lời không lộ tên đăng nhập nào có thật.
const dummyHash = hashPassword(randomBytes(8).toString('hex'));

export function userCount(db: Db): number {
  return (db.prepare('SELECT count(*) n FROM users').get() as { n: number }).n;
}

export async function createUser(db: Db, u: { username: string; name: string; password: string; role: 'admin' | 'member' }): Promise<number> {
  const hash = await hashPassword(u.password);
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(u.username)) {
    throw new AppError(409, 'username_taken', 'Tên đăng nhập đã có người dùng');
  }
  const r = db.prepare('INSERT INTO users (username, name, password_hash, role, created_at) VALUES (?,?,?,?,?)')
    .run(u.username, u.name, hash, u.role, new Date().toISOString());
  return Number(r.lastInsertRowid);
}

export async function login(db: Db, username: string, password: string): Promise<string> {
  const row = db.prepare('SELECT id, password_hash FROM users WHERE username = ? AND active = 1').get(username) as
    { id: number; password_hash: string } | undefined;
  const ok = await verifyPassword(password, row?.password_hash ?? (await dummyHash));
  if (!row || !ok) throw new AppError(401, 'bad_login', 'Sai tên đăng nhập hoặc mật khẩu');
  return createSession(db, row.id);
}

export function createSession(db: Db, userId: number): string {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date(now).toISOString());
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(sha(token), userId, new Date(now + SESSION_DAYS * 864e5).toISOString());
  return token;
}

export function userBySession(db: Db, token: string | undefined): User | undefined {
  if (!token) return undefined;
  return db.prepare(`SELECT ${USER_COLS} FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`).get(sha(token), new Date().toISOString()) as User | undefined;
}

export function logout(db: Db, token: string | undefined) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
}

/** Đổi mật khẩu thì mọi phiên cũ của người đó bị đăng xuất. */
export async function setPassword(db: Db, userId: number, password: string) {
  const hash = await hashPassword(password);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, userId);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

export async function checkPassword(db: Db, userId: number, password: string): Promise<boolean> {
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as { password_hash: string };
  return verifyPassword(password, row.password_hash);
}

export function createApiKey(db: Db, userId: number, name: string): string {
  const key = `bt_${randomBytes(24).toString('base64url')}`;
  db.prepare('INSERT INTO api_keys (user_id, name, prefix, token_hash, created_at) VALUES (?,?,?,?,?)')
    .run(userId, name, key.slice(0, 8), sha(key), new Date().toISOString());
  return key;
}

export function userByApiKey(db: Db, key: string | undefined): User | undefined {
  if (!key) return undefined;
  const hash = sha(key);
  const user = db.prepare(`SELECT ${USER_COLS} FROM api_keys k JOIN users u ON u.id = k.user_id
    WHERE k.token_hash = ? AND u.active = 1`).get(hash) as User | undefined;
  if (user) db.prepare('UPDATE api_keys SET last_used_at = ? WHERE token_hash = ?').run(new Date().toISOString(), hash);
  return user;
}
