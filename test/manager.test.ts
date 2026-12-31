import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApiKey, createSession, createUser } from '../server/auth.ts';
import { buildApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';
import { createService, type Actor } from '../server/service.ts';

/** sep: admin. lan quản lý mai và nam. hoa quản lý mai. tu: không có quản lý. */
async function setup() {
  const db = openDb(':memory:');
  const service = createService(db);
  const names = ['sep', 'lan', 'hoa', 'mai', 'nam', 'tu'] as const;
  const id = {} as Record<(typeof names)[number], number>;
  for (const n of names) id[n] = await createUser(db, { username: n, name: n, password: 'test-pass-1', role: n === 'sep' ? 'admin' : 'member' });
  const as = (n: (typeof names)[number]): Actor => ({ user: service.listUsers().find((u) => u.id === id[n])!, via: 'web' });
  service.setTeam(as('sep'), id.lan, [id.mai, id.nam]);
  service.setTeam(as('sep'), id.hoa, [id.mai]);
  return { db, service, id, as };
}
const code = (c: string) => (e: unknown) => (e as { code: string }).code === c;
const denied = code('forbidden');

test('người làm tự chuyển xong, mở lại, đổi ưu tiên; quản lý và quản trị viên cũng được', async () => {
  const { service, id, as } = await setup();
  const t = service.createTask(as('lan'), { title: 'A', assignee_id: id.mai });
  for (const who of ['mai', 'lan', 'hoa', 'sep'] as const) {
    assert.equal(service.updateTask(as(who), t.id, { status: 'done' }).status, 'done', who);
    assert.equal(service.updateTask(as(who), t.id, { status: 'doing' }).done_at, null, who);
    const priority = id[who] % 2 ? 'high' : 'low';
    assert.equal(service.updateTask(as(who), t.id, { priority }).priority, priority, who);
  }
  assert.equal(service.createTask(as('mai'), { title: 'B', assignee_id: id.mai, status: 'done' }).status, 'done');
});

test('hạn: người có quản lý đặt được lúc tạo, sau đó chỉ quản lý và quản trị viên đổi', async () => {
  const { db, service, id, as } = await setup();
  const t = service.createTask(as('mai'), { title: 'A', assignee_id: id.mai, deadline: '2027-01-05' });
  for (const deadline of ['2027-02-01', null]) assert.throws(() => service.updateTask(as('mai'), t.id, { deadline }), denied);
  assert.throws(() => service.updateTask(as('mai'), t.id, { deadline: '2027-02-01', assignee_id: null }), denied);
  assert.equal(service.updateTask(as('mai'), t.id, { deadline: '2027-01-05', title: 'B' }).title, 'B', 'gửi lại hạn cũ không bị chặn');
  service.updateTask(as('mai'), t.id, { assignee_id: null });
  assert.throws(() => service.updateTask(as('mai'), t.id, { deadline: '2027-02-01' }), denied, 'bỏ trống người làm rồi đổi hạn');
  service.updateTask(as('mai'), t.id, { assignee_id: id.mai });
  for (const who of ['lan', 'hoa', 'sep'] as const) {
    assert.equal(service.updateTask(as(who), t.id, { deadline: `2027-03-0${id[who]}` }).deadline, `2027-03-0${id[who]}`, who);
  }
  const own = service.createTask(as('tu'), { title: 'C', assignee_id: id.tu });
  assert.equal(service.updateTask(as('tu'), own.id, { deadline: '2027-01-05' }).deadline, '2027-01-05', 'không có quản lý thì tự đổi');
  db.prepare('UPDATE users SET active = 0 WHERE id IN (?, ?)').run(id.lan, id.hoa);
  assert.equal(service.updateTask(as('mai'), t.id, { deadline: '2027-04-01' }).deadline, '2027-04-01', 'quản lý bị khoá hết thì tự đổi');
});

test('người ngoài phạm vi không sửa được gì', async () => {
  const { service, id, as } = await setup();
  const t = service.createTask(as('lan'), { title: 'A', assignee_id: id.nam });
  for (const who of ['mai', 'tu', 'hoa'] as const) {
    for (const patch of [{ title: 'x' }, { status: 'done' }, { deadline: '2027-01-05' }, { priority: 'high' }, { assignee_id: null }, { assignee_id: id[who] }] as const) {
      assert.throws(() => service.updateTask(as(who), t.id, patch), denied);
    }
  }
});

test('nhận việc chưa có người và giao việc', async () => {
  const { service, id, as } = await setup();
  const free = () => service.createTask(as('mai'), { title: 'A' }).id;
  assert.equal(service.updateTask(as('mai'), free(), { assignee_id: id.mai, status: 'done' }).assignee_id, id.mai);
  assert.throws(() => service.updateTask(as('mai'), free(), { assignee_id: id.tu }), denied, 'không giao cho người ngoài nhóm');
  assert.throws(() => service.updateTask(as('mai'), free(), { assignee_id: id.lan }), denied, 'không giao ngược cho quản lý');
  assert.throws(() => service.createTask(as('hoa'), { title: 'C', assignee_id: id.nam }), denied);
  const t = service.createTask(as('lan'), { title: 'D', assignee_id: id.nam });
  assert.equal(service.updateTask(as('lan'), t.id, { assignee_id: id.mai }).assignee_id, id.mai);
});

test('quản lý bị khoá thì hết quyền với nhóm, người làm vẫn tự làm', async () => {
  const { db, service, id, as } = await setup();
  const t = service.createTask(as('lan'), { title: 'B', assignee_id: id.nam });
  db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(id.lan);
  assert.throws(() => service.updateTask(as('lan'), t.id, { status: 'done' }), denied);
  assert.equal(service.updateTask(as('nam'), t.id, { status: 'done' }).status, 'done');
});

test('xoá task: người làm, quản lý của họ và quản trị viên', async () => {
  const { service, id, as } = await setup();
  const mk = (assignee_id: number | null) => service.createTask(as('sep'), { title: 'A', assignee_id }).id;
  const t = mk(id.nam);
  for (const who of ['tu', 'hoa', 'mai'] as const) assert.throws(() => service.as(as(who)).deleteTask(t), code('not_found'));
  service.as(as('nam')).deleteTask(t);
  service.as(as('lan')).deleteTask(mk(id.nam));
  assert.throws(() => service.as(as('lan')).deleteTask(mk(null)), code('not_found'));
  service.as(as('sep')).deleteTask(mk(null));
});

test('chọn nhóm: một cấp, chỉ quản trị viên, lọc task và thống kê theo nhóm', async () => {
  const { db, service, id, as } = await setup();
  assert.throws(() => service.setTeam(as('lan'), id.lan, [id.tu]), denied);
  assert.throws(() => service.setTeam(as('sep'), id.mai, [id.tu]), code('nested_team'));
  assert.throws(() => service.setTeam(as('sep'), id.lan, [id.hoa]), code('nested_team'));
  assert.throws(() => service.setTeam(as('sep'), id.lan, [id.sep]), code('bad_team'));
  assert.throws(() => service.setTeam(as('sep'), id.lan, [id.lan]), code('bad_team'));
  assert.deepEqual(service.listUsers().find((u) => u.id === id.mai)!.manager_ids, [id.lan, id.hoa], 'lỗi thì danh sách cũ còn nguyên');

  const p = service.createProject(as('sep'), { name: 'P' });
  for (const who of ['mai', 'nam', 'tu'] as const) service.createTask(as('sep'), { title: who, assignee_id: id[who], project_id: p.id });
  assert.equal(service.listTasks({ manager_id: id.lan }).total, 2);
  const s = service.getStats({ manager_id: id.lan });
  assert.deepEqual([s.totals.open, s.by_person.map((x) => x.user_id), s.by_project[0].total], [2, [id.mai, id.nam], 2]);
  assert.equal(service.getStats().by_project[0].total, 3);

  // lan bị khoá, nam lên làm quản lý, rồi lan được mở lại: nam không được thành hai cấp.
  const active = (v: number) => db.prepare('UPDATE users SET active = ? WHERE id = ?').run(v, id.lan);
  active(0);
  service.setTeam(as('sep'), id.nam, [id.tu]);
  active(1);
  assert.deepEqual(service.listUsers().find((u) => u.id === id.nam)!.manager_ids, []);
  service.setTeam(as('sep'), id.lan, []);
  assert.deepEqual(service.listUsers().find((u) => u.id === id.mai)!.manager_ids, [id.hoa]);
});

test('luật giống nhau qua HTTP và MCP; lên quản trị viên thì ra khỏi nhóm', async () => {
  const { db, service, id, as } = await setup();
  const { app } = await buildApp(db);
  const http = async (who: keyof typeof id, method: 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
    (await app.inject({ method, url, payload, cookies: { bt_session: createSession(db, id[who]) } })).statusCode;
  const t = service.createTask(as('lan'), { title: 'A', assignee_id: id.nam });
  assert.equal(await http('tu', 'PATCH', `/api/tasks/${t.id}`, { status: 'done' }), 404);
  assert.equal(await http('nam', 'PATCH', `/api/tasks/${t.id}`, { status: 'done' }), 200);
  service.updateTask(as('nam'), t.id, { status: 'todo' });
  assert.equal(await http('lan', 'PUT', `/api/users/${id.lan}/team`, { member_ids: [id.tu] }), 403);
  const mcp = async (who: keyof typeof id) => {
    const r = await app.inject({
      method: 'POST', url: '/mcp', payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'update_task', arguments: { task_id: t.id, status: 'done' } } },
      headers: { authorization: `Bearer ${createApiKey(db, id[who], 'k')}`, accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
    });
    return r.body;
  };
  assert.match(await mcp('tu'), /not_found/);
  assert.equal(service.getTask(t.id).status, 'todo');
  assert.doesNotMatch(await mcp('nam'), /isError/);
  assert.equal(service.getTask(t.id).status, 'done');
  assert.equal(await http('lan', 'DELETE', `/api/tasks/${t.id}`), 200);
  assert.equal(await http('sep', 'PUT', `/api/users/${id.lan}/team`, { member_ids: [id.mai, id.nam, id.tu] }), 200);
  assert.equal(await http('sep', 'PATCH', `/api/users/${id.nam}`, { role: 'admin' }), 200);
  assert.deepEqual(service.listUsers().find((u) => u.id === id.nam)!.manager_ids, []);
  await app.close();
});

test('nâng cấp DB bản 1 không mất dữ liệu', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'byscom-'));
  const path = join(dir, 'old.db');
  try {
    const old = openDb(path);
    const uid = await createUser(old, { username: 'a', name: 'A', password: 'test-pass-1', role: 'member' });
    createSession(old, uid);
    createApiKey(old, uid, 'k');
    old.exec('DROP TABLE manager_members; PRAGMA user_version = 1');
    old.close();
    const db = openDb(path);
    const n = (table: string) => (db.prepare(`SELECT count(*) n FROM ${table}`).get() as { n: number }).n;
    assert.deepEqual([n('users'), n('sessions'), n('api_keys'), n('manager_members')], [1, 1, 1, 0]);
    assert.deepEqual(createService(db).listUsers()[0].manager_ids, []);
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
