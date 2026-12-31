import { z } from 'zod';
import { PRIORITIES, PROJECT_STATUSES, TASK_STATUSES } from './service.ts';

export const id = z.number().int().positive();
export const title = z.string().trim().min(1, 'Không được để trống').max(200, 'Tối đa 200 ký tự');
export const longText = z.string().max(50_000);
export const day = z.iso.date('Ngày dạng YYYY-MM-DD');
export const password = z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(200);

const task = z.strictObject({
  title, description: longText.optional(), project_id: id.nullable().optional(), feature_id: id.nullable().optional(),
  assignee_id: id.nullable().optional(), status: z.enum(TASK_STATUSES).optional(), priority: z.enum(PRIORITIES).optional(),
  blocked_reason: z.string().trim().max(500).nullable().optional(), deadline: day.nullable().optional(),
});
const project = z.strictObject({
  name: title, description: longText.optional(), status: z.enum(PROJECT_STATUSES).optional(), owner_id: id.nullable().optional(), deadline: day.nullable().optional(),
});
const user = z.strictObject({
  username: z.string().trim().regex(/^[a-z0-9._-]{2,40}$/i, 'Tên đăng nhập 2–40 ký tự: chữ không dấu, số, . _ -'),
  name: z.string().trim().min(1, 'Không được để trống').max(80), password,
});

export const body = {
  createTask: task, updateTask: task.partial(), createProject: project, updateProject: project.partial(),
  createFeature: z.strictObject({ project_id: id, name: title, spec: longText.optional() }),
  updateFeature: z.strictObject({ name: title.optional(), spec: longText.optional() }),
  note: z.strictObject({ text: z.string().trim().min(1).max(5000) }),
  login: z.strictObject({ username: z.string().max(80), password: z.string().max(200) }),
  setup: user.extend({ code: z.string().max(80) }),
  createUser: user.extend({ role: z.enum(['admin', 'member']).default('member') }),
  updateUser: z.strictObject({ active: z.boolean().optional(), role: z.enum(['admin', 'member']).optional(), password: password.optional() }),
  team: z.strictObject({ member_ids: z.array(id).max(500) }),
  changePassword: z.strictObject({ current: z.string().max(200), password }),
  apiKey: z.strictObject({ name: z.string().trim().min(1, 'Không được để trống').max(60) }),
};
export const taskQuery = z.object({
  project_id: z.coerce.number().int().positive().optional(), assignee_id: z.coerce.number().int().positive().optional(),
  feature_id: z.coerce.number().int().positive().optional(), manager_id: z.coerce.number().int().positive().optional(), done_since: day.optional(),
});
export const statsQuery = z.object({ weeks: z.coerce.number().int().min(1).max(52).optional(), project_id: z.coerce.number().int().positive().optional(), manager_id: z.coerce.number().int().positive().optional() });
