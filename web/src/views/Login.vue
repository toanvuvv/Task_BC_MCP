<script setup lang="ts">
import { SquareKanban } from '@lucide/vue';
import { reactive, ref } from 'vue';
import { api } from '../lib.ts';
const props = defineProps<{ setup: boolean }>();
const emit = defineEmits<{ done: [] }>();
const f = reactive({ code: '', name: '', username: '', password: '' });
const error = ref('');
const busy = ref(false);
async function submit() {
  busy.value = true; error.value = '';
  try {
    await (props.setup ? api('POST', '/setup', f) : api('POST', '/login', { username: f.username, password: f.password }));
    emit('done');
  } catch (e) { error.value = (e as Error).message; }
  busy.value = false;
}
</script>
<template>
  <div class="grid min-h-dvh place-items-center p-4">
    <form class="card w-full max-w-sm space-y-4 p-6" @submit.prevent="submit">
      <div class="mb-6 text-center"><span class="mx-auto mb-3 grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground"><SquareKanban class="size-5" /></span>
        <h1 class="text-xl font-semibold">{{ setup ? 'Tạo tài khoản quản trị' : 'Đăng nhập Byscom Task' }}</h1></div>
      <template v-if="setup">
        <div><label class="label" for="code">Mã cài đặt</label><input id="code" v-model="f.code" class="field" required autocomplete="off" /><p class="mt-1.5 text-xs text-muted">Mã in trong log lúc máy chủ khởi động.</p></div>
        <div><label class="label" for="name">Họ tên</label><input id="name" v-model="f.name" class="field" required autocomplete="name" /></div>
      </template>
      <div><label class="label" for="username">Tên đăng nhập</label><input id="username" v-model="f.username" class="field" required autocomplete="username" autocapitalize="none" /></div>
      <div><label class="label" for="password">Mật khẩu</label><input id="password" v-model="f.password" type="password" class="field" required :minlength="setup ? 8 : undefined" :autocomplete="setup ? 'new-password' : 'current-password'" /></div>
      <p v-if="error" role="alert" class="text-red-600">{{ error }}</p>
      <button class="btn btn-primary w-full" :disabled="busy">{{ setup ? 'Tạo tài khoản' : 'Đăng nhập' }}</button>
    </form>
  </div>
</template>
