import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApiKey, createUser } from '../server/auth.ts';
import { buildApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';
import { createService, type Actor } from '../server/service.ts';

async function setup(clock?: () => Date) {
  const db = openDb(':memory:');
  const a = await createUser(db, { username: 'an', name: 'Trần An', password: 'test-pass-1', role: 'admin' });
  const b = await createUser(db, { username: 'binh', name: 'Lê Đức Bình', password: 'test-pass-2', role: 'member' });
  const service = createService(db, clock);
  const [ua, ub] = [a, b].map((id) => service.listUsers().find((u) => u.id === id)!);
  return { db, service, an: { user: ua, via: 'web' } as Actor, binh: { user: ub, via: 'web' } as Actor };
}
const code = (c: string) => (e: unknown) => (e as { code: string }).code === c;

test('vòng đời task: ngày bắt đầu, ngày xong, cờ kẹt, mở lại', async () => {
  const { service, an } = await setup();
  const t = service.createTask(an, { title: 'A', blocked_reason: 'chờ' });
  assert.equal(t.started_at, null);
  const doing = service.updateTask(an, t.id, { status: 'doing' });
  assert.ok(doing.started_at);
  const done = service.updateTask(an, t.id, { status: 'done' });
  assert.ok(done.done_at);
  assert.equal(done.blocked_reason, null);
  const reopened = service.updateTask(an, t.id, { status: 'review' });
  assert.equal(reopened.done_at, null);
  assert.equal(reopened.started_at, doing.started_at);
  const before = service.getTask(t.id).history.length;
  service.updateTask(an, t.id, { status: 'review' });
  assert.equal(service.getTask(t.id).history.length, before, 'không đổi gì thì không ghi nhật ký');
});

test('feature kéo theo project; đổi project thì gỡ feature cũ; lệch thì báo lỗi', async () => {
  const { service, an } = await setup();
  const p1 = service.createProject(an, { name: 'P1' });
  const p2 = service.createProject(an, { name: 'P2' });
  const f = service.createFeature(an, { project_id: p1.id, name: 'F' });
  assert.equal(f.status, 'empty');
  const t = service.createTask(an, { title: 'A', feature_id: f.id });
  assert.equal(t.project_id, p1.id);
  assert.throws(() => service.createTask(an, { title: 'B', feature_id: f.id, project_id: p2.id }), code('feature_mismatch'));
  const moved = service.updateTask(an, t.id, { project_id: p2.id });
  assert.equal(moved.feature_id, null);
  assert.throws(() => service.deleteProject(an, p2.id), code('project_not_empty'));
  service.updateTask(an, t.id, { feature_id: f.id });
  service.updateTask(an, t.id, { status: 'done' });
  assert.equal(service.getProject(p1.id).features[0].status, 'done');
  service.deleteFeature(an, f.id);
  assert.equal(service.getTask(t.id).project_id, p1.id);
});

test('thống kê tính tuần và quá hạn theo giờ Việt Nam', async () => {
  let now = new Date('2026-12-27T16:30:00Z'); // Chủ nhật 23:30 giờ VN
  const { service, an, binh } = await setup(() => now);
  const mk = (title: string, assignee: number) => service.createTask(an, { title, assignee_id: assignee, status: 'doing' });
  const t1 = mk('A', an.user.id);
  const t2 = mk('B', binh.user.id);
  service.createTask(an, { title: 'C', deadline: '2026-12-27' });
  assert.equal(service.getStats().totals.overdue, 0);
  service.updateTask(an, t1.id, { status: 'done' });
  now = new Date('2026-12-27T17:30:00Z'); // Thứ hai 00:30 giờ VN, vẫn là Chủ nhật theo UTC
  service.updateTask(an, t2.id, { status: 'done' });
  const s = service.getStats({ weeks: 2 });
  assert.deepEqual(s.by_week, [{ start: '2026-12-21', end: '2026-12-27', done: 1 }, { start: '2026-12-28', end: '2027-01-03', done: 1 }]);
  assert.equal(s.totals.overdue, 1);
  assert.equal(s.by_person.find((p) => p.user_id === binh.user.id)!.done, 1);
  assert.equal(s.by_person.reduce((n, p) => n + p.done, 0), s.totals.done);
});

test('HTTP: đăng nhập, phân quyền, khoá người dùng, cài đặt lần đầu', async () => {
  const { db } = await setup();
  const { app } = await buildApp(db);
  const login = async (username: string, password: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/login', payload: { username, password } });
    return { status: r.statusCode, cookies: { bt_session: r.cookies[0]?.value ?? '' } };
  };
  assert.equal((await app.inject('/api/tasks')).statusCode, 401);
  assert.equal((await login('an', 'sai-mat-khau')).status, 401);
  const an = await login('an', 'test-pass-1');
  const binh = await login('binh', 'test-pass-2');
  const users = (await app.inject({ url: '/api/users', cookies: an.cookies })).json();
  assert.ok(!('password_hash' in users[0]));
  const newUser = { username: 'x1', name: 'X', password: 'test-pass-3' };
  assert.equal((await app.inject({ method: 'POST', url: '/api/users', cookies: binh.cookies, payload: newUser })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/api/users', cookies: an.cookies, payload: newUser })).statusCode, 200);
  const { id: taskId } = (await app.inject({ method: 'POST', url: '/api/tasks', cookies: binh.cookies, payload: { title: 'T' } })).json();
  const del = async (who: typeof an, path = `/api/tasks/${taskId}`) => (await app.inject({ method: 'DELETE', url: path, cookies: who.cookies })).statusCode;
  assert.deepEqual([await del(binh, '/api/features/1'), await del(binh, '/api/projects/1')], [404, 404]);
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/tasks/${taskId}`, cookies: binh.cookies, payload: { status: 'doing' } })).statusCode, 200);
  assert.equal(await del(an), 200);
  assert.equal((await app.inject({ method: 'PATCH', url: '/api/users/2', cookies: binh.cookies, payload: { role: 'admin' } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'PATCH', url: '/api/users/1', cookies: an.cookies, payload: { active: false } })).statusCode, 409);
  assert.equal((await app.inject({ method: 'PATCH', url: '/api/users/2', cookies: an.cookies, payload: { active: false } })).statusCode, 200);
  assert.equal((await app.inject({ url: '/api/tasks', cookies: binh.cookies })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/tasks', cookies: an.cookies, payload: { title: ' ' } })).statusCode, 400);
  await app.close();

  const fresh = await buildApp(openDb(':memory:'));
  const first = { username: 'boss', name: 'Boss', password: 'test-pass-4' };
  assert.equal((await fresh.app.inject({ method: 'POST', url: '/api/setup', payload: { ...first, code: 'sai' } })).statusCode, 403);
  assert.equal((await fresh.app.inject({ method: 'POST', url: '/api/setup', payload: { ...first, code: fresh.setupCode } })).statusCode, 200);
  assert.equal((await fresh.app.inject({ method: 'POST', url: '/api/setup', payload: { ...first, username: 'b2', code: fresh.setupCode } })).statusCode, 409);
  await fresh.app.close();
});

test('MCP: bắt tay, liệt kê tool, ghi thay chủ khoá, lỗi đọc được', async () => {
  const { db, service, binh } = await setup();
  const key = createApiKey(db, binh.user.id, 'test');
  const { app } = await buildApp(db);
  const rpc = async (method: string, params: object, auth = `Bearer ${key}`) => {
    const r = await app.inject({
      method: 'POST', url: '/mcp', payload: { jsonrpc: '2.0', id: 1, method, params },
      headers: { authorization: auth, accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
    });
    if (r.statusCode !== 200) return { status: r.statusCode, result: undefined as any };
    const data = r.headers['content-type']?.toString().includes('event-stream') ? r.body.split('\n').find((l) => l.startsWith('data: {'))!.slice(6) : r.body;
    return { status: 200, result: JSON.parse(data).result };
  };
  const call = async (name: string, args: object) => {
    const { result } = await rpc('tools/call', { name, arguments: args });
    return { error: !!result.isError, text: result.content[0].text as string };
  };
  assert.equal((await rpc('tools/list', {}, 'Bearer bt_sai')).status, 401);
  const init = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(init.result.serverInfo.name, 'byscom-task');
  assert.equal((await rpc('tools/list', {})).result.tools.length, 10);

  const made = JSON.parse((await call('create_task', { title: 'Từ AI', assignee: 'me', status: 'doing' })).text);
  assert.equal(made.assignee, 'Lê Đức Bình');
  const [event] = service.getTask(made.id).history;
  assert.deepEqual([event.user_id, event.via], [binh.user.id, 'mcp']);
  assert.equal(JSON.parse((await call('update_task', { task_id: made.id, status: 'done' })).text).status, 'done');
  assert.equal(service.getTask(made.id).assignee_id, binh.user.id, 'không truyền assignee thì giữ người cũ');
  assert.equal(JSON.parse((await call('list_tasks', { assignee: 'binh' })).text).total, 1);
  assert.equal(JSON.parse((await call('get_stats', {})).text).totals.done, 1);
  const bad = await call('create_task', { title: 'X', assignee: 'khong co' });
  assert.ok(bad.error && bad.text.includes('Lê Đức Bình (binh)') && !bad.text.includes('Trần An'), 'không lộ tên người ngoài phạm vi');
  assert.ok((await call('create_task', { title: 'X', la: 1 })).error, 'trường lạ bị từ chối');
  await app.close();
});

test('project mới: người tạo là người phụ trách, trừ khi chọn người khác hoặc cố ý để trống', async () => {
  const { service, an, binh } = await setup();
  assert.equal(service.createProject(binh, { name: 'A' }).owner_id, binh.user.id);
  assert.equal(service.createProject({ ...binh, via: 'mcp' }, { name: 'B', owner_id: an.user.id }).owner_id, an.user.id);
  assert.equal(service.createProject(binh, { name: 'C', owner_id: null }).owner_id, null);
});
