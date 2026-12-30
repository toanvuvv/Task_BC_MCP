<script setup lang="ts">
import { Plus } from '@lucide/vue';
import { computed } from 'vue';
import Avatar from '../components/Avatar.vue';
import PageHead from '../components/PageHead.vue';
import StatusIcon from '../components/StatusIcon.vue';
import TaskCard from '../components/TaskCard.vue';
import ProjectTag from '../components/ProjectTag.vue';
import { activeUsers, api, localDay, store, useLive, type Task } from '../lib.ts';

const { data, error } = useLive(() => api<{ items: Task[] }>('GET', `/tasks?done_since=${localDay()}`));
const columns = computed(() => activeUsers().map((user) => {
  const mine = (data.value?.items ?? []).filter((t) => t.assignee_id === user.id);
  const by = (s: string) => mine.filter((t) => t.status === s);
  return { user, doing: by('doing'), review: by('review'), todo: by('todo'), done: by('done').length };
}));
const unassigned = computed(() => (data.value?.items ?? []).filter((t) => !t.assignee_id && t.status !== 'done'));
const NEXT = 3;
</script>
<template>
  <PageHead title="Ai đang làm gì" />
  <p v-if="error" class="mb-4 text-red-700">{{ error }}</p>
  <p v-if="!data && !error" class="text-muted">Đang tải…</p>
  <template v-if="data">
    <div class="-mx-4 overflow-x-auto px-4 pt-1 sm:-mx-6 sm:px-6">
      <div class="grid gap-4 max-sm:grid-cols-1! sm:min-w-max lg:min-w-0" :style="{ gridTemplateColumns: `repeat(${columns.length}, minmax(200px, 1fr))` }">
        <section v-for="c in columns" :key="c.user.id" class="min-w-0 sm:w-auto" :aria-label="c.user.name">
          <header class="mb-3 flex items-center gap-2.5">
            <Avatar :id="c.user.id" :name="c.user.name" size="lg" />
            <div class="min-w-0 flex-1"><h2 class="truncate font-semibold" :title="c.user.name">{{ c.user.name }}</h2>
              <p class="truncate text-xs text-muted" title="Số task đang làm và xong trong hôm nay">{{ c.doing.length }} đang làm<template v-if="c.done">, {{ c.done }} xong</template></p></div>
            <button class="btn-icon hover:bg-background-hover" :aria-label="`Thêm task cho ${c.user.name}`" @click="store.draft = { assignee_id: c.user.id }"><Plus class="size-4" /></button>
          </header>
          <div class="space-y-3">
            <TaskCard v-for="t in c.doing" :key="t.id" :task="t" hide-assignee />
            <p v-if="!c.doing.length" class="empty">Chưa làm task nào</p>
          </div>
          <template v-for="g in [{ s: 'review' as const, label: 'Chờ review', items: c.review, max: 99 }, { s: 'todo' as const, label: 'Tiếp theo', items: c.todo, max: NEXT }]" :key="g.s">
            <div v-if="g.items.length" class="mt-5">
              <h3 class="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted"><StatusIcon :status="g.s" />{{ g.label }}<span class="tabular-nums">{{ g.items.length }}</span></h3>
              <RouterLink v-for="t in g.items.slice(0, g.max)" :key="t.id" :to="{ query: { task: t.id } }" class="-mx-2 block rounded-xl px-2 py-2 outline-hidden transition-colors hover:bg-background-hover focus-visible:bg-background-hover">
                <span class="line-clamp-2 wrap-anywhere">{{ t.title }}</span><ProjectTag class="mt-1" :id="t.project_id" :name="t.project_name" />
              </RouterLink>
              <RouterLink v-if="g.items.length > g.max" :to="{ path: '/tasks', query: { who: c.user.id } }" class="mt-1 inline-block text-xs font-medium text-primary">Còn {{ g.items.length - g.max }} task</RouterLink>
            </div>
          </template>
        </section>
      </div>
    </div>
    <section v-if="unassigned.length" class="mt-8">
      <h2 class="mb-3 text-base font-semibold">Chưa giao cho ai <span class="font-normal text-muted">{{ unassigned.length }}</span></h2>
      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><TaskCard v-for="t in unassigned" :key="t.id" :task="t" /></div>
    </section>
  </template>
</template>
