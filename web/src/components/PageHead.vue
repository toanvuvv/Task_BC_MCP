<script setup lang="ts">
defineProps<{ title: string; hint?: string }>();
</script>
<template>
  <div class="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
    <div class="min-w-24 flex-1"><h1 class="text-xl font-semibold">{{ title }}</h1><p v-if="hint" class="mt-0.5 text-muted">{{ hint }}</p></div>
    <slot />
  </div>
</template>
