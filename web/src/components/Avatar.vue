<script setup lang="ts">
defineProps<{ id: number | null; name: string | null; size?: 'sm' | 'md' | 'lg' }>();
const TONES = [
  'bg-emerald-50 text-emerald-700 ring-emerald-200', 'bg-sky-50 text-sky-700 ring-sky-200', 'bg-pink-50 text-pink-700 ring-pink-200',
  'bg-amber-50 text-amber-700 ring-amber-200', 'bg-violet-50 text-violet-700 ring-violet-200', 'bg-indigo-50 text-indigo-700 ring-indigo-200',
];
const SIZE = { sm: 'size-6 text-xs', md: 'size-8 text-sm', lg: 'size-10 text-sm' };
// Người Việt gọi nhau bằng tên, nên lấy chữ đầu của từ cuối.
const initial = (name: string) => name.trim().split(/\s+/).at(-1)!.charAt(0).toLocaleUpperCase('vi');
</script>
<template>
  <span v-if="id && name" :title="name" class="inline-flex shrink-0 items-center justify-center rounded-full font-semibold ring-1" :class="[SIZE[size ?? 'sm'], TONES[(id - 1) % TONES.length]]">{{ initial(name) }}</span>
  <span v-else title="Chưa giao" class="inline-block shrink-0 rounded-full border border-dashed border-foreground/40" :class="SIZE[size ?? 'sm']" />
</template>
