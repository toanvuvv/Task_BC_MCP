<script setup lang="ts">
import { Copy, Plus } from '@lucide/vue';
import { computed, reactive, ref } from 'vue';
import Avatar from '../components/Avatar.vue';
import Modal from '../components/Modal.vue';
import PageHead from '../components/PageHead.vue';
import { ago, api, isAdmin, isSolo, scopeUsers, store, teamOf, toast, useLive, write, type User } from '../lib.ts';

interface Key { id: number; name: string; prefix: string; created_at: string; last_used_at: string | null }
const { data: keys } = useLive(() => api<Key[]>('GET', '/me/keys'));
const mcpUrl = `${location.origin}/mcp`;

const keyName = ref('');
const newKey = ref('');
const revoking = ref<Key | null>(null);
async function createKey() { const r = await write<{ key: string }>('POST', '/me/keys', { name: keyName.value }); if (r) { newKey.value = r.key; keyName.value = ''; } }
async function revoke() { if (await write('DELETE', `/me/keys/${revoking.value!.id}`)) toast('Đã thu hồi khoá'); revoking.value = null; }
async function copy(text: string) { try { await navigator.clipboard.writeText(text); toast('Đã chép'); } catch { toast('Trình duyệt không cho chép, hãy bôi đen rồi chép tay', true); } }
const command = computed(() => `claude mcp add --transport http byscom-task ${mcpUrl} --header "Authorization: Bearer ${newKey.value}"`);

const pw = reactive({ current: '', password: '' });
async function changePassword() { if (await write('POST', '/me/password', pw)) { Object.assign(pw, { current: '', password: '' }); toast('Đã đổi mật khẩu, các máy khác đã bị đăng xuất'); } }

const adding = ref(false);
const member = reactive({ name: '', username: '', password: '', role: 'member' });
async function addMember() { if (await write('POST', '/users', member)) { adding.value = false; Object.assign(member, { name: '', username: '', password: '', role: 'member' }); toast('Đã thêm thành viên'); } }
const resetting = ref<User | null>(null);
const resetPw = ref('');
async function reset() { if (await write('PATCH', `/users/${resetting.value!.id}`, { password: resetPw.value })) { resetting.value = null; resetPw.value = ''; toast('Đã đặt lại mật khẩu'); } }
const changing = ref<User | null>(null);
async function changeRole() { const u = changing.value!; if (await write('PATCH', `/users/${u.id}`, { role: u.role === 'admin' ? 'member' : 'admin' })) toast('Đã đổi vai trò'); changing.value = null; }
const teaming = ref<User | null>(null);
const team = ref<number[]>([]);
function openTeam(u: User) { teaming.value = u; team.value = teamOf(u.id).map((m) => m.id); }
// Chỉ một cấp quản lý: bỏ quản trị viên và người đang là quản lý.
const candidates = computed(() => store.users.filter((u) => team.value.includes(u.id) || teamOf(teaming.value!.id).includes(u) || (u.active && u.id !== teaming.value!.id && u.role !== 'admin' && !teamOf(u.id).length)));
async function saveTeam() { if (await write('PUT', `/users/${teaming.value!.id}/team`, { member_ids: team.value })) { teaming.value = null; toast('Đã lưu nhóm'); } }
function roleText(u: User & { manager_ids: number[] }) {
  const n = teamOf(u.id).length;
  if (u.role === 'admin') return n ? `quản trị viên, quản lý ${n} người` : 'quản trị viên';
  if (n) return `quản lý ${n} người`;
  const managers = store.users.filter((m) => u.manager_ids.includes(m.id)).map((m) => m.name);
  return managers.length ? `thành viên, do ${managers.join(', ')} quản lý` : 'thành viên';
}
const locking = ref<User | null>(null);
async function setActive(u: User, active: boolean) { if (await write('PATCH', `/users/${u.id}`, { active })) toast(active ? 'Đã mở khoá' : 'Đã khoá tài khoản'); locking.value = null; }
</script>
<template>
  <PageHead title="Cài đặt" />
  <div class="max-w-3xl space-y-4">
    <section class="card p-5">
      <h2 class="text-base font-semibold">Kết nối AI (MCP)</h2>
      <p class="mt-1 text-muted">AI dùng khoá của bạn để đọc và ghi task dưới tên bạn. Dán địa chỉ và khoá vào Maus, Claude Code hoặc Cursor.</p>
      <div class="mt-4 flex items-center gap-2 rounded-xl bg-background py-1 pr-1 pl-3"><code class="min-w-0 flex-1 truncate">{{ mcpUrl }}</code><button class="btn-icon" aria-label="Chép địa chỉ" @click="copy(mcpUrl)"><Copy class="size-4" /></button></div>
      <ul v-if="keys?.length" class="mt-4 divide-y divide-border-strong"><li v-for="k in keys" :key="k.id" class="flex items-center gap-3 py-3"><div class="min-w-0 flex-1"><p class="truncate font-medium">{{ k.name }}</p><p class="text-xs text-muted"><code>{{ k.prefix }}…</code> {{ k.last_used_at ? `dùng ${ago(k.last_used_at)}` : 'chưa dùng' }}</p></div><button class="btn btn-danger h-9 rounded-lg" @click="revoking = k">Thu hồi</button></li></ul>
      <form class="mt-4 flex gap-2" @submit.prevent="createKey"><input v-model="keyName" class="field" required maxlength="60" aria-label="Tên khoá" placeholder="Tên khoá, ví dụ Maus" /><button class="btn">Tạo khoá</button></form>
    </section>

    <section v-if="!isSolo()" class="card p-5">
      <div class="flex items-center justify-between"><h2 class="text-base font-semibold">{{ isAdmin() ? 'Thành viên' : 'Nhóm của tôi' }}</h2><button v-if="isAdmin()" class="btn" @click="adding = true"><Plus class="size-4" />Thêm</button></div>
      <ul class="mt-3 divide-y divide-border-strong"><li v-for="u in scopeUsers()" :key="u.id" class="flex flex-wrap items-center gap-3 py-3"><Avatar :id="u.id" :name="u.name" size="md" /><div class="min-w-0 flex-1 basis-40"><p class="truncate font-medium">{{ u.name }}</p><p class="text-xs text-muted">{{ u.username }}, {{ roleText(u) }}{{ u.active ? '' : ', đã khoá' }}</p></div>
        <button v-if="isAdmin() && u.active && !u.manager_ids.length" class="btn h-9 rounded-lg px-3" @click="openTeam(u)">Chọn nhóm</button>
        <template v-if="isAdmin() && u.id !== store.me!.id"><button class="btn h-9 rounded-lg px-3" @click="changing = u">{{ u.role === 'admin' ? 'Hạ xuống thành viên' : 'Lên quản trị viên' }}</button><button class="btn h-9 rounded-lg px-3" @click="resetting = u">Đặt lại mật khẩu</button><button v-if="u.active" class="btn btn-danger h-9 rounded-lg px-3" @click="locking = u">Khoá</button><button v-else class="btn h-9 rounded-lg px-3" @click="setActive(u, true)">Mở khoá</button></template></li></ul>
    </section>

    <section class="card p-5"><h2 class="text-base font-semibold">Đổi mật khẩu</h2>
      <form class="mt-4 grid items-end gap-4 sm:grid-cols-[1fr_1fr_auto]" @submit.prevent="changePassword"><div><label class="label" for="pw1">Mật khẩu hiện tại</label><input id="pw1" v-model="pw.current" type="password" class="field" required autocomplete="current-password" /></div><div><label class="label" for="pw2">Mật khẩu mới</label><input id="pw2" v-model="pw.password" type="password" class="field" required minlength="8" autocomplete="new-password" /></div><button class="btn">Đổi</button></form></section>
  </div>

  <Modal v-if="newKey" title="Khoá mới" @close="newKey = ''"><p class="mt-2 text-muted">Khoá chỉ hiện một lần. Chép lại trước khi đóng.</p>
    <div class="mt-4 flex items-center gap-2 rounded-xl bg-background py-1 pr-1 pl-3"><code class="min-w-0 flex-1 wrap-anywhere">{{ newKey }}</code><button class="btn-icon" aria-label="Chép khoá" @click="copy(newKey)"><Copy class="size-4" /></button></div>
    <p class="mt-4 mb-1.5 font-medium">Lệnh thêm vào Maus hoặc Claude Code</p><div class="flex items-start gap-2 rounded-xl bg-background py-1 pr-1 pl-3"><code class="min-w-0 flex-1 py-1.5 text-xs wrap-anywhere">{{ command }}</code><button class="btn-icon" aria-label="Chép lệnh" @click="copy(command)"><Copy class="size-4" /></button></div>
    <div class="mt-6 flex justify-end"><button class="btn btn-primary" @click="newKey = ''">Đã chép</button></div></Modal>
  <Modal v-if="revoking" :title="`Thu hồi khoá “${revoking.name}”?`" @close="revoking = null"><p class="mt-2 text-muted">AI đang dùng khoá này sẽ mất quyền truy cập ngay.</p><div class="mt-6 flex justify-end gap-2"><button class="btn" @click="revoking = null">Huỷ</button><button class="btn btn-danger" @click="revoke">Thu hồi</button></div></Modal>
  <Modal v-if="changing" :title="changing.role === 'admin' ? `Hạ ${changing.name} xuống thành viên?` : `Cho ${changing.name} làm quản trị viên?`" @close="changing = null"><p class="mt-2 text-muted">{{ changing.role === 'admin' ? 'Người này không còn xoá được dữ liệu và quản lý tài khoản.' : 'Người này sẽ xoá được task, feature, project và quản lý mọi tài khoản.' }}</p><div class="mt-6 flex justify-end gap-2"><button class="btn" @click="changing = null">Huỷ</button><button class="btn btn-primary" @click="changeRole">Đổi vai trò</button></div></Modal>
  <Modal v-if="teaming" :title="`${teaming.name} quản lý những ai?`" @close="teaming = null"><form @submit.prevent="saveTeam">
    <p class="mt-2 text-muted">Quản lý xem, giao, sửa và xoá được task của những người được chọn. Những người đó vẫn tự làm và tự chuyển xong việc của mình, nhưng không tự đổi hạn.</p>
    <ul class="mt-4 max-h-80 overflow-y-auto"><li v-for="u in candidates" :key="u.id"><label class="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-item-hover"><input v-model="team" type="checkbox" :value="u.id" class="size-4 accent-primary" /><Avatar :id="u.id" :name="u.name" /><span class="min-w-0 flex-1 truncate">{{ u.name }}{{ u.active ? '' : ' (đã khoá)' }}</span></label></li></ul>
    <p v-if="!candidates.length" class="mt-4 text-muted">Không còn ai để chọn: quản trị viên và quản lý khác không nằm dưới quản lý được.</p>
    <div class="mt-6 flex justify-end gap-2"><button type="button" class="btn" @click="teaming = null">Huỷ</button><button class="btn btn-primary">Lưu</button></div></form></Modal>
  <Modal v-if="locking" :title="`Khoá tài khoản ${locking.name}?`" @close="locking = null"><p class="mt-2 text-muted">Người này bị đăng xuất và khoá MCP của họ ngừng chạy. Task cũ vẫn giữ nguyên.</p><div class="mt-6 flex justify-end gap-2"><button class="btn" @click="locking = null">Huỷ</button><button class="btn btn-danger" @click="setActive(locking, false)">Khoá</button></div></Modal>
  <Modal v-if="resetting" :title="`Đặt lại mật khẩu cho ${resetting.name}`" @close="resetting = null"><form class="mt-5" @submit.prevent="reset"><label class="label" for="rp">Mật khẩu mới</label><input id="rp" v-model="resetPw" class="field" required minlength="8" autocomplete="off" /><div class="mt-6 flex justify-end gap-2"><button type="button" class="btn" @click="resetting = null">Huỷ</button><button class="btn btn-primary">Đặt lại</button></div></form></Modal>
  <Modal v-if="adding" title="Thêm thành viên" @close="adding = false"><form class="mt-5 space-y-4" @submit.prevent="addMember">
    <div><label class="label" for="m1">Họ tên</label><input id="m1" v-model="member.name" class="field" required maxlength="80" /></div><div><label class="label" for="m2">Tên đăng nhập</label><input id="m2" v-model="member.username" class="field" required autocapitalize="none" autocomplete="off" /></div><div><label class="label" for="m3">Mật khẩu tạm</label><input id="m3" v-model="member.password" class="field" required minlength="8" autocomplete="off" /></div>
    <div><label class="label" for="m4">Vai trò</label><select id="m4" v-model="member.role" class="field"><option value="member">Thành viên</option><option value="admin">Quản trị viên</option></select></div>
    <div class="flex justify-end gap-2 pt-2"><button type="button" class="btn" @click="adding = false">Huỷ</button><button class="btn btn-primary">Thêm</button></div></form></Modal>
</template>
