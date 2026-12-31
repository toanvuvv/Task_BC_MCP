<script setup lang="ts">
import { Bot, CircleAlert, Trash2, X } from '@lucide/vue';
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ago, api, denied, dm, isSolo, managersOf, PRIORITY, projectColor, scopeUsers, STATUS, store, toast, write, type AppEvent, type ProjectDetail, type Task, type TaskDetail, type TaskInput, type TaskStatus } from '../lib.ts';
import Avatar from './Avatar.vue';
import Modal from './Modal.vue';
import StatusIcon from './StatusIcon.vue';

const route = useRoute();
const router = useRouter();
const taskId = computed(() => Number(route.query.task) || null);
const open = computed(() => !!taskId.value || !!store.draft);

const task = ref<TaskDetail>();
const error = ref('');
const form = reactive<Required<TaskInput>>({} as Required<TaskInput>);
const features = ref<{ id: number; name: string }[]>([]);
const note = ref('');
const saving = ref(false);
const confirming = ref(false);
const blocking = ref(false);
const isNew = computed(() => !taskId.value);

function fill(t: TaskInput | Task) {
  Object.assign(form, {
    title: t.title ?? '', description: t.description ?? '', project_id: t.project_id ?? null, feature_id: t.feature_id ?? null,
    assignee_id: t.assignee_id ?? null, status: t.status ?? 'todo', priority: t.priority ?? 'normal', blocked_reason: t.blocked_reason ?? '', deadline: t.deadline ?? null,
  });
  blocking.value = !!t.blocked_reason;
}
watch([taskId, () => store.draft], async ([id, draft]) => {
  error.value = ''; note.value = ''; confirming.value = false;
  if (id) {
    if (task.value?.id !== id) task.value = undefined;
    try {
      const t = await api<TaskDetail>('GET', `/tasks/${id}`);
      if (taskId.value !== id) return;
      task.value = t; fill(t);
    } catch (e) { error.value = (e as Error).message; }
  } else if (draft) { task.value = undefined; fill(isSolo() ? { ...draft, assignee_id: store.me!.id } : draft); if (denied(null, form)) form.assignee_id = null; }
}, { immediate: true });
watch(() => form.project_id, async (id) => {
  features.value = [];
  if (!id) return;
  const p = await api<ProjectDetail>('GET', `/projects/${id}`).catch(() => null);
  if (p && form.project_id === id) features.value = p.features;
});

function close() {
  store.draft = null;
  if (taskId.value) router.replace({ query: { ...route.query, task: undefined } });
}
async function refresh(id: number) {
  const t = await api<TaskDetail>('GET', `/tasks/${id}`).catch(() => null);
  if (t && taskId.value === id) task.value = t;
}
/** Task có sẵn: đổi ô nào lưu ngay ô đó. Task mới: chờ bấm Tạo. */
async function save(patch: TaskInput) {
  if (isNew.value || !task.value) return;
  const id = task.value.id;
  saving.value = true;
  const t = await write<Task>('PATCH', `/tasks/${id}`, patch);
  saving.value = false;
  if (taskId.value !== id) return;
  if (t) {
    for (const k of [...Object.keys(patch), 'project_id', 'feature_id', 'blocked_reason'] as (keyof TaskInput)[]) (form as Record<string, unknown>)[k] = t[k] ?? (k === 'blocked_reason' ? '' : null);
    blocking.value = !!t.blocked_reason;
    await refresh(id);
  } else fill(task.value);
}
/** Lý do không được đổi như vậy. Task mới thì xét cả form, vì mọi ô được gửi cùng lúc. */
const why = (patch: TaskInput) => (isNew.value ? denied(null, { ...form, ...patch }) : task.value ? denied(task.value, patch) : null);
const planLock = computed(() => (isNew.value ? null : why({ priority: task.value?.priority === 'high' ? 'low' : 'high' })));
const approvers = computed(() => {
  if (form.status === 'done' || !why({ status: 'done' })) return '';
  const ids = managersOf(form.assignee_id ?? store.me!.id);
  return store.users.filter((u) => ids.includes(u.id)).map((u) => u.name).join(' hoặc ');
});
const nextAssignee = (id: number) => (form.assignee_id === id ? null : id);
function saveTitle() {
  if (!isNew.value && !form.title.trim()) { form.title = task.value!.title; return; }
  save({ title: form.title });
}
function setProject() { form.feature_id = null; save({ project_id: form.project_id }); }
function toggleBlocked() {
  blocking.value = !blocking.value;
  if (!blocking.value) { form.blocked_reason = ''; save({ blocked_reason: null }); }
}
async function create() {
  saving.value = true;
  const t = await write<Task>('POST', '/tasks', { ...form, blocked_reason: form.blocked_reason || null, deadline: form.deadline || null });
  saving.value = false;
  if (t) { toast('Đã tạo task'); close(); }
}
async function addNote() {
  if (!note.value.trim() || !task.value) return;
  const t = await write<TaskDetail>('POST', `/tasks/${task.value.id}/notes`, { text: note.value });
  if (t) { task.value = t; note.value = ''; }
}
async function remove() {
  if (await write('DELETE', `/tasks/${task.value!.id}`)) { toast('Đã xoá task'); close(); }
  confirming.value = false;
}

const FIELD: Record<string, string> = { title: 'tiêu đề', description: 'mô tả', project_id: 'project', feature_id: 'feature', assignee_id: 'người làm', status: 'trạng thái', priority: 'ưu tiên', blocked_reason: 'tình trạng kẹt', deadline: 'hạn' };
function eventText(e: AppEvent) {
  if (e.action === 'create') return 'tạo task';
  const c = e.changes;
  if (c.status) return `chuyển sang ${STATUS[c.status[1] as TaskStatus]}`;
  if (c.blocked_reason) return c.blocked_reason[1] ? 'báo bị kẹt' : 'gỡ kẹt';
  if (c.assignee_id) return c.assignee_id[1] ? `giao cho ${store.users.find((u) => u.id === c.assignee_id[1])?.name ?? '?'}` : 'bỏ người làm';
  if (c.deadline) return c.deadline[1] ? `đặt hạn ${dm(String(c.deadline[1]))}` : 'bỏ hạn';
  return `sửa ${Object.keys(c).map((k) => FIELD[k] ?? k).join(', ')}`;
}
const history = computed(() => (task.value?.history ?? []).filter((e) => e.action !== 'note'));
const people = computed(() => scopeUsers().filter((u) => u.active || u.id === form.assignee_id));
const projects = computed(() => store.projects.filter((p) => p.status !== 'done' || p.id === form.project_id));
</script>

<template>
  <Teleport to="body">
    <Transition name="fade"><div v-if="open" class="fixed inset-0 z-20 bg-black/15" @click="close" /></Transition>
    <Transition name="panel">
      <section v-if="open" role="dialog" aria-modal="true" :aria-label="isNew ? 'Tạo task' : 'Chi tiết task'" class="fixed inset-y-0 right-0 z-30 flex w-full flex-col bg-surface shadow-modal sm:max-w-lg" @keydown.esc="close">
        <header class="flex h-16 shrink-0 items-center gap-2 border-b border-border px-5 sm:px-6">
          <span class="font-semibold">{{ isNew ? 'Task mới' : `Task #${taskId}` }}</span>
          <span v-if="saving && !isNew" class="text-xs text-muted">Đang lưu…</span>
          <button v-if="task" class="btn-icon ml-auto hover:text-rose-700" aria-label="Xoá task" title="Xoá task" @click="confirming = true"><Trash2 class="size-4" /></button>
          <button class="btn-icon" :class="!task && 'ml-auto'" aria-label="Đóng" @click="close"><X class="size-4" /></button>
        </header>

        <p v-if="error" class="p-6 text-red-700">{{ error }}</p>
        <p v-else-if="!isNew && !task" class="p-6 text-muted">Đang tải…</p>
        <form v-else class="flex min-h-0 flex-1 flex-col" @submit.prevent="create">
          <div class="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
            <div><label class="label" for="t-title">Tên task</label>
              <input id="t-title" v-model="form.title" class="field" maxlength="200" required :autofocus="isNew" placeholder="Việc cần làm" @change="saveTitle" @keydown.enter="!isNew && ($event.preventDefault(), ($event.target as HTMLElement).blur())" /></div>

            <fieldset><legend class="label">Trạng thái</legend>
              <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <button v-for="(label, s) in STATUS" :key="s" type="button" :aria-pressed="form.status === s" :disabled="form.status !== s && !!why({ status: s })" :title="(form.status !== s && why({ status: s })) || undefined" class="btn px-2" :class="form.status === s && 'border-focus bg-primary-light hover:bg-primary-light'" @click="form.status = s; save({ status: s })"><StatusIcon :status="s" />{{ label }}</button>
              </div>
              <p v-if="approvers" class="mt-2 text-xs text-muted">Làm xong thì chuyển sang Review, {{ approvers }} duyệt.</p>
            </fieldset>

            <fieldset v-if="!isSolo() || form.assignee_id !== store.me!.id"><legend class="label">Người làm</legend>
              <div class="flex flex-wrap gap-2">
                <button v-for="u in people" :key="u.id" type="button" :aria-pressed="form.assignee_id === u.id" :disabled="!!why({ assignee_id: nextAssignee(u.id) })" :title="why({ assignee_id: nextAssignee(u.id) }) || undefined" class="btn h-9 max-w-full gap-1.5 rounded-lg pr-3 pl-1.5 font-normal" :class="form.assignee_id === u.id && 'border-focus bg-primary-light font-medium hover:bg-primary-light'"
                  @click="form.assignee_id = nextAssignee(u.id); save({ assignee_id: form.assignee_id })"><Avatar :id="u.id" :name="u.name" /><span class="truncate">{{ u.name }}</span></button>
              </div>
            </fieldset>

            <div class="grid gap-4 sm:grid-cols-2">
              <div><label class="label" for="t-project"><span class="mr-1.5 inline-block size-2 rounded-full" :style="{ background: projectColor(form.project_id) }" />Project</label>
                <select id="t-project" v-model="form.project_id" class="field" @change="setProject"><option :value="null">Việc lẻ</option><option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option></select></div>
              <div><label class="label" for="t-feature">Feature</label>
                <select id="t-feature" v-model="form.feature_id" class="field" :disabled="!form.project_id" @change="save({ feature_id: form.feature_id })"><option :value="null">Không thuộc feature</option><option v-for="f in features" :key="f.id" :value="f.id">{{ f.name }}</option></select></div>
              <div><label class="label" for="t-due">Hạn</label>
                <input id="t-due" type="date" class="field" :disabled="!!planLock" :title="planLock || undefined" :value="form.deadline ?? ''" @change="form.deadline = ($event.target as HTMLInputElement).value || null; save({ deadline: form.deadline })" /></div>
              <div><label class="label" for="t-prio">Ưu tiên</label>
                <select id="t-prio" v-model="form.priority" class="field" :disabled="!!planLock" :title="planLock || undefined" @change="save({ priority: form.priority })"><option v-for="(label, p) in PRIORITY" :key="p" :value="p">{{ label }}</option></select></div>
            </div>

            <div v-if="form.status !== 'done'">
              <button type="button" class="btn h-9 rounded-lg px-3" :class="blocking && 'border-transparent bg-red-50 text-red-700 hover:bg-red-50'" :aria-pressed="blocking" @click="toggleBlocked"><CircleAlert class="size-4" />{{ blocking ? 'Đang bị kẹt, bấm để gỡ' : 'Báo bị kẹt' }}</button>
              <input v-if="blocking" v-model="form.blocked_reason" class="field mt-2" maxlength="500" aria-label="Lý do kẹt" placeholder="Kẹt vì gì, đang chờ ai?" @change="save({ blocked_reason: form.blocked_reason || null })" />
            </div>

            <div><label class="label" for="t-desc">Mô tả</label><textarea id="t-desc" v-model="form.description" class="field" rows="4" @change="save({ description: form.description })" /></div>

            <template v-if="task">
              <div><h3 class="label">Ghi chú</h3>
                <ul v-if="task.notes.length" class="mb-3 space-y-3">
                  <li v-for="n in task.notes" :key="n.id" class="flex gap-2.5"><Avatar :id="n.user_id" :name="n.user_name" />
                    <div class="min-w-0"><p class="text-xs text-muted"><span class="font-medium text-foreground">{{ n.user_name }}</span><template v-if="n.via === 'mcp'"> qua AI</template>, {{ ago(n.at) }}</p><p class="mt-0.5 whitespace-pre-line wrap-anywhere">{{ n.text }}</p></div></li>
                </ul>
                <div class="flex items-start gap-2"><textarea v-model="note" class="field" rows="1" aria-label="Ghi chú mới" placeholder="Tiến độ, kết quả, vướng mắc" @keydown.ctrl.enter="addNote" /><button type="button" class="btn" :disabled="!note.trim()" @click="addNote">Thêm</button></div>
              </div>
              <div><h3 class="label">Lịch sử</h3>
                <ul class="space-y-2 text-xs text-muted"><li v-for="e in history" :key="e.id" class="flex gap-2"><Bot v-if="e.via === 'mcp'" class="mt-px size-3.5 shrink-0" aria-label="Qua AI" /><span class="wrap-anywhere"><span class="font-medium text-foreground">{{ e.user_name }}</span> {{ eventText(e) }}, {{ ago(e.at) }}</span></li></ul>
              </div>
            </template>
          </div>
          <footer v-if="isNew" class="flex shrink-0 justify-end gap-2 border-t border-border p-4 sm:px-6"><button type="button" class="btn" @click="close">Huỷ</button><button class="btn btn-primary" :disabled="saving">Tạo task</button></footer>
        </form>
      </section>
    </Transition>
    <Modal v-if="confirming" title="Xoá task này?" @close="confirming = false">
      <p class="mt-2 text-muted wrap-anywhere">“{{ task!.title }}” và ghi chú của nó sẽ mất hẳn.</p>
      <div class="mt-6 flex justify-end gap-2"><button class="btn" @click="confirming = false">Huỷ</button><button class="btn btn-danger" @click="remove">Xoá task</button></div>
    </Modal>
  </Teleport>
</template>
