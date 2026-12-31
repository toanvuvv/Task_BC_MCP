import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import * as auth from './auth.ts';
import type { Db } from './db.ts';
import { createMcp } from './mcp.ts';
import { body, statsQuery, taskQuery } from './schema.ts';
import { AppError, createService, type Actor, type User } from './service.ts';

declare module 'fastify' {
  interface FastifyRequest { user: User }
}
const COOKIE = 'bt_session';
const WEB_DIST = fileURLToPath(new URL('../web/dist', import.meta.url));

export async function buildApp(db: Db, o: { secureCookie?: boolean; trustProxy?: boolean } = {}) {
  const app = Fastify({ trustProxy: o.trustProxy ?? false, bodyLimit: 1024 * 1024 });
  const service = createService(db);
  // Mã một lần in ra log máy chủ: chưa có tài khoản nào thì chỉ người xem được log mới tạo được quản trị viên đầu tiên.
  const setupCode = auth.userCount(db) === 0 ? randomBytes(6).toString('hex') : null;

  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  app.decorateRequest('user', null as unknown as User);

  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send({ code: err.code, message: err.message });
    if (err instanceof z.ZodError) {
      const issue = err.issues[0];
      return reply.code(400).send({ code: 'validation', message: issue.message, field: issue.path.join('.') });
    }
    if (err.statusCode === 429) return reply.code(429).send({ code: 'rate_limited', message: 'Thử quá nhiều lần, đợi một phút rồi thử lại' });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ code: 'bad_request', message: err.message });
    console.error(`${req.method} ${req.url.split('?')[0]}`, err);
    return reply.code(500).send({ code: 'internal', message: 'Lỗi máy chủ, thử lại sau' });
  });

  const setSession = (reply: FastifyReply, token: string) =>
    reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: o.secureCookie ?? false, maxAge: 30 * 86400 });
  const limited = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  app.get('/healthz', () => ({ ok: true }));
  app.get('/api/session', (req) => ({ needs_setup: auth.userCount(db) === 0, user: auth.userBySession(db, req.cookies[COOKIE]) ?? null }));
  app.post('/api/login', limited, async (req, reply) => {
    const b = body.login.parse(req.body);
    setSession(reply, await auth.login(db, b.username.trim(), b.password));
    return { ok: true };
  });
  app.post('/api/logout', (req, reply) => {
    auth.logout(db, req.cookies[COOKIE]);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });
  app.post('/api/setup', limited, async (req, reply) => {
    const { code, ...u } = body.setup.parse(req.body);
    if (auth.userCount(db) > 0) throw new AppError(409, 'already_setup', 'Hệ thống đã có tài khoản');
    if (code.trim() !== setupCode) throw new AppError(403, 'bad_code', 'Mã cài đặt không đúng, xem trong log máy chủ');
    setSession(reply, auth.createSession(db, await auth.createUser(db, { ...u, role: 'admin' })));
    return { ok: true };
  });

  // ---------- cần đăng nhập ----------
  await app.register(async (r) => {
    r.addHook('onRequest', async (req) => {
      const user = auth.userBySession(db, req.cookies[COOKIE]);
      if (!user) throw new AppError(401, 'unauthenticated', 'Phiên đăng nhập đã hết, đăng nhập lại');
      req.user = user;
    });
    const actor = (req: FastifyRequest): Actor => ({ user: req.user, via: 'web' });
    const pid = (req: FastifyRequest) => z.coerce.number().int().positive().parse((req.params as { id: string }).id);
    const admin = (req: FastifyRequest) => {
      if (req.user.role !== 'admin') throw new AppError(403, 'forbidden', 'Chỉ quản trị viên làm được việc này');
    };
    const ok = { ok: true };

    r.get('/users', () => service.listUsers());
    r.get('/projects', () => service.listProjects());
    r.get('/projects/:id', (req) => service.getProject(pid(req)));
    r.post('/projects', (req) => service.createProject(actor(req), body.createProject.parse(req.body)));
    r.patch('/projects/:id', (req) => service.updateProject(actor(req), pid(req), body.updateProject.parse(req.body)));
    r.delete('/projects/:id', (req) => { admin(req); service.deleteProject(actor(req), pid(req)); return ok; });

    r.post('/features', (req) => service.createFeature(actor(req), body.createFeature.parse(req.body)));
    r.patch('/features/:id', (req) => service.updateFeature(actor(req), pid(req), body.updateFeature.parse(req.body)));
    r.delete('/features/:id', (req) => { admin(req); service.deleteFeature(actor(req), pid(req)); return ok; });

    r.get('/tasks', (req) => service.listTasks(taskQuery.parse(req.query)));
    r.get('/tasks/:id', (req) => service.getTask(pid(req)));
    r.post('/tasks', (req) => service.createTask(actor(req), body.createTask.parse(req.body)));
    r.patch('/tasks/:id', (req) => service.updateTask(actor(req), pid(req), body.updateTask.parse(req.body)));
    r.delete('/tasks/:id', (req) => { service.deleteTask(actor(req), pid(req)); return ok; });
    r.post('/tasks/:id/notes', (req) => service.addNote(actor(req), pid(req), body.note.parse(req.body).text));

    r.get('/stats', (req) => service.getStats(statsQuery.parse(req.query)));

    r.post('/me/password', limited, async (req, reply) => {
      const b = body.changePassword.parse(req.body);
      if (!(await auth.checkPassword(db, req.user.id, b.current))) throw new AppError(400, 'bad_password', 'Mật khẩu hiện tại không đúng');
      await auth.setPassword(db, req.user.id, b.password);
      setSession(reply, auth.createSession(db, req.user.id));
      return ok;
    });
    r.get('/me/keys', (req) => db.prepare('SELECT id, name, prefix, created_at, last_used_at FROM api_keys WHERE user_id = ? ORDER BY id DESC').all(req.user.id));
    r.post('/me/keys', (req) => ({ key: auth.createApiKey(db, req.user.id, body.apiKey.parse(req.body).name) }));
    r.delete('/me/keys/:id', (req) => { db.prepare('DELETE FROM api_keys WHERE id = ? AND user_id = ?').run(pid(req), req.user.id); return ok; });

    r.post('/users', async (req) => { admin(req); return { id: await auth.createUser(db, body.createUser.parse(req.body)) }; });
    r.patch('/users/:id', async (req) => {
      admin(req);
      const uid = pid(req);
      const b = body.updateUser.parse(req.body);
      // Quản trị viên không tự khoá hay tự hạ quyền mình, nên hệ thống luôn còn ít nhất một người quản trị.
      if (uid === req.user.id && (b.active === false || b.role === 'member')) throw new AppError(409, 'self_lock', 'Không tự khoá hoặc hạ quyền chính mình');
      if (!service.listUsers().some((u) => u.id === uid)) throw new AppError(404, 'not_found', 'Không có thành viên này');
      if (b.role) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(b.role, uid);
      if (b.role === 'admin') db.prepare('DELETE FROM manager_members WHERE member_id = ?').run(uid); // quản trị viên không nằm dưới quản lý nào
      if (b.active !== undefined) db.prepare('UPDATE users SET active = ? WHERE id = ?').run(b.active ? 1 : 0, uid);
      if (b.password) await auth.setPassword(db, uid, b.password);
      return ok;
    });
    r.put('/users/:id/team', (req) => { service.setTeam(actor(req), pid(req), body.team.parse(req.body).member_ids); return ok; });
  }, { prefix: '/api' });

  // ---------- MCP: khoá cá nhân trong header Authorization ----------
  const mcp = createMcp(service);
  app.route({
    method: ['GET', 'POST', 'DELETE'], url: '/mcp', config: { rateLimit: { max: 300, timeWindow: '1 minute' } },
    handler: async (req, reply) => {
      const key = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
      const user = auth.userByApiKey(db, key);
      if (!user) return reply.code(401).header('www-authenticate', 'Bearer').send({ code: 'unauthenticated', message: 'Khoá MCP sai hoặc đã thu hồi' });
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && k !== 'content-length') headers.set(k, v);
      const res = await mcp.fetch(
        new Request(`http://localhost${req.url}`, { method: req.method, headers, body: req.method === 'POST' ? JSON.stringify(req.body) : undefined }),
        { parsedBody: req.body, authInfo: { token: key!, clientId: String(user.id), scopes: [], extra: { user } } },
      );
      reply.code(res.status);
      res.headers.forEach((v, k) => { if (k !== 'content-length') reply.header(k, v); });
      return reply.send(res.body ?? '');
    },
  });

  if (existsSync(WEB_DIST)) await app.register(fastifyStatic, { root: WEB_DIST });
  app.setNotFoundHandler((req, reply) => {
    const isPage = req.method === 'GET' && !/^\/(api|mcp|assets)(\/|$)/.test(req.url.split('?')[0]);
    if (isPage && existsSync(WEB_DIST)) return reply.sendFile('index.html');
    return reply.code(404).send({ code: 'not_found', message: 'Không có đường dẫn này' });
  });
  app.addHook('onClose', () => mcp.close());

  return { app, service, setupCode };
}
