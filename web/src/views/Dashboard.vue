<script setup lang="ts">
import { CircleAlert, Clock } from '@lucide/vue';
import { computed, ref } from 'vue';
import Avatar from '../components/Avatar.vue';
import PageHead from '../components/PageHead.vue';
import Progress from '../components/Progress.vue';
import ProjectTag from '../components/ProjectTag.vue';
import { api, dm, dueText, isSolo, percent, projectColor, store, teamOf, useLive, type Stats } from '../lib.ts';

const weeks = ref(8);
const project = ref<number | ''>('');
const team = ref(false);
const { data, error } = useLive(() => api<Stats>('GET', `/stats?weeks=${weeks.value}${project.value ? `&project_id=${project.value}` : ''}${team.value ? `&manager_id=${store.me!.id}` : ''}`), () => [weeks.value, project.value, team.value]);

const maxWeek = computed(() => Math.max(1, ...(data.value?.by_week ?? []).map((w) => w.done)));
const people = computed(() => [...(data.value?.by_person ?? [])].sort((a, b) => b.done - a.done));
const maxDone = computed(() => Math.max(1, ...people.value.map((p) => p.done)));
const LOAD = [{ key: 'doing', label: 'Đang làm', color: '#257de0' }, { key: 'review', label: 'Review', color: '#f2a600' }, { key: 'todo', label: 'Chờ làm', color: '#a1a1aa' }] as const;
const openOf = (p: Stats['by_person'][number]) => p.doing + p.review + p.todo;
const maxOpen = computed(() => Math.max(1, ...people.value.map(openOf)));
const tiles = computed(() => {
  const t = data.value!.totals;
  const diff = t.done_last_week === null ? null : t.done_this_week - t.done_last_week;
  return [
    { label: `Xong trong ${data.value!.weeks} tuần`, value: t.done, note: `Tuần này ${t.done_this_week}${diff === null ? '' : diff === 0 ? ', bằng tuần trước' : `, ${diff > 0 ? 'hơn' : 'kém'} tuần trước ${Math.abs(diff)}`}` },
    { label: 'Đang mở', value: t.open, note: `${t.doing} đang làm, ${t.review} review, ${t.todo} chờ` },
    { label: 'Quá hạn', value: t.overdue, note: t.overdue ? 'Cần xử lý trước' : 'Không có task trễ', tone: t.overdue ? 'text-amber-700' : '' },
    { label: 'Bị kẹt', value: t.blocked, note: t.blocked ? 'Đang chờ gỡ' : 'Không có task kẹt', tone: t.blocked ? 'text-red-700' : '' },
  ];
});
</script>
<template>
  <PageHead title="Dashboard">
    <div class="flex flex-wrap items-center gap-3">
      <div class="flex h-10 rounded-xl bg-secondary p-1" role="group" aria-label="Khoảng thời gian"><button v-for="w in [4, 8, 12]" :key="w" class="rounded-lg px-3 outline-hidden transition-colors" :class="weeks === w ? 'bg-surface font-medium shadow-sm' : 'text-foreground/70 hover:text-foreground'" :aria-pressed="weeks === w" @click="weeks = w">{{ w }} tuần</button></div>
      <button v-if="team || teamOf(store.me!.id).length" class="btn" :class="team ? 'border-focus bg-primary-light hover:bg-primary-light' : ''" :aria-pressed="team" @click="team = !team">Nhóm của tôi</button>
      <select v-model="project" class="field w-52" aria-label="Lọc theo project"><option value="">Mọi project</option><option v-for="p in store.projects" :key="p.id" :value="p.id">{{ p.name }}</option></select>
    </div>
  </PageHead>
  <p v-if="error" class="mb-4 text-red-700">{{ error }}</p>
  <p v-if="!data && !error" class="text-muted">Đang tải…</p>
  <div v-if="data" class="space-y-3">
    <dl class="card grid grid-cols-2 lg:grid-cols-4">
      <div v-for="(t, i) in tiles" :key="t.label" class="border-border-strong p-4 sm:p-5" :class="[i % 2 && 'border-l', i > 1 && 'max-lg:border-t', i === 2 && 'lg:border-l']"><dt class="text-muted">{{ t.label }}</dt><dd class="mt-1 text-xl font-semibold sm:text-2xl" :class="t.tone">{{ t.value }}</dd><dd class="mt-1 text-xs text-muted">{{ t.note }}</dd></div>
    </dl>

    <div class="grid grid-cols-1 gap-3 xl:grid-cols-5">
      <section class="card flex flex-col p-5 xl:col-span-3">
        <h2 class="text-base font-semibold">Task xong mỗi tuần</h2>
        <p v-if="data.totals.median_days_to_finish !== null" class="mt-0.5 text-muted">Một task thường mất {{ data.totals.median_days_to_finish.toLocaleString('vi') }} ngày từ lúc bắt đầu tới lúc xong</p>
        <ol class="mt-6 flex min-h-56 flex-1 items-stretch gap-1.5 sm:gap-3">
          <li v-for="(w, i) in data.by_week" :key="w.start" class="group flex min-w-0 flex-1 flex-col items-center" :title="`${dm(w.start)} đến ${dm(w.end)}: ${w.done} task xong`">
            <div class="flex w-full flex-1 flex-col items-center justify-end border-b border-border-strong">
              <span class="mb-1 font-medium tabular-nums" :class="!w.done && 'text-muted'">{{ w.done }}</span>
              <div class="w-full max-w-10 rounded-t bg-chart-fill transition-[height] duration-300 group-hover:bg-primary-hover" :style="{ height: `${(w.done / maxWeek) * 82}%` }" />
            </div>
            <span class="mt-2 text-center text-xs whitespace-nowrap text-muted" :class="[i === data.weeks - 1 && 'font-medium text-foreground', data.weeks > 4 && (data.weeks - 1 - i) % 2 === 1 && 'max-sm:invisible']">{{ i === data.weeks - 1 ? 'Tuần này' : dm(w.start) }}</span>
          </li>
        </ol>
      </section>

      <section class="card p-5 xl:col-span-2">
        <h2 class="text-base font-semibold">Tiến độ project</h2>
        <ul v-if="data.by_project.length" class="mt-5 space-y-5">
          <li v-for="p in data.by_project" :key="p.project_id"><RouterLink :to="`/projects/${p.project_id}`" class="group block outline-hidden">
            <span class="mb-2 flex items-baseline gap-3"><span class="truncate font-medium group-hover:text-primary" :title="p.name">{{ p.name }}</span><span class="ml-auto font-semibold tabular-nums">{{ percent(p) }}%</span></span>
            <Progress :total="p.total" :done="p.done" :color="projectColor(p.project_id)" />
            <span class="mt-1.5 flex flex-wrap gap-x-3 text-xs text-muted"><span>{{ p.done }}/{{ p.total }} task</span><span v-if="p.deadline">{{ dueText(p.deadline) }}</span><span v-if="p.overdue" class="font-medium text-amber-700">{{ p.overdue }} quá hạn</span><span v-if="p.blocked" class="font-medium text-red-700">{{ p.blocked }} bị kẹt</span></span>
          </RouterLink></li>
        </ul>
        <p v-else class="mt-4 text-muted">Chưa có project đang chạy.</p>
      </section>
    </div>

    <div class="grid grid-cols-1 items-start gap-3 xl:grid-cols-5">
      <section v-if="!isSolo()" class="card p-5 xl:col-span-3">
        <div class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2"><h2 class="mr-auto text-base font-semibold">Theo từng người</h2>
          <span v-for="l in LOAD" :key="l.key" class="flex items-center gap-1.5 text-xs text-muted"><span class="size-2 rounded-full" :style="{ background: l.color }" />{{ l.label }}</span></div>
        <div class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-5 text-xs text-muted sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]"><span class="max-sm:hidden" /><span>Xong trong {{ data.weeks }} tuần</span><span>Đang giữ</span></div>
        <ul>
          <li v-for="p in people" :key="p.user_id ?? 0" class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-5 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <span class="flex min-w-0 items-center gap-2.5 max-sm:col-span-2"><Avatar :id="p.user_id" :name="p.name" size="md" /><span class="min-w-0"><span class="block truncate font-medium" :title="p.name">{{ p.name }}</span><span v-if="p.overdue || p.blocked" class="block truncate text-xs"><span v-if="p.overdue" class="text-amber-700">{{ p.overdue }} quá hạn</span>{{ p.overdue && p.blocked ? ', ' : '' }}<span v-if="p.blocked" class="text-red-700">{{ p.blocked }} bị kẹt</span></span></span></span>
            <span class="flex items-center gap-2"><span class="h-3 rounded-r bg-chart-fill" :style="{ width: `${(p.done / maxDone) * 80}%` }" /><span class="tabular-nums">{{ p.done }}</span></span>
            <span class="flex items-center gap-2" :title="LOAD.map((l) => `${l.label} ${p[l.key]}`).join(', ')"><span class="flex h-3 gap-0.5 overflow-hidden rounded-r" :style="{ width: `${(openOf(p) / maxOpen) * 80}%` }"><template v-for="l in LOAD" :key="l.key"><span v-if="p[l.key]" :style="{ flex: p[l.key], background: l.color }" /></template></span><span class="tabular-nums">{{ openOf(p) }}</span></span>
          </li>
        </ul>
      </section>

      <section class="card p-3" :class="isSolo() ? 'xl:col-span-5' : 'xl:col-span-2'">
        <h2 class="px-2 pt-2 pb-2 text-base font-semibold">Cần chú ý</h2>
        <RouterLink v-for="t in data.attention" :key="t.id" :to="{ query: { task: t.id } }" class="block rounded-xl px-2 py-2.5 outline-hidden transition-colors hover:bg-item-hover focus-visible:bg-item-hover">
          <span class="flex items-start gap-2.5"><span class="min-w-0 flex-1"><span class="line-clamp-2 font-medium wrap-anywhere">{{ t.title }}</span><ProjectTag class="mt-1" :id="t.project_id" :name="t.project_name" /></span><Avatar v-if="!isSolo()" :id="t.assignee_id" :name="t.assignee_name" /></span>
          <span v-if="t.overdue" class="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-amber-700"><Clock class="size-3.5" />{{ dueText(t.deadline!) }}</span>
          <span v-if="t.blocked_reason" class="mt-1.5 flex gap-1.5 text-xs text-red-700"><CircleAlert class="mt-px size-3.5 shrink-0" /><span class="wrap-anywhere">Kẹt: {{ t.blocked_reason }}</span></span>
        </RouterLink>
        <p v-if="!data.attention.length" class="px-2 pb-3 text-muted">Không có task quá hạn hay bị kẹt.</p>
      </section>
    </div>
  </div>
</template>
