<script setup lang="ts">
import { projectColor } from '../lib.ts';
defineProps<{ id: number | null; name: string | null; feature?: string | null }>();
</script>
<template>
  <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted" :title="[name ?? 'Việc lẻ', feature].filter(Boolean).join(' / ')">
    <span class="size-2 shrink-0 rounded-full" :style="{ background: projectColor(id) }" />
    <span class="truncate">{{ name ?? 'Việc lẻ' }}<template v-if="feature"> / {{ feature }}</template></span>
  </span>
</template>
