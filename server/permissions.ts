// Luật quản lý theo thành viên. Server dùng để chặn, web dùng để khoá nút, nên file này không được import gì của Node.
import type { Task, TaskInput, User } from './service.ts';

type Me = Pick<User, 'id' | 'role'>;
/** Các quản lý đang hoạt động của một người; rỗng nghĩa là người đó tự chủ. */
export type ManagersOf = (userId: number) => number[];
type Current = Pick<Task, 'assignee_id' | 'status' | 'priority' | 'deadline'>;

/** Phạm vi của một người: chính mình và nhóm mình quản lý; quản trị viên thì tất cả. */
export const inScope = (me: Me, managersOf: ManagersOf, userId: number) =>
  me.role === 'admin' || userId === me.id || managersOf(userId).includes(me.id);

/** Lý do không được sửa task như vậy, hoặc null nếu được. cur = null là tạo mới. */
export function taskChangeError(me: Me, managersOf: ManagersOf, cur: Current | null, patch: TaskInput): string | null {
  const leads = (id: number | null) => {
    if (me.role === 'admin' || id === null) return true;
    const managers = managersOf(id);
    return !managers.length || managers.includes(me.id);
  };
  // Xét cả người làm trước và sau khi sửa: nếu không, chỉ cần đổi người trước là lách được luật.
  const from = cur?.assignee_id ?? null;
  const to = patch.assignee_id === undefined ? from : patch.assignee_id;
  const was = cur?.status ?? 'todo';
  const status = patch.status ?? was;
  const leadsBoth = leads(from) && leads(to);
  const claiming = from === null && to === me.id;

  if (to !== from && to !== null && !inScope(me, managersOf, to)) return 'Chỉ giao được việc cho mình hoặc người trong nhóm mình quản lý';
  if (to !== from && !leadsBoth && !claiming) return 'Chỉ quản lý của người đó hoặc quản trị viên giao, chuyển được việc này';
  // Task chưa có người thì xét chính người bấm, để không ai chuyển sang xong rồi mới nhận về mình.
  const touchesDone = (status === 'done' || was === 'done') && (status !== was || to !== from);
  if (touchesDone && !(leadsBoth && leads(to ?? me.id))) return 'Cần quản lý duyệt: chuyển sang Review và chờ quản lý xác nhận xong';
  if (status !== was && !leadsBoth && to !== me.id) return 'Chỉ người làm, quản lý của họ hoặc quản trị viên đổi được trạng thái';
  const changed = (k: 'priority' | 'deadline') => cur !== null && patch[k] !== undefined && patch[k] !== cur[k];
  if ((changed('deadline') || changed('priority')) && !leads(from)) return 'Chỉ quản lý hoặc quản trị viên đổi được hạn và độ ưu tiên';
  return null;
}
