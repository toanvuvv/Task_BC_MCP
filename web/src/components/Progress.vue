<script setup lang="ts">
import { percent } from '../lib.ts';
defineProps<{ total: number; done: number; color?: string }>();
</script>
<template>
  <div class="h-1.5 overflow-hidden rounded-full bg-secondary" role="progressbar" :aria-valuenow="percent({ total, done })" aria-valuemin="0" aria-valuemax="100">
    <div class="h-full rounded-full bg-primary transition-[width] duration-300" :style="{ width: `${percent({ total, done })}%`, background: color }" />
  </div>
</template>
