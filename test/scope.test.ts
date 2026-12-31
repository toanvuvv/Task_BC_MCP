import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApiKey, createSession, createUser } from '../server/auth.ts';
import { buildApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';

const NAMES = ['sep', 'phu', 'thanh', 'quan', 'tu'] as const;
type Name = (typeof NAMES)[number];
const code = (c: string) => (e: unknown) => (e as { code: string }).code === c;

/** sep: admin. phu quản lý thanh và quan. tu: ngoài nhóm. quan có project riêng với một task. */
async function setup() {
  const db = openDb(':memory:');
  const { app, service } = await buildApp(db);
  const id = {} as Record<Name, number>;
  for (const n of NAMES) id[n] = await createUser(db, { username: n, name: n, password: 'test-pass-1', role: n === 'sep' ? 'admin' : 'member' });
  const as = (n: Name) => service.as({ user: service.listUsers().find((u) => u.id === id[n])!, via: 'mcp' });
  as('sep').setTeam(id.phu, [id.thanh, id.quan]);
  const p = as('quan').createProject({ name: 'P quan' });
  const f = as('quan').createFeature({ project_id: p.id, name: 'F' });
  const t = as('quan').createTask({ title: 'T quan', assignee_id: id.quan, feature_id: f.id });
  return { db, app, id, as, p, f, t };
}

test('đọc: chỉ thấy việc của mình, quản lý thấy nhóm, quản trị viên thấy hết', async () => {
  const { as, id, p, t } = await setup();
  for (const who of ['thanh', 'tu'] as const) {
    const s = as(who);
    assert.throws(() => s.getTask(t.id), code('not_found'));
    assert.throws(() => s.getProject(p.id), code('not_found'));
    assert.throws(() => s.getStats({ project_id: p.id }), code('not_found'));
    assert.deepEqual([s.listTasks().total, s.listTasks({ assignee_id: id.quan }).total, s.listTasks({ manager_id: id.phu }).total, s.listProjects().length], [0, 0, 0, 0]);
    const stats = s.getStats();
    assert.deepEqual([stats.totals.open, stats.by_project.length, stats.by_person.map((x) => x.user_id)], [0, 0, [id[who]]]);
  }
  for (const who of ['quan', 'phu', 'sep'] as const) {
    assert.equal(as(who).getTask(t.id).id, t.id);
    assert.deepEqual([as(who).listTasks().total, as(who).listProjects().length, as(who).getStats().totals.open], [1, 1, 1]);
  }
  assert.deepEqual(as('thanh').listUsers().map((u) => u.id), [id.phu, id.thanh], 'mình và quản lý của mình');
  assert.deepEqual(as('phu').listUsers().map((u) => u.id), [id.phu, id.thanh, id.quan]);
  assert.equal(as('sep').listUsers().length, NAMES.length);
});

test('ghi: không đụng được việc, project, feature của người khác', async () => {
  const { as, id, p, f, t } = await setup();
  for (const who of ['thanh', 'tu'] as const) {
    const s = as(who);
    for (const run of [
      () => s.updateTask(t.id, { title: 'x' }), () => s.updateTask(t.id, { status: 'todo' }), () => s.addNote(t.id, 'x'), () => s.deleteTask(t.id),
      () => s.updateProject(p.id, { name: 'x' }), () => s.createFeature({ project_id: p.id, name: 'x' }), () => s.updateFeature(f.id, { spec: 'x' }),
      () => s.deleteProject(p.id), () => s.deleteFeature(f.id),
      () => s.createTask({ title: 'x', project_id: p.id }), () => s.createTask({ title: 'x', feature_id: f.id }),
    ]) assert.throws(run, code('not_found'));
    assert.throws(() => s.createTask({ title: 'x', assignee_id: id.quan }), code('forbidden'));
    assert.throws(() => s.createTask({ title: 'x', assignee_id: id.sep }), code('forbidden'));
    assert.throws(() => s.createProject({ name: 'x', owner_id: id.quan }), code('forbidden'));
    assert.throws(() => s.createProject({ name: 'x', owner_id: null }), code('forbidden'));
  }
  assert.equal(as('phu').updateTask(t.id, { deadline: '2027-01-05' }).deadline, '2027-01-05');
  assert.equal(as('phu').updateFeature(f.id, { spec: 's' }).spec, 's');
});

test('project chung: thấy project nhưng chỉ thấy và đếm task của mình', async () => {
  const { as, id, p, f, t } = await setup();
  const mine = as('phu').createTask({ title: 'T thanh', assignee_id: id.thanh, project_id: p.id });
  const s = as('thanh');
  assert.deepEqual([s.getProject(p.id).total, s.getProject(p.id).features[0].total, s.listTasks({ project_id: p.id }).items.map((x) => x.id)], [1, 0, [mine.id]]);
  assert.throws(() => s.getTask(t.id), code('not_found'));
  assert.throws(() => s.updateFeature(f.id, { spec: 'x' }), code('forbidden'));
  assert.equal(as('quan').getProject(p.id).total, 1, 'người phụ trách cũng chỉ thấy task của mình');
  as('phu').updateTask(mine.id, { assignee_id: id.quan });
  assert.equal(s.listProjects().length, 0, 'chuyển việc đi thì hết thấy');
});

test('task chưa giao thuộc về người tạo; không bỏ trống người làm khiến task biến mất', async () => {
  const { as, id } = await setup();
  assert.equal(as('thanh').createTask({ title: 'của mình' }).assignee_id, id.thanh, 'không nói giao ai thì là của mình');
  assert.equal(as('phu').createTask({ title: 'quản lý' }).assignee_id, null);
  const free = as('thanh').createTask({ title: 'chưa giao', assignee_id: null });
  assert.throws(() => as('quan').updateTask(free.id, { assignee_id: id.quan }), code('not_found'));
  assert.equal(as('phu').updateTask(free.id, { assignee_id: id.quan }).assignee_id, id.quan);
  const fromAdmin = as('sep').createTask({ title: 'A', assignee_id: id.quan });
  assert.throws(() => as('phu').updateTask(fromAdmin.id, { assignee_id: null }), code('forbidden'));
  assert.equal(as('sep').updateTask(fromAdmin.id, { assignee_id: null }).assignee_id, null);
});

test('tự xoá được project, feature của mình; project chung thì không', async () => {
  const { as, id, p, f, t } = await setup();
  as('phu').createTask({ title: 'T thanh', assignee_id: id.thanh, project_id: p.id });
  assert.throws(() => as('thanh').deleteFeature(f.id), code('forbidden'));
  assert.throws(() => as('thanh').deleteProject(p.id), code('forbidden'));
  as('quan').deleteFeature(f.id);
  as('quan').deleteTask(t.id);
  assert.throws(() => as('quan').deleteProject(p.id), code('project_not_empty'), 'còn task của người khác');
  const own = as('quan').createProject({ name: 'Q' });
  as('quan').deleteProject(own.id);
  assert.throws(() => as('quan').getProject(own.id), code('not_found'));
});

test('HTTP và MCP đều đi qua phạm vi', async () => {
  const { db, app, id, p, t } = await setup();
  const cookies = { bt_session: createSession(db, id.thanh) };
  const get = (url: string) => app.inject({ url, cookies });
  assert.deepEqual([(await get(`/api/tasks/${t.id}`)).statusCode, (await get(`/api/projects/${p.id}`)).statusCode], [404, 404]);
  for (const url of ['/api/tasks', '/api/projects', '/api/users', '/api/stats', `/api/tasks?assignee_id=${id.quan}`]) assert.doesNotMatch((await get(url)).body, /quan/i, url);
  const key = createApiKey(db, id.thanh, 'k');
  const call = async (name: string, args: object) => (await app.inject({
    method: 'POST', url: '/mcp', payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    headers: { authorization: `Bearer ${key}`, accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
  })).body;
  for (const [name, args] of [['get_task', { task_id: t.id }], ['get_project', { project_id: p.id }], ['update_task', { task_id: t.id, title: 'x' }], ['add_note', { task_id: t.id, text: 'x' }]] as const) assert.match(await call(name, args), /not_found/, name);
  assert.match(await call('list_tasks', { assignee: 'quan' }), /unknown_person/);
  for (const name of ['list_tasks', 'list_projects', 'get_stats']) assert.doesNotMatch(await call(name, {}), /quan"|T quan|P quan/, name);
  await app.close();
});
