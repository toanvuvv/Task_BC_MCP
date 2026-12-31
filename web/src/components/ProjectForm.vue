<script setup lang="ts">
import { reactive, ref } from 'vue';
import { activeUsers, isAdmin, isSolo, PROJECT_STATUS, store, write, type Project } from '../lib.ts';
import Modal from './Modal.vue';
const props = defineProps<{ project?: Project }>();
const emit = defineEmits<{ close: []; saved: [Project] }>();
const p = props.project;
const f = reactive({ name: p?.name ?? '', description: p?.description ?? '', status: p?.status ?? 'active', owner_id: p ? p.owner_id : store.me!.id, deadline: p?.deadline ?? '' });
const busy = ref(false);
async function save() {
  busy.value = true;
  const data = { ...f, deadline: f.deadline || null };
  const out = await (p ? write<Project>('PATCH', `/projects/${p.id}`, data) : write<Project>('POST', '/projects', data));
  busy.value = false;
  if (out) emit('saved', out);
}
</script>
<template>
  <Modal :title="p ? 'Sửa project' : 'Tạo project'" @close="emit('close')">
    <form class="mt-5 space-y-4" @submit.prevent="save">
      <div><label class="label" for="p-name">Tên project</label><input id="p-name" v-model="f.name" class="field" required maxlength="200" autofocus /></div>
      <div><label class="label" for="p-desc">Mô tả</label><textarea id="p-desc" v-model="f.description" class="field" rows="3" /></div>
      <div class="grid gap-4 sm:grid-cols-2">
        <div v-if="!isSolo()"><label class="label" for="p-owner">Phụ trách</label><select id="p-owner" v-model="f.owner_id" class="field"><option v-if="isAdmin()" :value="null">Chưa có</option><option v-for="u in activeUsers()" :key="u.id" :value="u.id">{{ u.name }}</option></select></div>
        <div><label class="label" for="p-due">Hạn</label><input id="p-due" v-model="f.deadline" type="date" class="field" /></div>
      </div>
      <div v-if="p"><label class="label" for="p-status">Trạng thái</label><select id="p-status" v-model="f.status" class="field"><option v-for="(l, s) in PROJECT_STATUS" :key="s" :value="s">{{ l }}</option></select></div>
      <div class="flex justify-end gap-2 pt-2"><button type="button" class="btn" @click="emit('close')">Huỷ</button><button class="btn btn-primary" :disabled="busy">{{ p ? 'Lưu' : 'Tạo project' }}</button></div>
    </form>
  </Modal>
</template>
