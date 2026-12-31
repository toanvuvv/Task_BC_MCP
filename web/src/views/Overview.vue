<script setup lang="ts">
import { CircleAlert, Flag, Plus } from '@lucide/vue';
import { computed } from 'vue';
import Avatar from '../components/Avatar.vue';
import PageHead from '../components/PageHead.vue';
import Progress from '../components/Progress.vue';
import ProjectTag from '../components/ProjectTag.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { addDays, api, doneText, doingText, dueText, isSolo, localDay, mondayOf, percent, projectColor, scopeUsers, STATUS, store, useLive, type Stats, type Task, type TaskStatus } from '../lib.ts';

const MAX_TASKS = 5; // mỗi khối project của một người
const MAX_DONE = 6;
const ORDER: TaskStatus[] = ['doing', 'review', 'todo'];

const { data, error } = useLive(async () => {
  const [tasks, stats] = await Promise.all([
    api<{ items: Task[] }>('GET', `/tasks?done_since=${addDays(localDay(), -30)}`),
    api<Stats>('GET', '/stats?weeks=2'),
  ]);
  return { tasks: tasks.items, stats };
});
const open = computed(() => (data.value?.tasks ?? []).filter((t) => t.status !== 'done'));
const done = computed(() => (data.value?.tasks ?? []).filter((t) => t.status === 'done'));

/** Task dở của một người, gom theo project; project đang có task làm dở đứng trước. */
function blocksOf(userId: number | null) {
  const groups = new Map<number | null, Task[]>();
  for (const t of open.value) if (t.assignee_id === userId) groups.set(t.project_id, [...(groups.get(t.project_id) ?? []), t]);
  const rank = (t: Task) => ORDER.indexOf(t.status);
  return [...groups].map(([id, list]) => ({ id, name: list[0].project_name ?? 'Việc lẻ', tasks: list.sort((a, b) => rank(a) - rank(b)) }))
    .sort((a, b) => rank(a.tasks[0]) - rank(b.tasks[0]));
}
const rows = computed(() => {
  const monday = mondayOf(localDay());
  // Người đã khoá mà còn giữ task dở vẫn hiện, để việc của họ không bị khuất.
  const people = scopeUsers().map((u) => ({ id: u.id as number | null, name: u.name, active: u.active, blocks: blocksOf(u.id), doneThisWeek: done.value.filter((t) => t.assignee_id === u.id && localDay(t.done_at!) >= monday).length }))
    .filter((r) => r.active || r.blocks.length);
  const nobody = blocksOf(null);
  return nobody.length ? [...people, { id: null, name: 'Chưa giao', active: true, blocks: nobody, doneThisWeek: 0 }] : people;
});
const count = (blocks: { tasks: Task[] }[]) => blocks.reduce((n, b) => n + b.tasks.length, 0);
const projects = computed(() => (data.value?.stats.by_project ?? []).filter((p) => p.status === 'active'));
const tiles = computed(() => {
  const t = data.value!.stats.totals;
  const idle = rows.value.filter((r) => r.id && r.active && !r.blocks.some((b) => b.tasks[0].status === 'doing')).length;
  return [
    { label: 'Xong tuần này', value: t.done_this_week, note: `Tuần trước xong ${t.done_last_week ?? 0}` },
    { label: 'Đang làm', value: t.doing, note: isSolo() ? (idle ? 'Chưa làm task nào' : 'Đang có việc') : idle ? `${idle} người chưa làm task nào` : 'Ai cũng đang có việc' },
    { label: 'Chờ review', value: t.review, note: t.review ? 'Cần người xem' : 'Không có task chờ' },
    { label: 'Quá hạn', value: t.overdue, note: t.overdue ? 'Cần xử lý trước' : 'Không có task trễ', tone: t.overdue ? 'text-amber-700' : '' },
    { label: 'Bị kẹt', value: t.blocked, note: t.blocked ? 'Đang chờ gỡ' : 'Không có task kẹt', tone: t.blocked ? 'text-red-700' : '' },
  ];
});
const boardLink = (who: number | null, project: number | null) => ({ path: '/tasks', query: { who: who ?? undefined, project: project ?? undefined } });
</script>
<template>
  <PageHead title="Tổng quan" />
  <p v-if="error" class="mb-4 text-red-700">{{ error }}</p>
  <p v-if="!data && !error" class="text-muted">Đang tải…</p>
  <div v-if="data" class="space-y-3">
    <dl class="card grid grid-cols-2 gap-x-4 gap-y-5 p-4 sm:grid-cols-3 sm:p-5 lg:grid-cols-5">
      <div v-for="t in tiles" :key="t.label"><dt class="text-muted">{{ t.label }}</dt><dd class="mt-1 text-xl font-semibold tabular-nums sm:text-2xl" :class="t.tone">{{ t.value }}</dd><dd class="mt-1 text-xs text-muted">{{ t.note }}</dd></div>
    </dl>

    <div class="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_300px]">
      <section class="card px-4 pt-5 sm:px-5">
        <h2 class="mb-4 text-base font-semibold">{{ isSolo() ? 'Việc của tôi' : 'Ai đang làm gì' }}</h2>
        <section v-for="r in rows" :key="r.id ?? 0" :aria-label="r.name" class="grid grid-cols-1 gap-x-5 gap-y-3 border-t border-border-strong py-4" :class="(!isSolo() || !r.id) && 'md:grid-cols-[200px_minmax(0,1fr)]'">
          <header v-if="!isSolo() || !r.id" class="flex items-start gap-2.5">
            <Avatar :id="r.id" :name="r.name" size="lg" />
            <div class="min-w-0 flex-1">
              <h3 class="font-semibold wrap-anywhere">{{ r.name }}</h3>
              <p class="text-xs text-muted">{{ count(r.blocks) }} task dở</p>
              <p v-if="r.doneThisWeek" class="text-xs text-emerald-700">Tuần này xong {{ r.doneThisWeek }}</p>
            </div>
            <button v-if="r.id && r.active" class="btn-icon" :aria-label="`Thêm task cho ${r.name}`" @click="store.draft = { assignee_id: r.id }"><Plus class="size-4" /></button>
          </header>
          <div v-if="r.blocks.length" class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] items-start gap-3">
            <section v-for="b in r.blocks" :key="b.id ?? 0" class="min-w-0 rounded-xl p-2" :style="{ background: `color-mix(in srgb, ${projectColor(b.id)} 9%, var(--surface))` }">
              <h4 class="flex items-center gap-2 px-2 pt-1 pb-1 font-semibold"><span class="size-2.5 shrink-0 rounded-full" :style="{ background: projectColor(b.id) }" />
                <RouterLink v-if="b.id" :to="`/projects/${b.id}`" class="truncate outline-hidden hover:underline focus-visible:underline" :title="b.name">{{ b.name }}</RouterLink><span v-else>{{ b.name }}</span></h4>
              <RouterLink v-for="t in b.tasks.slice(0, MAX_TASKS)" :key="t.id" :to="{ query: { task: t.id } }" class="flex items-start gap-2 rounded-lg px-2 py-1.5 outline-hidden transition-colors hover:bg-foreground/5 focus-visible:bg-foreground/5">
                <StatusIcon :status="t.status" class="mt-0.5" />
                <span class="min-w-0 flex-1">
                  <span class="line-clamp-3 wrap-anywhere" :class="t.status === 'doing' && 'font-semibold'">{{ t.title }}</span>
                  <span class="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-xs text-foreground/75">
                    <Flag v-if="t.priority === 'high'" class="size-3 text-amber-700" aria-label="Ưu tiên cao" />
                    <span v-if="t.status === 'doing'" class="font-medium text-primary-hover">{{ STATUS.doing }}, {{ doingText(t).toLowerCase() }}</span><span v-else>{{ STATUS[t.status] }}</span>
                    <span v-if="t.deadline" :class="t.overdue && 'font-medium text-amber-800'">{{ dueText(t.deadline) }}</span>
                  </span>
                  <span v-if="t.blocked_reason" class="mt-1 flex gap-1.5 text-xs text-red-700"><CircleAlert class="mt-px size-3.5 shrink-0" /><span class="line-clamp-2 wrap-anywhere">Kẹt: {{ t.blocked_reason }}</span></span>
                </span>
              </RouterLink>
              <RouterLink v-if="b.tasks.length > MAX_TASKS" :to="boardLink(r.id, b.id)" class="block px-2 py-1.5 text-xs font-medium text-primary-hover hover:underline">Còn {{ b.tasks.length - MAX_TASKS }} task</RouterLink>
            </section>
          </div>
          <p v-else class="self-center text-muted">Không có task dở</p>
        </section>
      </section>

      <div class="grid grid-cols-1 items-start gap-3 md:max-xl:grid-cols-2">
        <section class="card p-5">
          <h2 class="text-base font-semibold">Hoàn thành theo project</h2>
          <ul v-if="projects.length" class="mt-4 space-y-4">
            <li v-for="p in projects" :key="p.project_id"><RouterLink :to="`/projects/${p.project_id}`" class="group block outline-hidden">
              <span class="mb-1.5 flex items-baseline gap-3"><span class="truncate font-medium group-hover:text-primary group-focus-visible:text-primary" :title="p.name">{{ p.name }}</span><span class="ml-auto font-semibold tabular-nums">{{ percent(p) }}%</span></span>
              <Progress :total="p.total" :done="p.done" :color="projectColor(p.project_id)" />
              <span class="mt-1.5 flex flex-wrap gap-x-3 text-xs text-muted"><span>Xong {{ p.done }}/{{ p.total }} task</span><span v-if="p.deadline">{{ dueText(p.deadline) }}</span></span>
            </RouterLink></li>
          </ul>
          <p v-else class="mt-3 text-muted">Chưa có project đang chạy.</p>
        </section>
        <section class="card p-3">
          <div class="flex items-center px-2 pt-2 pb-1"><h2 class="flex-1 text-base font-semibold">Vừa hoàn thành</h2><RouterLink to="/done" class="font-medium text-primary hover:underline">Xem tất cả</RouterLink></div>
          <RouterLink v-for="t in done.slice(0, MAX_DONE)" :key="t.id" :to="{ query: { task: t.id } }" class="flex items-start gap-2 rounded-xl px-2 py-2 outline-hidden transition-colors hover:bg-item-hover focus-visible:bg-item-hover">
            <StatusIcon status="done" class="mt-0.5" />
            <span class="min-w-0 flex-1"><span class="line-clamp-2 wrap-anywhere">{{ t.title }}</span><span class="mt-0.5 flex items-center gap-2 text-xs text-muted"><ProjectTag :id="t.project_id" :name="t.project_name" /><span class="shrink-0">{{ doneText(t) }}</span></span></span>
            <Avatar v-if="!isSolo()" :id="t.assignee_id" :name="t.assignee_name" />
          </RouterLink>
          <p v-if="!done.length" class="px-2 pt-1 pb-2 text-muted">30 ngày qua chưa xong task nào.</p>
        </section>
      </div>
    </div>
  </div>
</template>
