<script setup lang="ts">
import { Plus } from '@lucide/vue';
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Avatar from '../components/Avatar.vue';
import PageHead from '../components/PageHead.vue';
import StatusIcon from '../components/StatusIcon.vue';
import TaskCard from '../components/TaskCard.vue';
import { activeUsers, api, denied, isSolo, localDay, STATUS, store, teamOf, toast, useLive, write, type Task, type TaskStatus } from '../lib.ts';

const DONE_DAYS = 14;
const route = useRoute();
const router = useRouter();
// Bộ lọc nằm trên URL: gửi link là người khác thấy đúng view đó, tải lại không mất.
const who = computed(() => Number(route.query.who) || undefined);
const project = computed(() => Number(route.query.project) || undefined);
const team = computed(() => Number(route.query.team) || undefined);
const people = computed(() => (team.value ? teamOf(team.value) : activeUsers()));
const toggleTeam = () => router.replace({ query: { ...route.query, who: undefined, team: team.value ? undefined : store.me!.id } });
const setFilter = (key: string, v: number | undefined) => router.replace({ query: { ...route.query, [key]: v } });

const { data, error, reload } = useLive(() => {
  const q = new URLSearchParams({ done_since: localDay(new Date(Date.now() - DONE_DAYS * 864e5)) });
  if (who.value) q.set('assignee_id', String(who.value));
  if (project.value) q.set('project_id', String(project.value));
  if (team.value) q.set('manager_id', String(team.value));
  return api<{ items: Task[] }>('GET', `/tasks?${q}`);
}, () => [who.value, project.value, team.value]);

const columns = computed(() => (Object.keys(STATUS) as TaskStatus[]).map((status) => ({ status, items: (data.value?.items ?? []).filter((t) => t.status === status) })));
const dragging = ref<Task | null>(null);
const over = ref<TaskStatus | null>(null);
function start(e: DragEvent, t: Task) {
  dragging.value = t;
  e.dataTransfer!.effectAllowed = 'move';
  e.dataTransfer!.setData('text/plain', t.title);
}
async function drop(status: TaskStatus) {
  const t = dragging.value;
  dragging.value = over.value = null;
  if (!t || t.status === status) return;
  const reason = denied(t, { status });
  if (reason) return toast(reason, true);
  const row = data.value?.items.find((x) => x.id === t.id);
  if (row) { row.status = status; if (status === 'done') row.done_at = new Date().toISOString(); } // hiện ngay, lỗi thì tải lại
  if (!(await write('PATCH', `/tasks/${t.id}`, { status }))) reload();
}
</script>
<template>
  <PageHead title="Task">
    <div class="flex flex-wrap items-center gap-3">
      <button v-if="team || teamOf(store.me!.id).length" class="btn" :class="team ? 'border-focus bg-primary-light hover:bg-primary-light' : ''" :aria-pressed="!!team" @click="toggleTeam">{{ !team || team === store.me!.id ? 'Nhóm của tôi' : `Nhóm của ${store.users.find((u) => u.id === team)?.name ?? '?'}` }}</button>
      <div v-if="!isSolo()" class="flex flex-wrap gap-2" role="group" aria-label="Lọc theo người">
        <button v-for="u in people" :key="u.id" class="inline-flex h-10 max-w-full items-center gap-2 rounded-full border pl-1.5 pr-3.5 outline-hidden transition-colors" :class="who === u.id ? 'border-focus bg-primary-light font-medium' : 'border-border-strong bg-surface hover:bg-button-hover'" :aria-pressed="who === u.id" :title="u.name" @click="setFilter('who', who === u.id ? undefined : u.id)"><Avatar :id="u.id" :name="u.name" size="md" /><span class="truncate">{{ u.name }}</span></button>
      </div>
      <select class="field w-52" aria-label="Lọc theo project" :value="project ?? ''" @change="setFilter('project', Number(($event.target as HTMLSelectElement).value) || undefined)"><option value="">Mọi project</option><option v-for="p in store.projects" :key="p.id" :value="p.id">{{ p.name }}</option></select>
    </div>
  </PageHead>
  <p v-if="error" class="mb-4 text-red-700">{{ error }}</p>
  <p v-if="!data && !error" class="text-muted">Đang tải…</p>
  <div v-if="data" class="-mx-4 overflow-x-auto sm:-mx-6">
    <div class="flex w-max min-w-full gap-4 px-4 pb-2 sm:px-6">
      <section v-for="c in columns" :key="c.status" class="flex w-[248px] shrink-0 grow flex-col rounded-xl transition-colors lg:min-h-[calc(100dvh-8.5rem)]" :aria-label="STATUS[c.status]"
        @dragover.prevent="over = c.status" @drop.prevent="drop(c.status)">
        <header class="mb-3 flex h-8 items-center gap-2"><StatusIcon :status="c.status" /><h2 class="font-semibold">{{ STATUS[c.status] }}</h2><span class="text-muted tabular-nums">{{ c.items.length }}</span>
          <span v-if="c.status === 'done'" class="ml-auto text-xs text-muted">{{ DONE_DAYS }} ngày qua</span>
          <button v-else class="btn-icon ml-auto hover:bg-background-hover" :aria-label="`Thêm task vào ${STATUS[c.status]}`" @click="store.draft = { status: c.status, assignee_id: who, project_id: project }"><Plus class="size-4" /></button></header>
        <div class="flex flex-col gap-3">
          <div v-if="dragging && over === c.status && dragging.status !== c.status" class="h-24 rounded-xl border border-dashed border-foreground/40" />
          <TaskCard v-for="t in c.items" :key="t.id" :task="t" :hide-assignee="isSolo()" draggable="true" class="cursor-grab" :class="dragging?.id === t.id && 'opacity-40'" @dragstart="start($event, t)" @dragend="dragging = over = null" />
          <p v-if="!c.items.length && !dragging" class="empty">Không có task</p>
        </div>
      </section>
    </div>
  </div>
</template>
