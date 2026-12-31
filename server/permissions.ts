// Luật phạm vi. Server dùng để chặn, web dùng để khoá nút, nên file này không được import gì của Node.
import type { Task, TaskInput, User } from './service.ts';

type Me = Pick<User, 'id' | 'role'>;
/** Các quản lý đang hoạt động của một người. */
export type ManagersOf = (userId: number) => number[];

/** Phạm vi của một người: chính mình và nhóm mình quản lý; quản trị viên thì tất cả. */
export const inScope = (me: Me, managersOf: ManagersOf, userId: number) =>
  me.role === 'admin' || userId === me.id || managersOf(userId).includes(me.id);

/** Lý do không được sửa task như vậy, hoặc null nếu được. cur = null là tạo mới. Trong phạm vi của mình thì sửa được mọi thứ, kể cả chuyển xong; riêng hạn của task đã tạo thì người có quản lý không tự đổi. */
export function taskChangeError(me: Me, managersOf: ManagersOf, cur: Pick<Task, 'assignee_id' | 'deadline'> | null, patch: TaskInput): string | null {
  const from = cur?.assignee_id ?? null;
  const to = patch.assignee_id === undefined ? from : patch.assignee_id;
  if (from !== null && !inScope(me, managersOf, from)) return 'Chỉ người làm, quản lý của họ hoặc quản trị viên sửa được task này';
  if (to !== null && !inScope(me, managersOf, to)) return 'Chỉ giao được việc cho mình hoặc người trong nhóm mình quản lý';
  // Task chưa có người thì xét chính người bấm, để không ai bỏ trống người làm rồi tự đổi hạn.
  const movesDeadline = cur !== null && patch.deadline !== undefined && patch.deadline !== cur.deadline;
  if (movesDeadline && me.role !== 'admin' && (from ?? me.id) === me.id && managersOf(me.id).length) return 'Chỉ quản lý hoặc quản trị viên đổi được hạn';
  return null;
}
