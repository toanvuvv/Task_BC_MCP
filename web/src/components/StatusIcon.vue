<script setup lang="ts">
import { Circle, CircleCheck, CircleDot, CircleEllipsis } from '@lucide/vue';
import type { TaskStatus } from '../lib.ts';
defineProps<{ status: TaskStatus }>();
const ICON = { todo: Circle, doing: CircleDot, review: CircleEllipsis, done: CircleCheck };
const COLOR = { todo: 'text-zinc-400', doing: 'text-primary', review: 'text-amber-600', done: 'text-emerald-600' };
</script>
<template><component :is="ICON[status]" class="size-4 shrink-0" :class="COLOR[status]" aria-hidden="true" /></template>
