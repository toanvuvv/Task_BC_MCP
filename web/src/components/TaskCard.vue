<script setup lang="ts">
import { CircleAlert, Flag } from '@lucide/vue';
import { dm, doingText, dueText, localDay, type Task } from '../lib.ts';
import Avatar from './Avatar.vue';
import ProjectTag from './ProjectTag.vue';
defineProps<{ task: Task; hideAssignee?: boolean }>();
</script>
<template>
  <RouterLink :to="{ query: { ...$route.query, task: task.id } }" class="card block p-4 outline-hidden transition-colors hover:border-border-strong focus-visible:border-border-strong">
    <ProjectTag :id="task.project_id" :name="task.project_name" :feature="task.feature_name" />
    <p class="mt-2 line-clamp-3 font-medium wrap-anywhere">{{ task.title }}</p>
    <p v-if="task.blocked_reason" class="mt-2 flex gap-1.5 text-xs text-red-700"><CircleAlert class="mt-px size-3.5 shrink-0" /><span class="line-clamp-2 wrap-anywhere">Kẹt: {{ task.blocked_reason }}</span></p>
    <div class="mt-3 flex min-h-6 items-center gap-2 text-xs text-muted">
      <Flag v-if="task.priority === 'high' && task.status !== 'done'" class="size-3.5 shrink-0 text-amber-700" aria-label="Ưu tiên cao" />
      <span v-if="task.status === 'done'">Xong {{ dm(localDay(task.done_at!)) }}</span>
      <template v-else>
        <span v-if="task.status !== 'todo'" class="whitespace-nowrap">{{ doingText(task) }}</span>
        <span v-if="task.deadline" class="whitespace-nowrap" :class="task.overdue && 'font-medium text-amber-700'">{{ dueText(task.deadline) }}</span>
      </template>
      <Avatar v-if="!hideAssignee" class="ml-auto" :id="task.assignee_id" :name="task.assignee_name" />
    </div>
  </RouterLink>
</template>
