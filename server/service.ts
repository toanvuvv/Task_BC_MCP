// Toàn bộ luật nghiệp vụ. REST (web) và MCP (AI) đều gọi vào đây, không nơi nào tự viết SQL ghi riêng.
import { tx, type Db } from './db.ts';
import { inScope, taskChangeError } from './permissions.ts';

export const TASK_STATUSES = ['todo', 'doing', 'review', 'done'] as const;
export const PRIORITIES = ['low', 'normal', 'high'] as const;
export const PROJECT_STATUSES = ['active', 'paused', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export type FeatureStatus = 'empty' | 'todo' | 'doing' | 'done';

export interface User { id: number; username: string; name: string; role: 'admin' | 'member'; active: number }
/** manager_ids chỉ gồm quản lý đang hoạt động: quản lý bị khoá thì task không phải chờ họ duyệt. */
export interface Member extends User { manager_ids: number[] }
export interface Actor { user: User; via: 'web' | 'mcp' }

export interface Task {
  id: number; title: string; description: string;
  project_id: number | null; project_name: string | null;
  feature_id: number | null; feature_name: string | null;
  assignee_id: number | null; assignee_name: string | null;
  status: TaskStatus; priority: Priority; blocked_reason: string | null;
  deadline: string | null; started_at: string | null; done_at: string | null;
  created_at: string; updated_at: string; overdue: boolean;
}
export interface Progress { total: number; done: number; overdue: number; blocked: number }
export interface Project extends Progress {
  id: number; name: string; description: string; status: ProjectStatus;
  owner_id: number | null; owner_name: string | null; deadline: string | null; created_at: string; feature_count: number;
}
export interface Feature extends Progress {
  id: number; project_id: number; name: string; spec: string; status: FeatureStatus; updated_at: string;
}
export interface TaskInput {
  title?: string; description?: string; project_id?: number | null; feature_id?: number | null; assignee_id?: number | null;
  status?: TaskStatus; priority?: Priority; blocked_reason?: string | null; deadline?: string | null;
}
export interface ProjectInput { name?: string; description?: string; status?: ProjectStatus; owner_id?: number | null; deadline?: string | null }
export interface TaskFilter {
  project_id?: number; feature_id?: number; assignee_id?: number; manager_id?: number; status?: TaskStatus[]; overdue?: boolean; blocked?: boolean;
  search?: string; done_since?: string; limit?: number; offset?: number;
  /** Chỉ lấy task người này được xem. */
  viewer?: User;
}

export class AppError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const notFound = (what: string, id: number) => new AppError(404, 'not_found', `Không có ${what} #${id}`);

// Mọi phép "hôm nay", "tuần này" tính theo giờ Việt Nam, không theo giờ của máy chủ.
const TZ_MS = 7 * 3600e3;
export const localDay = (d: Date) => new Date(d.getTime() + TZ_MS).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
const mondayOf = (day: string) => addDays(day, -((new Date(day).getUTCDay() + 6) % 7));

const TASK_SELECT = `
  SELECT t.id, t.title, t.description, t.project_id, p.name project_name, t.feature_id, f.name feature_name,
    t.assignee_id, u.name assignee_name, t.status, t.priority, t.blocked_reason, t.deadline,
    t.started_at, t.done_at, t.created_at, t.updated_at
  FROM tasks t LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN features f ON f.id = t.feature_id
    LEFT JOIN users u ON u.id = t.assignee_id`;

const PROGRESS = `count(t.id) total, coalesce(sum(t.status = 'done'),0) done,
  coalesce(sum(t.status <> 'done' AND t.deadline < :today),0) overdue,
  coalesce(sum(t.status <> 'done' AND t.blocked_reason IS NOT NULL),0) blocked`;

// Điều kiện SQL cho phạm vi của người xem, cùng luật với inScope. Task chưa giao thì thuộc về người tạo.
const mine = (v: User) => `(SELECT ${Number(v.id)} UNION SELECT member_id FROM manager_members WHERE manager_id = ${Number(v.id)})`;
const seesTask = (v?: User) => (!v || v.role === 'admin' ? '1' : `(t.assignee_id IN ${mine(v)} OR (t.assignee_id IS NULL AND t.created_by IN ${mine(v)}))`);
// Project: mình (hoặc nhóm mình) phụ trách, hoặc có task mình được xem.
const seesProject = (v?: User) => (!v || v.role === 'admin' ? '1' : `(p.owner_id IN ${mine(v)} OR t.id IS NOT NULL)`);

export function createService(db: Db, now: () => Date = () => new Date()) {
  const today = () => localDay(now());
  const stamp = () => now().toISOString();

  function log(actor: Actor, entity: string, id: number, label: string, action: string, changes: object = {}) {
    db.prepare('INSERT INTO events (entity, entity_id, label, user_id, via, action, changes, at) VALUES (?,?,?,?,?,?,?,?)')
      .run(entity, id, label, actor.user.id, actor.via, action, JSON.stringify(changes), stamp());
  }

  function listUsers(): Member[] {
    const links = db.prepare('SELECT m.manager_id, m.member_id FROM manager_members m JOIN users u ON u.id = m.manager_id WHERE u.active = 1 ORDER BY m.manager_id')
      .all() as unknown as { manager_id: number; member_id: number }[];
    const users = db.prepare('SELECT id, username, name, role, active FROM users ORDER BY active DESC, id').all() as unknown as User[];
    return users.map((u) => ({ ...u, manager_ids: links.filter((l) => l.member_id === u.id).map((l) => l.manager_id) }));
  }
  const managersOf = (id: number) =>
    (db.prepare('SELECT m.manager_id id FROM manager_members m JOIN users u ON u.id = m.manager_id WHERE m.member_id = ? AND u.active = 1')
      .all(id) as unknown as { id: number }[]).map((r) => r.id);

  /** Thay toàn bộ danh sách người mà một quản lý phụ trách; danh sách rỗng là thôi làm quản lý. */
  function setTeam(actor: Actor, managerId: number, memberIds: number[]) {
    if (actor.user.role !== 'admin') throw new AppError(403, 'forbidden', 'Chỉ quản trị viên chọn được ai quản lý ai');
    const users = listUsers();
    const manager = users.find((u) => u.id === managerId && u.active);
    if (!manager) throw notFound('thành viên', managerId);
    const ids = [...new Set(memberIds)];
    if (ids.length && manager.manager_ids.length) throw new AppError(409, 'nested_team', `${manager.name} đang có quản lý, nên không làm quản lý của người khác được`);
    for (const id of ids) {
      const u = users.find((x) => x.id === id);
      if (!u) throw notFound('thành viên', id);
      if (id === managerId) throw new AppError(400, 'bad_team', 'Không tự quản lý chính mình');
      if (u.role === 'admin') throw new AppError(409, 'bad_team', `${u.name} là quản trị viên, không đặt dưới quản lý được`);
      if (db.prepare('SELECT 1 FROM manager_members WHERE manager_id = ?').get(id)) throw new AppError(409, 'nested_team', `${u.name} đang là quản lý, không đặt dưới quản lý khác được`);
    }
    tx(db, () => {
      // Liên kết còn sót với quản lý đã bị khoá: bỏ đi, để mở khoá lại không thành hai cấp.
      if (ids.length) db.prepare('DELETE FROM manager_members WHERE member_id = ?').run(managerId);
      db.prepare('DELETE FROM manager_members WHERE manager_id = ?').run(managerId);
      for (const id of ids) db.prepare('INSERT INTO manager_members (manager_id, member_id) VALUES (?,?)').run(managerId, id);
    });
  }
  function checkTaskChange(actor: Actor, cur: Task | null, patch: TaskInput) {
    const reason = taskChangeError(actor.user, managersOf, cur, patch);
    if (reason) throw new AppError(403, 'forbidden', reason);
  }

  // ---------- project ----------
  /** Có viewer thì chỉ gồm project người đó được xem, và tiến độ chỉ đếm task họ được xem. */
  function listProjects(viewer?: User): Project[] {
    return db.prepare(`SELECT p.*, u.name owner_name, ${PROGRESS},
        (SELECT count(*) FROM features f WHERE f.project_id = p.id) feature_count
      FROM projects p LEFT JOIN users u ON u.id = p.owner_id LEFT JOIN tasks t ON t.project_id = p.id AND ${seesTask(viewer)}
      WHERE ${seesProject(viewer)} GROUP BY p.id ORDER BY p.status = 'done', p.status = 'paused', p.id DESC`).all({ today: today() }) as unknown as Project[];
  }
  function getProject(id: number, viewer?: User): Project & { features: Feature[] } {
    const project = listProjects(viewer).find((p) => p.id === id);
    if (!project) throw notFound('project', id);
    const rows = db.prepare(`SELECT f.*, ${PROGRESS}, coalesce(sum(t.status IN ('doing','review')),0) moving
      FROM features f LEFT JOIN tasks t ON t.feature_id = f.id AND ${seesTask(viewer)} WHERE f.project_id = :id GROUP BY f.id ORDER BY f.id`)
      .all({ today: today(), id }) as unknown as (Omit<Feature, 'status'> & { moving: number })[];
    // Trạng thái feature suy từ task, không nhập tay: hai nguồn cùng nói về tiến độ thì sớm muộn cũng lệch.
    const features = rows.map(({ moving, ...f }): Feature => ({
      ...f,
      status: !f.total ? 'empty' : f.done === f.total ? 'done' : moving || f.done ? 'doing' : 'todo',
    }));
    return { ...project, features };
  }
  function checkUser(id: number | null | undefined) {
    if (id == null) return;
    if (!db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1').get(id)) throw notFound('thành viên', id);
  }
  /** Không nói ai phụ trách thì là người tạo; null là cố ý để trống. */
  function createProject(actor: Actor, input: ProjectInput & { name: string }) {
    const owner = input.owner_id === undefined ? actor.user.id : input.owner_id;
    checkUser(owner);
    return tx(db, () => {
      const r = db.prepare('INSERT INTO projects (name, description, status, owner_id, deadline, created_at) VALUES (?,?,?,?,?,?)')
        .run(input.name, input.description ?? '', input.status ?? 'active', owner, input.deadline ?? null, stamp());
      const id = Number(r.lastInsertRowid);
      log(actor, 'project', id, input.name, 'create');
      return getProject(id);
    });
  }
  function updateProject(actor: Actor, id: number, input: ProjectInput) {
    const cur = getProject(id);
    if (input.owner_id !== cur.owner_id) checkUser(input.owner_id);
    return tx(db, () => {
      const changes = applyUpdate('projects', id, cur, input, ['name', 'description', 'status', 'owner_id', 'deadline']);
      if (Object.keys(changes).length) log(actor, 'project', id, input.name ?? cur.name, 'update', changes);
      return getProject(id);
    });
  }
  function deleteProject(actor: Actor, id: number) {
    const cur = getProject(id);
    if (cur.total) throw new AppError(409, 'project_not_empty', `Project còn ${cur.total} task. Chuyển sang "Đã xong" thay vì xoá.`);
    tx(db, () => {
      db.prepare('DELETE FROM projects WHERE id = ?').run(id);
      log(actor, 'project', id, cur.name, 'delete');
    });
  }

  // ---------- feature ----------
  function rawFeature(id: number) {
    const f = db.prepare('SELECT id, project_id, name, spec FROM features WHERE id = ?').get(id) as
      { id: number; project_id: number; name: string; spec: string } | undefined;
    if (!f) throw notFound('feature', id);
    return f;
  }
  const getFeature = (id: number) => getProject(rawFeature(id).project_id).features.find((f) => f.id === id)!;
  function createFeature(actor: Actor, input: { project_id: number; name: string; spec?: string }) {
    getProject(input.project_id);
    return tx(db, () => {
      const r = db.prepare('INSERT INTO features (project_id, name, spec, created_at, updated_at) VALUES (?,?,?,?,?)')
        .run(input.project_id, input.name, input.spec ?? '', stamp(), stamp());
      const id = Number(r.lastInsertRowid);
      log(actor, 'feature', id, input.name, 'create');
      return getFeature(id);
    });
  }
  function updateFeature(actor: Actor, id: number, input: { name?: string; spec?: string }) {
    const cur = rawFeature(id);
    return tx(db, () => {
      const changes = applyUpdate('features', id, cur, input, ['name', 'spec']);
      if (Object.keys(changes).length) {
        db.prepare('UPDATE features SET updated_at = ? WHERE id = ?').run(stamp(), id);
        log(actor, 'feature', id, input.name ?? cur.name, 'update', changes);
      }
      return getFeature(id);
    });
  }
  function deleteFeature(actor: Actor, id: number) {
    const cur = rawFeature(id);
    tx(db, () => {
      db.prepare('DELETE FROM features WHERE id = ?').run(id); // task của nó ở lại project (ON DELETE SET NULL)
      log(actor, 'feature', id, cur.name, 'delete', { spec: [cur.spec, null] });
    });
  }

  // ---------- task ----------
  const withOverdue = (rows: unknown[]) =>
    (rows as Task[]).map((t) => ({ ...t, overdue: t.status !== 'done' && !!t.deadline && t.deadline < today() }));

  function listTasks(f: TaskFilter = {}): { items: Task[]; total: number } {
    const where: string[] = [];
    const args: (string | number)[] = [];
    const add = (sql: string, ...a: (string | number)[]) => { where.push(sql); args.push(...a); };
    if (f.viewer) add(seesTask(f.viewer));
    if (f.project_id !== undefined) add('t.project_id = ?', f.project_id);
    if (f.feature_id !== undefined) add('t.feature_id = ?', f.feature_id);
    if (f.assignee_id !== undefined) add('t.assignee_id = ?', f.assignee_id);
    if (f.manager_id !== undefined) add('t.assignee_id IN (SELECT member_id FROM manager_members WHERE manager_id = ?)', f.manager_id);
    if (f.status?.length) add(`t.status IN (${f.status.map(() => '?').join(',')})`, ...f.status);
    if (f.overdue) add(`t.status <> 'done' AND t.deadline < ?`, today());
    if (f.blocked) add(`t.status <> 'done' AND t.blocked_reason IS NOT NULL`);
    if (f.search) add(`t.title LIKE ? ESCAPE '\\'`, `%${f.search.replace(/[\\%_]/g, '\\$&')}%`);
    // Task đang mở luôn lấy; mốc này chỉ cắt bớt task đã xong từ lâu.
    if (f.done_since) add(`(t.status <> 'done' OR t.done_at >= ?)`, new Date(Date.parse(f.done_since) - TZ_MS).toISOString());
    const sql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
    const { n } = db.prepare(`SELECT count(*) n FROM tasks t${sql}`).get(...args) as { n: number };
    const items = db.prepare(`${TASK_SELECT}${sql} ORDER BY t.status = 'done', t.done_at DESC,
      CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, t.deadline IS NULL, t.deadline, t.id DESC LIMIT ? OFFSET ?`)
      .all(...args, f.limit ?? 1000, f.offset ?? 0);
    return { items: withOverdue(items), total: n };
  }
  function taskRow(id: number): Task {
    const [t] = withOverdue(db.prepare(`${TASK_SELECT} WHERE t.id = ?`).all(id));
    if (!t) throw notFound('task', id);
    return t;
  }
  function getTask(id: number) {
    const notes = db.prepare(`SELECT n.id, n.text, n.via, n.at, n.user_id, u.name user_name FROM notes n JOIN users u ON u.id = n.user_id
      WHERE n.task_id = ? ORDER BY n.id`).all(id) as unknown as { id: number; text: string; via: string; at: string; user_id: number; user_name: string }[];
    return { ...taskRow(id), notes, history: listEvents({ entity: 'task', entity_id: id, limit: 50 }) };
  }

  /** Feature quyết định project; chỉ đổi project thì feature cũ (thuộc project khác) bị gỡ. */
  function placeTask(input: TaskInput, cur?: Task): TaskInput {
    const out = { ...input };
    if (out.feature_id != null) {
      const { project_id } = rawFeature(out.feature_id);
      if (out.project_id !== undefined && out.project_id !== project_id) {
        throw new AppError(400, 'feature_mismatch', `Feature #${out.feature_id} không thuộc project #${out.project_id}`);
      }
      out.project_id = project_id;
    } else if (out.project_id !== undefined) {
      if (out.project_id !== null) getProject(out.project_id);
      if (cur && out.project_id !== cur.project_id) out.feature_id = null;
    }
    return out;
  }

  function createTask(actor: Actor, input: TaskInput & { title: string }) {
    const t = placeTask(input);
    checkUser(t.assignee_id);
    checkTaskChange(actor, null, t);
    const status = t.status ?? 'todo';
    const at = stamp();
    return tx(db, () => {
      const r = db.prepare(`INSERT INTO tasks (title, description, project_id, feature_id, assignee_id, status, priority, blocked_reason,
        deadline, started_at, done_at, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(input.title, t.description ?? '', t.project_id ?? null, t.feature_id ?? null, t.assignee_id ?? null, status,
          t.priority ?? 'normal', status === 'done' ? null : t.blocked_reason || null, t.deadline ?? null,
          status === 'doing' || status === 'review' ? at : null, status === 'done' ? at : null, actor.user.id, at, at);
      const id = Number(r.lastInsertRowid);
      log(actor, 'task', id, input.title, 'create', { status: [null, status] });
      return taskRow(id);
    });
  }

  function updateTask(actor: Actor, id: number, input: TaskInput) {
    const cur = taskRow(id);
    const next: TaskInput & { started_at?: string; done_at?: string | null } = placeTask(input, cur);
    if (next.assignee_id !== cur.assignee_id) checkUser(next.assignee_id);
    checkTaskChange(actor, cur, next);
    if (next.blocked_reason !== undefined) next.blocked_reason = next.blocked_reason || null;
    if (next.status && next.status !== cur.status) {
      if (next.status === 'done') {
        next.done_at = stamp();
        next.blocked_reason = null;
      } else {
        if (cur.done_at) next.done_at = null;
        if (next.status !== 'todo' && !cur.started_at) next.started_at = stamp();
      }
    }
    return tx(db, () => {
      const changes = applyUpdate('tasks', id, cur, next, ['title', 'description', 'project_id', 'feature_id', 'assignee_id',
        'status', 'priority', 'blocked_reason', 'deadline', 'started_at', 'done_at']);
      delete changes.started_at;
      delete changes.done_at;
      if (Object.keys(changes).length) {
        db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(stamp(), id);
        log(actor, 'task', id, next.title ?? cur.title, 'update', changes);
      }
      return taskRow(id);
    });
  }
  function deleteTask(actor: Actor, id: number) {
    const cur = taskRow(id);
    tx(db, () => {
      db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
      log(actor, 'task', id, cur.title, 'delete');
    });
  }
  function addNote(actor: Actor, taskId: number, text: string) {
    const task = taskRow(taskId);
    return tx(db, () => {
      db.prepare('INSERT INTO notes (task_id, user_id, via, text, at) VALUES (?,?,?,?,?)').run(taskId, actor.user.id, actor.via, text, stamp());
      log(actor, 'task', taskId, task.title, 'note');
      return getTask(taskId);
    });
  }

  /** Ghi các cột thật sự đổi, trả về { cột: [cũ, mới] } để đưa vào nhật ký. */
  function applyUpdate(table: 'tasks' | 'projects' | 'features', id: number, cur: object, input: object, cols: string[]) {
    const changes: Record<string, [unknown, unknown]> = {};
    for (const c of cols) {
      const v = (input as Record<string, unknown>)[c];
      const old = (cur as Record<string, unknown>)[c];
      if (v !== undefined && v !== old) changes[c] = [old, v];
    }
    const keys = Object.keys(changes);
    if (keys.length) {
      db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
        .run(...keys.map((k) => changes[k][1] as string | number | null), id);
    }
    return changes;
  }

  function listEvents(o: { entity?: string; entity_id?: number; limit?: number }) {
    const byEntity = o.entity !== undefined && o.entity_id !== undefined;
    const rows = db.prepare(`SELECT e.id, e.entity, e.entity_id, e.label, e.user_id, u.name user_name, e.via, e.action, e.changes, e.at
      FROM events e JOIN users u ON u.id = e.user_id ${byEntity ? 'WHERE e.entity = ? AND e.entity_id = ?' : ''} ORDER BY e.id DESC LIMIT ?`)
      .all(...(byEntity ? [o.entity!, o.entity_id!] : []), o.limit ?? 20) as unknown as
      { id: number; entity: string; entity_id: number; label: string; user_id: number; user_name: string; via: string; action: string; changes: string; at: string }[];
    return rows.map((e) => ({ ...e, changes: JSON.parse(e.changes) as Record<string, [unknown, unknown]> }));
  }

  // ---------- thống kê: dashboard và tool get_stats dùng chung hàm này ----------
  function getStats({ weeks = 8, project_id, manager_id, viewer }: { weeks?: number; project_id?: number; manager_id?: number; viewer?: User } = {}) {
    if (project_id !== undefined) getProject(project_id, viewer);
    const day = today();
    const thisMonday = mondayOf(day);
    const from = addDays(thisMonday, -7 * (weeks - 1));
    const all = listTasks({ project_id, manager_id, viewer, limit: 1e6 }).items;
    const open = all.filter((t) => t.status !== 'done');
    const doneDay = (t: Task) => localDay(new Date(t.done_at!));
    const done = all.filter((t) => t.status === 'done' && doneDay(t) >= from);
    const count = (list: Task[], s: TaskStatus) => list.filter((t) => t.status === s).length;

    const by_week = Array.from({ length: weeks }, (_, i) => {
      const start = addDays(from, 7 * i);
      const end = addDays(start, 6);
      return { start, end, done: done.filter((t) => doneDay(t) >= start && doneDay(t) <= end).length };
    });
    const cycle = done.filter((t) => t.started_at).map((t) => (Date.parse(t.done_at!) - Date.parse(t.started_at!)) / 864e5).sort((a, b) => a - b);
    const mid = Math.floor(cycle.length / 2);
    const median = !cycle.length ? null : cycle.length % 2 ? cycle[mid] : (cycle[mid - 1] + cycle[mid]) / 2;

    const person = (id: number | null, name: string) => {
      const mine = open.filter((t) => t.assignee_id === id);
      return {
        user_id: id, name, done: done.filter((t) => t.assignee_id === id).length,
        todo: count(mine, 'todo'), doing: count(mine, 'doing'), review: count(mine, 'review'),
        overdue: mine.filter((t) => t.overdue).length, blocked: mine.filter((t) => t.blocked_reason).length,
      };
    };
    const people = listUsers().filter((u) => !viewer || inScope(viewer, managersOf, u.id)).filter((u) => manager_id === undefined || u.manager_ids.includes(manager_id)).map((u) => ({ active: u.active, ...person(u.id, u.name) }))
      .filter((p) => p.active || p.done || p.todo || p.doing || p.review).map(({ active: _, ...p }) => p);
    const nobody = person(null, 'Chưa giao');
    if (nobody.done || nobody.todo || nobody.doing || nobody.review) people.push(nobody);

    return {
      today: day, from, weeks, project_id: project_id ?? null, manager_id: manager_id ?? null,
      totals: {
        done: done.length, open: open.length, todo: count(open, 'todo'), doing: count(open, 'doing'), review: count(open, 'review'),
        overdue: open.filter((t) => t.overdue).length, blocked: open.filter((t) => t.blocked_reason).length,
        done_this_week: by_week[weeks - 1].done, done_last_week: weeks > 1 ? by_week[weeks - 2].done : null,
        median_days_to_finish: median === null ? null : Math.round(median * 10) / 10,
      },
      by_week, by_person: people,
      by_project: listProjects(viewer).filter((p) => (project_id === undefined ? p.status !== 'done' : p.id === project_id))
        .map((p) => {
          // Đếm từ danh sách đã lọc, để khi xem theo nhóm thì tiến độ chỉ tính task của nhóm.
          const tasks = all.filter((t) => t.project_id === p.id);
          return {
            project_id: p.id, name: p.name, status: p.status, deadline: p.deadline, total: tasks.length, done: count(tasks, 'done'),
            overdue: tasks.filter((t) => t.overdue).length, blocked: tasks.filter((t) => t.status !== 'done' && t.blocked_reason).length,
          };
        }).filter((p) => manager_id === undefined || p.total),
      attention: open.filter((t) => t.overdue || t.blocked_reason)
        .sort((a, b) => (a.deadline ?? '9').localeCompare(b.deadline ?? '9')).slice(0, 20)
        .map((t) => ({ id: t.id, title: t.title, assignee_id: t.assignee_id, assignee_name: t.assignee_name, project_id: t.project_id,
          project_name: t.project_name, deadline: t.deadline, overdue: t.overdue, blocked_reason: t.blocked_reason })),
    };
  }

  /**
   * Cửa duy nhất cho REST và MCP: mọi lệnh đọc, ghi bị giới hạn trong phạm vi của actor.
   * Thứ ngoài phạm vi trả về not_found như không tồn tại, để không lộ là có.
   */
  function as(actor: Actor) {
    const viewer = actor.user;
    const owns = (userId: number | null | undefined) => viewer.role === 'admin' || (userId != null && inScope(viewer, managersOf, userId));
    const seeTask = (id: number) => {
      if (!db.prepare(`SELECT 1 FROM tasks t WHERE t.id = ? AND ${seesTask(viewer)}`).get(id)) throw notFound('task', id);
    };
    const seeFeature = (id: number) => {
      const f = rawFeature(id);
      if (!listProjects(viewer).some((p) => p.id === f.project_id)) throw notFound('feature', id);
      return f;
    };
    const editProject = (id: number) => {
      if (!owns(getProject(id, viewer).owner_id)) throw new AppError(403, 'forbidden', 'Chỉ người phụ trách project, quản lý của họ hoặc quản trị viên sửa, xoá được project và feature');
    };
    const checkOwner = (id: number | null | undefined) => {
      if (id !== undefined && !owns(id)) throw new AppError(403, 'forbidden', 'Người phụ trách phải là bạn hoặc người trong nhóm bạn quản lý');
    };
    /** Không cho gắn task vào project, feature mà người gọi không thấy. */
    const checkPlace = (t: TaskInput) => {
      if (t.feature_id != null) seeFeature(t.feature_id);
      if (t.project_id != null) getProject(t.project_id, viewer);
    };
    return {
      /** Người trong phạm vi, kèm quản lý của họ để biết ai duyệt. */
      listUsers() {
        const users = listUsers();
        const scope = users.filter((u) => owns(u.id));
        const ids = new Set(scope.flatMap((u) => [u.id, ...u.manager_ids]));
        return users.filter((u) => ids.has(u.id));
      },
      setTeam: (managerId: number, memberIds: number[]) => setTeam(actor, managerId, memberIds),
      listProjects: () => listProjects(viewer),
      getProject: (id: number) => getProject(id, viewer),
      createProject(input: ProjectInput & { name: string }) { checkOwner(input.owner_id); return getProject(createProject(actor, input).id, viewer); },
      updateProject(id: number, input: ProjectInput) { editProject(id); checkOwner(input.owner_id); updateProject(actor, id, input); return getProject(id, viewer); },
      deleteProject(id: number) { editProject(id); deleteProject(actor, id); },
      createFeature(input: { project_id: number; name: string; spec?: string }) { editProject(input.project_id); return createFeature(actor, input); },
      updateFeature(id: number, input: { name?: string; spec?: string }) {
        const { project_id } = seeFeature(id);
        editProject(project_id);
        updateFeature(actor, id, input);
        return getProject(project_id, viewer).features.find((f) => f.id === id)!;
      },
      deleteFeature(id: number) { editProject(seeFeature(id).project_id); deleteFeature(actor, id); },
      listTasks: (f: Omit<TaskFilter, 'viewer'> = {}) => listTasks({ ...f, viewer }),
      getTask(id: number) { seeTask(id); return getTask(id); },
      createTask(input: TaskInput & { title: string }) {
        checkPlace(input);
        // Thành viên không quản lý ai thì chỉ có việc của mình: không nói giao cho ai là của chính họ.
        const solo = viewer.role !== 'admin' && !db.prepare('SELECT 1 FROM manager_members WHERE manager_id = ?').get(viewer.id);
        return createTask(actor, solo && input.assignee_id === undefined ? { ...input, assignee_id: viewer.id } : input);
      },
      updateTask(id: number, input: TaskInput) {
        seeTask(id);
        checkPlace(input);
        if (input.assignee_id === null && taskRow(id).assignee_id !== null) {
          // Task chưa giao thuộc về người tạo; bỏ người làm ở task người khác tạo thì chính mình cũng mất dấu nó.
          const { created_by } = db.prepare('SELECT created_by FROM tasks WHERE id = ?').get(id) as { created_by: number };
          if (!owns(created_by)) throw new AppError(403, 'forbidden', 'Task này do người ngoài nhóm tạo, hãy chuyển thẳng cho người khác thay vì bỏ trống người làm');
        }
        return updateTask(actor, id, input);
      },
      /** Thấy được task nghĩa là nó trong phạm vi của mình, nên xoá được. */
      deleteTask(id: number) { seeTask(id); deleteTask(actor, id); },
      addNote(id: number, text: string) { seeTask(id); return addNote(actor, id, text); },
      getStats: (o: { weeks?: number; project_id?: number; manager_id?: number } = {}) => getStats({ ...o, viewer }),
    };
  }

  return {
    as, listUsers, setTeam, listProjects, getProject, createProject, updateProject, deleteProject, createFeature, updateFeature, deleteFeature,
    listTasks, getTask, createTask, updateTask, deleteTask, addNote, listEvents, getStats,
  };
}
export type Service = ReturnType<typeof createService>;
/** Service đã gắn người gọi; REST và MCP chỉ dùng cái này. */
export type ScopedService = ReturnType<Service['as']>;
export type Stats = ReturnType<Service['getStats']>;
export type TaskDetail = ReturnType<Service['getTask']>;
export type AppEvent = ReturnType<Service['listEvents']>[number];
