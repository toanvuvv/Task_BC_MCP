<script setup lang="ts">
import { Plus } from '@lucide/vue';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import Avatar from '../components/Avatar.vue';
import PageHead from '../components/PageHead.vue';
import Progress from '../components/Progress.vue';
import ProjectForm from '../components/ProjectForm.vue';
import { api, dueText, percent, PROJECT_STATUS, PROJECT_TONE, projectColor, useLive, type Project } from '../lib.ts';
const router = useRouter();
const creating = ref(false);
const { data, error } = useLive(() => api<Project[]>('GET', '/projects'));
</script>
<template>
  <PageHead title="Project"><button class="btn" @click="creating = true"><Plus class="size-4" />Tạo project</button></PageHead>
  <p v-if="error" class="mb-4 text-red-700">{{ error }}</p>
  <p v-if="!data && !error" class="text-muted">Đang tải…</p>
  <p v-else-if="data && !data.length" class="empty py-12">Chưa có project nào. Tạo project đầu tiên, rồi chia thành feature và task.</p>
  <div v-else class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
    <RouterLink v-for="p in data" :key="p.id" :to="`/projects/${p.id}`" class="card flex flex-col p-5 outline-hidden transition-colors hover:border-border-strong focus-visible:border-border-strong">
      <div class="flex items-start gap-2.5"><span class="mt-1.5 size-3 shrink-0 rounded-full" :style="{ background: projectColor(p.id) }" />
        <h2 class="line-clamp-2 min-w-0 flex-1 text-base font-semibold wrap-anywhere">{{ p.name }}</h2><span class="badge" :class="PROJECT_TONE[p.status]">{{ PROJECT_STATUS[p.status] }}</span></div>
      <p v-if="p.description" class="mt-2 line-clamp-2 text-muted wrap-anywhere">{{ p.description }}</p>
      <div class="mt-auto pt-5">
        <div class="mb-2 flex items-baseline justify-between"><span class="text-muted">{{ p.feature_count }} feature, {{ p.done }}/{{ p.total }} task xong</span><span class="text-base font-semibold tabular-nums">{{ percent(p) }}%</span></div>
        <Progress :total="p.total" :done="p.done" :color="projectColor(p.id)" />
        <div class="mt-4 flex min-h-6 items-center gap-3 text-xs text-muted"><Avatar :id="p.owner_id" :name="p.owner_name" />
          <span v-if="p.deadline && p.status !== 'done'">{{ dueText(p.deadline) }}</span>
          <span v-if="p.overdue" class="font-medium text-amber-700">{{ p.overdue }} task quá hạn</span><span v-if="p.blocked" class="font-medium text-red-700">{{ p.blocked }} bị kẹt</span></div>
      </div>
    </RouterLink>
  </div>
  <ProjectForm v-if="creating" @close="creating = false" @saved="(p) => router.push(`/projects/${p.id}`)" />
</template>
