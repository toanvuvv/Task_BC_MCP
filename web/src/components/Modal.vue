<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue';
defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();
const el = useTemplateRef<HTMLDialogElement>('el');
onMounted(() => el.value!.showModal());
</script>
<template>
  <dialog ref="el" class="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border bg-surface p-5 text-foreground shadow-modal backdrop:bg-black/30 sm:p-6" @cancel.prevent="emit('close')" @mousedown.self="emit('close')">
    <h2 class="text-base font-semibold wrap-anywhere">{{ title }}</h2>
    <slot />
  </dialog>
</template>
