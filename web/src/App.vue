<script setup lang="ts">
import { ChartColumn, CircleCheck, FolderKanban, House, LogOut, Plus, Settings, SquareKanban } from '@lucide/vue';
import { onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import Avatar from './components/Avatar.vue';
import TaskPanel from './components/TaskPanel.vue';
import { api, loadShared, store, toast, type User } from './lib.ts';
import Login from './views/Login.vue';

const NAV = [
  { to: '/', label: 'Tổng quan', short: 'Tổng quan', icon: House },
  { to: '/tasks', label: 'Task', short: 'Task', icon: SquareKanban },
  { to: '/projects', label: 'Project', short: 'Project', icon: FolderKanban },
  { to: '/done', label: 'Hoàn thành', short: 'Xong', icon: CircleCheck },
  { to: '/dashboard', label: 'Dashboard', short: 'Báo cáo', icon: ChartColumn },
  { to: '/settings', label: 'Cài đặt', short: 'Cài đặt', icon: Settings },
];
const route = useRoute();
const isActive = (to: string) => (to === '/' ? route.path === '/' : route.path.startsWith(to));
const ready = ref(false);
const failed = ref(false);
const needsSetup = ref(false);

async function boot() {
  try {
    const s = await api<{ needs_setup: boolean; user: User | null }>('GET', '/session');
    needsSetup.value = s.needs_setup;
    if (s.user) await loadShared();
    store.me = s.user;
    failed.value = false;
    ready.value = true;
  } catch { failed.value = true; }
}
async function logout() {
  await api('POST', '/logout').catch(() => {});
  store.me = null;
}
onMounted(boot);
watch(() => store.version, () => { if (store.me) loadShared().catch((e) => toast(e.message, true)); });
</script>

<template>
  <div v-if="failed" class="grid min-h-dvh place-items-center p-6 text-center">
    <div><p class="mb-4">Không kết nối được máy chủ.</p><button class="btn" @click="boot">Thử lại</button></div>
  </div>
  <Login v-else-if="ready && !store.me" :setup="needsSetup" @done="boot" />
  <div v-else-if="ready" class="flex min-h-dvh">
    <aside class="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col bg-surface lg:flex">
      <div class="flex h-16 items-center gap-2.5 border-b border-border px-6 text-base font-semibold">
        <span class="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground"><SquareKanban class="size-4" /></span>Byscom Task
      </div>
      <div class="px-3 pt-4"><button class="btn btn-primary w-full" @click="store.draft = {}"><Plus class="size-4" />Tạo task</button></div>
      <nav class="flex flex-1 flex-col gap-1 p-3">
        <RouterLink v-for="n in NAV" :key="n.to" :to="n.to" class="flex h-10 items-center gap-2.5 rounded-xl px-3 outline-hidden transition-colors"
          :class="isActive(n.to) ? 'bg-primary-light font-medium text-primary' : 'text-foreground/70 hover:bg-item-hover hover:text-foreground'">
          <component :is="n.icon" class="size-4 shrink-0" />{{ n.label }}
        </RouterLink>
      </nav>
      <div class="m-3 flex items-center gap-2.5 px-3 py-2">
        <Avatar :id="store.me!.id" :name="store.me!.name" size="md" />
        <span class="min-w-0 flex-1 truncate font-medium" :title="store.me!.name">{{ store.me!.name }}</span>
        <button class="btn-icon" aria-label="Đăng xuất" title="Đăng xuất" @click="logout"><LogOut class="size-4" /></button>
      </div>
    </aside>

    <main class="min-w-0 flex-1 p-4 pb-24 sm:p-6 sm:pb-24 lg:pb-6"><RouterView /></main>

    <button class="btn btn-primary fixed right-4 bottom-20 z-10 size-12 rounded-full px-0 shadow-popover lg:hidden" aria-label="Tạo task" @click="store.draft = {}"><Plus class="size-5" /></button>
    <nav class="fixed inset-x-0 bottom-0 z-10 flex border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
      <RouterLink v-for="n in NAV" :key="n.to" :to="n.to" class="flex h-14 flex-1 flex-col items-center justify-center gap-1 text-xs" :class="isActive(n.to) ? 'font-medium text-primary' : 'text-foreground/70'">
        <component :is="n.icon" class="size-5" />{{ n.short }}
      </RouterLink>
    </nav>
    <TaskPanel />
  </div>

  <Transition name="fade">
    <div v-if="store.toast" role="status" popover="manual" :ref="(el) => (el as HTMLElement | null)?.showPopover?.()"
      class="inset-auto right-4 bottom-20 m-0 max-w-sm rounded-xl border border-border bg-surface-overlay px-4 py-3 font-medium shadow-popover lg:bottom-6" :class="store.toast.error && 'text-red-700'">{{ store.toast.text }}</div>
  </Transition>
</template>
