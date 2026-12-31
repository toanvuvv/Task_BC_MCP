<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Avatar from '../components/Avatar.vue';
import PageHead from '../components/PageHead.vue';
import ProjectTag from '../components/ProjectTag.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { addDays, api, dm, doneText, isSolo, localDay, mondayOf, scopeUsers, store, useLive, type Task } from '../lib.ts';

const WEEKS = [4, 8, 12];
const PAGE = 30;
const route = useRoute();
const router = useRouter();
// Bộ lọc nằm trên URL như màn Task.
const weeks = computed(() => WEEKS.find((w) => w === Number(route.query.weeks)) ?? 8);
const who = computed(() => Number(route.query.who) || undefined);
const project = computed(() => Number(route.query.project) || undefined);
const setFilter = (key: string, v: number | undefined) => router.replace({ query: { ...route.query, [key]: v } });
const numberOf = (e: Event) => Number((e.target as HTMLSelectElement).value) || undefined;

const { data, error } = useLive(async () => {
  const from = addDays(mondayOf(localDay()), -7 * (weeks.value - 1));
  const n = weeks.value;
  const res = await api<{ items: Task[]; total: number }>('GET', `/tasks?done_since=${from}${project.value ? `&project_id=${project.value}` : ''}`);
  return { from, weeks: n, items: res.items.filter((t) => t.status === 'done'), cut: res.total > res.items.length };
}, () => [weeks.value, project.value]);

const shown = computed(() => (data.value?.items ?? []).filter((t) => !who.value || t.assignee_id === who.value));
const byWeek = computed(() => Array.from({ length: data.value?.weeks ?? 0 }, (_, i) => {
  const start = addDays(data.value!.from, 7 * i);
  const end = addDays(start, 6);
  return { start, end, items: shown.value.filter((t) => { const d = localDay(t.done_at!); return d >= start && d <= end; }) };
}));
const maxWeek = computed(() => Math.max(1, ...byWeek.value.map((w) => w.items.length)));
const people = computed(() => {
  const items = data.value?.items ?? [];
  const list = scopeUsers().map((u) => ({ id: u.id as number | null, name: u.name, active: u.active, done: items.filter((t) => t.assignee_id === u.id).length })).filter((p) => p.active || p.done);
  const nobody = items.filter((t) => !t.assignee_id).length;
  if (nobody) list.push({ id: null, name: 'Chưa giao', active: 1, done: nobody });
  return list.sort((a, b) => b.done - a.done);
});
const maxDone = computed(() => Math.max(1, ...people.value.map((p) => p.done)));

const limit = ref(PAGE);
watch([weeks, who, project], () => { limit.value = PAGE; });
const weekLabel = (i: number, n: number) => (i === n - 1 ? 'Tuần này' : i === n - 2 ? 'Tuần trước' : `${dm(byWeek.value[i].start)} đến ${dm(byWeek.value[i].end)}`);
const groups = computed(() => {
  let left = limit.value;
  return byWeek.value.map((w, i, all) => ({ key: w.start, label: weekLabel(i, all.length), total: w.items.length, items: w.items })).reverse()
    .map((g) => { const items = g.items.slice(0, left); left -= items.length; return { ...g, items }; }).filter((g) => g.items.length);
});
</script>
<template>
  <PageHead title="Hoàn thành" :hint="data ? `${shown.length} task xong trong ${data.weeks} tuần` : undefined">
    <div class="flex flex-wrap items-center gap-3">
      <div class="flex h-10 rounded-xl bg-secondary p-1" role="group" aria-label="Khoảng thời gian"><button v-for="w in WEEKS" :key="w" class="rounded-lg px-3 outline-hidden transition-colors" :class="weeks === w ? 'bg-surface font-medium shadow-sm' : 'text-foreground/70 hover:text-foreground'" :aria-pressed="weeks === w" @click="setFilter('weeks', w)">{{ w }} tuần</button></div>
      <select v-if="!isSolo()" class="field w-48" aria-label="Lọc theo người" :value="who ?? ''" @change="setFilter('who', numberOf($event))"><option value="">Mọi người</option><option v-for="u in scopeUsers()" :key="u.id" :value="u.id">{{ u.name }}</option></select>
      <select class="field w-48" aria-label="Lọc theo project" :value="project ?? ''" @change="setFilter('project', numberOf($event))"><option value="">Mọi project</option><option v-for="p in store.projects" :key="p.id" :value="p.id">{{ p.name }}</option></select>
    </div>
  </PageHead>
  <p v-if="error" class="mb-4 text-red-700">{{ error }}</p>
  <p v-if="!data && !error" class="text-muted">Đang tải…</p>
  <div v-if="data" class="space-y-3">
    <p v-if="data.cut" class="text-amber-700">Có quá nhiều task nên số liệu chỉ tính các task mới nhất. Chọn ít tuần hơn hoặc một project để xem đủ.</p>
    <div class="grid grid-cols-1 gap-3 xl:grid-cols-5">
      <section class="card flex flex-col p-5" :class="isSolo() ? 'xl:col-span-5' : 'xl:col-span-3'">
        <h2 class="text-base font-semibold">Task xong mỗi tuần</h2>
        <ol class="mt-5 flex min-h-48 flex-1 items-stretch gap-1.5 sm:gap-3">
          <li v-for="(w, i) in byWeek" :key="w.start" class="flex min-w-0 flex-1 flex-col items-center" :title="`${dm(w.start)} đến ${dm(w.end)}: ${w.items.length} task xong`">
            <div class="flex w-full flex-1 flex-col items-center justify-end border-b border-border-strong">
              <span class="mb-1 font-medium tabular-nums" :class="!w.items.length && 'text-muted'">{{ w.items.length }}</span>
              <div class="w-full max-w-10 rounded-t bg-chart-fill transition-[height] duration-300" :class="i < byWeek.length - 1 && 'opacity-40'" :style="{ height: `${(w.items.length / maxWeek) * 82}%` }" />
            </div>
            <span class="mt-2 text-center text-xs whitespace-nowrap text-muted" :class="[i === byWeek.length - 1 && 'font-medium text-foreground', byWeek.length > 4 && (byWeek.length - 1 - i) % 2 === 1 && 'max-sm:invisible']">{{ i === byWeek.length - 1 ? 'Tuần này' : dm(w.start) }}</span>
          </li>
        </ol>
      </section>
      <section v-if="!isSolo()" class="card p-3 xl:col-span-2">
        <h2 class="px-2 pt-2 pb-2 text-base font-semibold">Ai xong bao nhiêu</h2>
        <component :is="p.id ? 'button' : 'div'" v-for="p in people" :key="p.id ?? 0" class="grid w-full grid-cols-[24px_minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-2.5 rounded-xl px-2 py-2 text-left outline-hidden transition-colors"
          :class="p.id && [who === p.id ? 'bg-primary-light' : 'hover:bg-item-hover focus-visible:bg-item-hover']" :aria-pressed="p.id ? who === p.id : undefined" @click="p.id && setFilter('who', who === p.id ? undefined : p.id)">
          <Avatar :id="p.id" :name="p.name" /><span class="truncate" :title="p.name">{{ p.name }}</span>
          <span class="h-2.5 rounded-r bg-chart-fill" :style="{ width: `${(p.done / maxDone) * 100}%` }" /><span class="text-right font-medium tabular-nums">{{ p.done }}</span>
        </component>
      </section>
    </div>

    <p v-if="!shown.length" class="empty">Không có task nào xong trong khoảng này</p>
    <div v-else class="card overflow-hidden">
      <section v-for="g in groups" :key="g.key" :aria-label="g.label">
        <h2 class="bg-surface-hover px-4 py-3 font-semibold sm:px-5">{{ g.label }} <span class="font-normal text-muted">{{ g.total }} task</span></h2>
        <RouterLink v-for="t in g.items" :key="t.id" :to="{ query: { ...route.query, task: t.id } }" class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-t border-border-strong px-4 py-3 outline-hidden transition-colors hover:bg-item-hover focus-visible:bg-item-hover sm:px-5" :class="isSolo() ? 'md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_4.5rem]' : 'md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_4.5rem]'">
          <span class="flex min-w-0 items-start gap-2 font-medium max-md:col-span-2"><StatusIcon status="done" class="mt-0.5" /><span class="line-clamp-2 wrap-anywhere">{{ t.title }}</span></span>
          <ProjectTag :id="t.project_id" :name="t.project_name" class="max-md:pl-6" />
          <span v-if="!isSolo()" class="flex min-w-0 items-center gap-2 max-md:hidden"><Avatar :id="t.assignee_id" :name="t.assignee_name" /><span class="truncate">{{ t.assignee_name ?? 'Chưa giao' }}</span></span>
          <span class="flex items-center gap-2 text-muted md:justify-end"><Avatar v-if="!isSolo()" class="md:hidden" :id="t.assignee_id" :name="t.assignee_name" />{{ doneText(t) }}</span>
        </RouterLink>
      </section>
      <button v-if="shown.length > limit" class="w-full border-t border-border-strong px-5 py-3 text-left font-medium text-primary outline-hidden hover:bg-item-hover focus-visible:bg-item-hover" @click="limit += PAGE">Xem {{ Math.min(PAGE, shown.length - limit) }} task cũ hơn</button>
    </div>
  </div>
</template>
