import { onBeforeUnmount, onMounted, reactive, ref, watch, type Ref } from 'vue';
import { inScope, taskChangeError } from '../../server/permissions.ts';
import type { Member, Priority, Project, ProjectStatus, FeatureStatus, Task, TaskInput, TaskStatus, User } from '../../server/service.ts';

export type { AppEvent, Feature, Member, Priority, Project, Stats, Task, TaskDetail, TaskInput, TaskStatus, User } from '../../server/service.ts';
export type ProjectDetail = ReturnType<import('../../server/service.ts').Service['getProject']>;

// ---------- gọi API ----------
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export async function api<T = unknown>(method: string, url: string, data?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${url}`, { method, headers: data === undefined ? {} : { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
  } catch { throw new ApiError(0, 'Mất kết nối tới máy chủ'); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && url !== '/login') store.me = null; // App.vue thấy vậy thì hiện màn đăng nhập
    throw new ApiError(res.status, json.message ?? 'Có lỗi, thử lại sau');
  }
  return json as T;
}

// ---------- trạng thái chung ----------
export const store = reactive({
  me: null as User | null,
  users: [] as Member[],
  projects: [] as Project[],
  version: 0, // tăng sau mỗi lần ghi để các màn đang mở tải lại
  draft: null as TaskInput | null, // form tạo task đang mở với các giá trị điền sẵn
  toast: null as { text: string; error: boolean } | null,
});
export const isAdmin = () => store.me?.role === 'admin';
/** Người mình xem được việc. store.users còn có cả quản lý của mình, chỉ để hiện tên. */
export const scopeUsers = () => store.users.filter((u) => inScope(store.me!, managersOf, u.id));
export const activeUsers = () => scopeUsers().filter((u) => u.active);
export const canEditProject = (p: Project) => isAdmin() || (p.owner_id !== null && inScope(store.me!, managersOf, p.owner_id));
export const managersOf = (id: number) => store.users.find((u) => u.id === id)?.manager_ids ?? [];
export const teamOf = (managerId: number) => store.users.filter((u) => u.manager_ids.includes(managerId));
/** Thành viên không quản lý ai: chỉ có việc của mình, nên mọi thứ về người khác được ẩn. */
export const isSolo = () => !isAdmin() && !teamOf(store.me!.id).length;
/** Lý do người đang đăng nhập không được sửa như vậy, null nếu được. Cùng một luật với server. */
export const denied = (cur: Task | null, patch: TaskInput) => taskChangeError(store.me!, managersOf, cur, patch);
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, error = false) {
  store.toast = { text, error };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { store.toast = null; }, error ? 5000 : 2500);
}
/** Ghi dữ liệu; lỗi thì báo toast và trả undefined. */
export async function write<T>(method: string, url: string, data?: unknown): Promise<T | undefined> {
  try {
    const out = await api<T>(method, url, data);
    store.version++;
    return out;
  } catch (e) { toast((e as Error).message, true); }
}
export async function loadShared() {
  [store.users, store.projects] = await Promise.all([api<Member[]>('GET', '/users'), api<Project[]>('GET', '/projects')]);
}

/** Tải dữ liệu cho một màn: lúc mở, khi điều kiện đổi, sau mỗi lần ghi, và mỗi 20 giây khi tab đang mở. */
export function useLive<T>(load: () => Promise<T>, deps: () => unknown = () => 0) {
  const data = ref() as Ref<T | undefined>;
  const error = ref('');
  let seq = 0;
  async function run() {
    const mine = ++seq;
    try {
      const out = await load();
      if (mine === seq) { data.value = out; error.value = ''; }
    } catch (e) { if (mine === seq) error.value = (e as Error).message; }
  }
  const tick = () => { if (!document.hidden) run(); };
  let timer: ReturnType<typeof setInterval>;
  onMounted(() => { run(); timer = setInterval(tick, 20_000); document.addEventListener('visibilitychange', tick); });
  onBeforeUnmount(() => { seq++; clearInterval(timer); document.removeEventListener('visibilitychange', tick); });
  watch([() => store.version, deps], run);
  return { data, error, reload: run };
}

// ---------- nhãn ----------
export const STATUS: Record<TaskStatus, string> = { todo: 'Chờ làm', doing: 'Đang làm', review: 'Review', done: 'Xong' };
export const PRIORITY: Record<Priority, string> = { high: 'Cao', normal: 'Thường', low: 'Thấp' };
export const PROJECT_STATUS: Record<ProjectStatus, string> = { active: 'Đang chạy', paused: 'Tạm dừng', done: 'Đã xong' };
export const FEATURE_STATUS: Record<FeatureStatus, string> = { empty: 'Chưa có task', todo: 'Chờ làm', doing: 'Đang làm', done: 'Xong' };
export const TONE = { neutral: 'bg-zinc-100 text-zinc-600', green: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700', red: 'bg-red-50 text-red-700' };
export const FEATURE_TONE: Record<FeatureStatus, string> = { empty: TONE.neutral, todo: TONE.neutral, doing: 'bg-primary-light text-primary', done: TONE.green };
export const PROJECT_TONE: Record<ProjectStatus, string> = { active: 'bg-primary-light text-primary', paused: TONE.neutral, done: TONE.green };

// Màu nhận diện project đi theo id, nên một project luôn cùng màu ở mọi màn.
const PROJECT_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const projectColor = (id: number | null) => (id === null ? '#a1a1aa' : PROJECT_COLORS[(id - 1) % PROJECT_COLORS.length]);

// ---------- ngày, tính theo giờ Việt Nam ----------
export const localDay = (d: Date | string = new Date()) => new Date(new Date(d).getTime() + 7 * 3600e3).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
export const dm = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
export const mondayOf = (day: string) => addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
export const daysDoing = (t: Task) => (t.started_at ? daysBetween(localDay(t.started_at), localDay()) : 0);
export const doingText = (t: Task) => (daysDoing(t) ? `${daysDoing(t)} ngày` : 'Bắt đầu hôm nay');
export function doneText(t: Task) {
  const day = localDay(t.done_at!);
  const n = daysBetween(day, localDay());
  return n === 0 ? 'Hôm nay' : n === 1 ? 'Hôm qua' : dm(day);
}
export function dueText(day: string) {
  const n = daysBetween(localDay(), day);
  if (n < 0) return `Quá hạn ${-n} ngày`;
  return n === 0 ? 'Hạn hôm nay' : n === 1 ? 'Hạn ngày mai' : `Hạn ${dm(day)}`;
}
export function ago(iso: string) {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60e3);
  if (min < 1) return 'vừa xong';
  if (min < 60) return `${min} phút trước`;
  if (min < 1440) return `${Math.floor(min / 60)} giờ trước`;
  return min < 10080 ? `${Math.floor(min / 1440)} ngày trước` : dm(localDay(iso));
}
export const percent = (p: { total: number; done: number }) => (p.total ? Math.round((p.done / p.total) * 100) : 0);
