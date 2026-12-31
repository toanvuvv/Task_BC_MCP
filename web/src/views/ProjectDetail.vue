<script setup lang="ts">
import { ChevronRight, Pencil, Plus, Trash2 } from '@lucide/vue';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Avatar from '../components/Avatar.vue';
import Modal from '../components/Modal.vue';
import Progress from '../components/Progress.vue';
import ProjectForm from '../components/ProjectForm.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { api, canEditProject, dm, doingText, dueText, FEATURE_STATUS, FEATURE_TONE, localDay, percent, PROJECT_STATUS, PROJECT_TONE, projectColor, store, toast, useLive, write, type Feature, type ProjectDetail, type Task } from '../lib.ts';

const route = useRoute();
const router = useRouter();
const id = computed(() => Number(route.params.id));
const { data, error } = useLive(async () => {
  const [project, tasks] = await Promise.all([api<ProjectDetail>('GET', `/projects/${id.value}`), api<{ items: Task[] }>('GET', `/tasks?project_id=${id.value}`)]);
  return { project, tasks: tasks.items };
}, () => id.value);
const project = computed(() => data.value?.project);

const loose = computed(() => (data.value?.tasks ?? []).filter((t) => !t.feature_id));
// ?f=<id> là feature đang mở, ?f=0 là nhóm task không thuộc feature.
const selectedId = computed(() => (route.query.f !== undefined ? Number(route.query.f) : (project.value?.features[0]?.id ?? 0)));
const feature = computed(() => project.value?.features.find((f) => f.id === selectedId.value));
const tasks = computed(() => (feature.value ? data.value!.tasks.filter((t) => t.feature_id === feature.value!.id) : loose.value));
const spec = computed(() => (feature.value?.spec ? DOMPurify.sanitize(marked.parse(feature.value.spec, { async: false })) : ''));
const pick = (f: number) => router.replace({ query: { f } });

const editingProject = ref(false);
const confirming = ref<'project' | 'feature' | null>(null);
const adding = ref(false);
const newName = ref('');
const editing = ref(false);
const draft = reactive({ name: '', spec: '' });
watch(selectedId, () => { editing.value = false; });
function edit(f: Feature) { Object.assign(draft, { name: f.name, spec: f.spec }); editing.value = true; }
async function saveFeature() { if (await write('PATCH', `/features/${feature.value!.id}`, draft)) { editing.value = false; toast('Đã lưu spec'); } }
async function addFeature() {
  const f = await write<Feature>('POST', '/features', { project_id: id.value, name: newName.value });
  if (f) { adding.value = false; newName.value = ''; pick(f.id); }
}
async function remove() {
  if (confirming.value === 'project') { if (await write('DELETE', `/projects/${id.value}`)) return router.push('/projects'); }
  else if (await write('DELETE', `/features/${feature.value!.id}`)) router.replace({ query: {} });
  confirming.value = null;
}
</script>
<template>
  <p v-if="error" class="mb-4 text-red-700">{{ error }}</p>
  <p v-if="!project && !error" class="text-muted">Đang tải…</p>
  <template v-if="project">
    <nav class="mb-3 flex items-center gap-1 text-muted" aria-label="Đường dẫn"><RouterLink to="/projects" class="hover:text-foreground">Project</RouterLink><ChevronRight class="size-4" /><span class="truncate text-foreground">{{ project.name }}</span></nav>
    <header class="card mb-4 p-5">
      <div class="flex flex-wrap items-start gap-3"><span class="mt-2 size-3 shrink-0 rounded-full" :style="{ background: projectColor(project.id) }" />
        <div class="min-w-0 flex-1 basis-60"><h1 class="text-lg font-semibold wrap-anywhere">{{ project.name }}</h1><p v-if="project.description" class="mt-1 max-w-[75ch] text-muted whitespace-pre-line wrap-anywhere">{{ project.description }}</p></div>
        <div class="flex gap-2"><button v-if="!project.total && canEditProject(project)" class="btn btn-danger" @click="confirming = 'project'">Xoá</button><button v-if="canEditProject(project)" class="btn" @click="editingProject = true"><Pencil class="size-4" />Sửa</button></div></div>
      <div class="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
        <span class="badge" :class="PROJECT_TONE[project.status]">{{ PROJECT_STATUS[project.status] }}</span>
        <span v-if="project.owner_name" class="flex items-center gap-2"><Avatar :id="project.owner_id" :name="project.owner_name" />{{ project.owner_name }}</span>
        <span v-if="project.deadline && project.status !== 'done'" class="text-muted">{{ dueText(project.deadline) }}</span>
        <div class="flex min-w-56 flex-1 items-center gap-3"><Progress class="flex-1" :total="project.total" :done="project.done" :color="projectColor(project.id)" /><span class="tabular-nums"><b class="font-semibold">{{ percent(project) }}%</b> <span class="text-muted">{{ project.done }}/{{ project.total }}</span></span></div>
      </div>
    </header>

    <div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
      <section class="card p-3">
        <div class="mb-1 flex h-9 items-center justify-between pl-3"><h2 class="font-semibold">Feature</h2><button v-if="canEditProject(project)" class="btn-icon" aria-label="Thêm feature" @click="adding = true"><Plus class="size-4" /></button></div>
        <div class="flex flex-col gap-1">
          <button v-for="f in project.features" :key="f.id" class="rounded-xl px-3 py-2.5 text-left outline-hidden transition-colors" :class="f.id === selectedId ? 'bg-primary-light' : 'hover:bg-item-hover'" :aria-pressed="f.id === selectedId" @click="pick(f.id)">
            <span class="mb-2 flex items-baseline gap-2"><span class="line-clamp-2 min-w-0 flex-1 font-medium wrap-anywhere">{{ f.name }}</span><span class="text-xs text-foreground/70 tabular-nums">{{ f.done }}/{{ f.total }}</span></span>
            <Progress :total="f.total" :done="f.done" :color="projectColor(project.id)" />
          </button>
          <button v-if="loose.length || !project.features.length" class="flex rounded-xl px-3 py-2.5 text-left outline-hidden transition-colors" :class="!feature ? 'bg-primary-light' : 'hover:bg-item-hover'" @click="pick(0)"><span class="flex-1">Task không thuộc feature</span><span class="text-xs text-foreground/70 tabular-nums">{{ loose.length }}</span></button>
        </div>
        <form v-if="adding" class="mt-2 space-y-2 p-1" @submit.prevent="addFeature"><input v-model="newName" class="field" required maxlength="200" aria-label="Tên feature" placeholder="Tên feature" :ref="(el) => (el as HTMLElement | null)?.focus()" @keydown.esc="adding = false" /><div class="flex justify-end gap-2"><button type="button" class="btn" @click="adding = false">Huỷ</button><button class="btn btn-primary">Thêm</button></div></form>
      </section>

      <div class="min-w-0 space-y-4">
        <section v-if="feature" class="card p-5">
          <form v-if="editing" class="space-y-4" @submit.prevent="saveFeature">
            <div><label class="label" for="f-name">Tên feature</label><input id="f-name" v-model="draft.name" class="field" required maxlength="200" /></div>
            <div><label class="label" for="f-spec">Spec (markdown)</label><textarea id="f-spec" v-model="draft.spec" class="field font-mono" rows="16" placeholder="## Mục tiêu&#10;&#10;## Yêu cầu&#10;- &#10;&#10;## Xong khi" /></div>
            <div class="flex justify-end gap-2"><button type="button" class="btn" @click="editing = false">Huỷ</button><button class="btn btn-primary">Lưu</button></div>
          </form>
          <template v-else>
            <div class="mb-4 flex flex-wrap items-center gap-2"><h2 class="min-w-0 text-base font-semibold wrap-anywhere">{{ feature.name }}</h2><span class="badge" :class="FEATURE_TONE[feature.status]">{{ FEATURE_STATUS[feature.status] }}</span>
              <span class="ml-auto flex"><button v-if="canEditProject(project)" class="btn-icon" aria-label="Sửa spec" title="Sửa spec" @click="edit(feature)"><Pencil class="size-4" /></button><button v-if="canEditProject(project)" class="btn-icon hover:text-rose-700" aria-label="Xoá feature" title="Xoá feature" @click="confirming = 'feature'"><Trash2 class="size-4" /></button></span></div>
            <div v-if="spec" class="prose-spec max-w-[75ch]" v-html="spec" />
            <div v-else class="empty"><p class="mb-3">Chưa có spec</p><button v-if="canEditProject(project)" class="btn" @click="edit(feature)">Viết spec</button></div>
          </template>
        </section>
        <section class="card p-3">
          <div class="mb-1 flex h-9 items-center justify-between pl-3"><h2 class="font-semibold">Task <span class="font-normal text-muted">{{ tasks.length }}</span></h2><button class="btn-icon" aria-label="Thêm task" @click="store.draft = { project_id: project.id, feature_id: feature?.id ?? null }"><Plus class="size-4" /></button></div>
          <div class="flex flex-col gap-1">
            <RouterLink v-for="t in tasks" :key="t.id" :to="{ query: { ...route.query, task: t.id } }" class="flex items-center gap-3 rounded-xl px-3 py-2.5 outline-hidden transition-colors hover:bg-item-hover focus-visible:bg-item-hover">
              <StatusIcon :status="t.status" /><span class="min-w-0 flex-1 wrap-anywhere" :class="t.status === 'done' && 'text-muted'">{{ t.title }}</span>
              <span class="shrink-0 text-right text-xs text-muted max-sm:hidden">
                <template v-if="t.status === 'done'">Xong {{ dm(localDay(t.done_at!)) }}</template>
                <span v-else-if="t.blocked_reason" class="font-medium text-red-700">Bị kẹt</span>
                <span v-else-if="t.deadline" :class="t.overdue && 'font-medium text-amber-700'">{{ dueText(t.deadline) }}</span>
                <template v-else-if="t.status !== 'todo'">{{ doingText(t) }}</template>
              </span><Avatar :id="t.assignee_id" :name="t.assignee_name" />
            </RouterLink>
          </div>
          <p v-if="!tasks.length" class="px-3 py-4 text-muted">Chưa có task nào.</p>
        </section>
      </div>
    </div>
    <ProjectForm v-if="editingProject" :project="project" @close="editingProject = false" @saved="editingProject = false" />
    <Modal v-if="confirming" :title="confirming === 'project' ? `Xoá project “${project.name}”?` : `Xoá feature “${feature!.name}”?`" @close="confirming = null">
      <p class="mt-2 text-muted">{{ confirming === 'project' ? 'Mọi feature và spec trong project sẽ mất hẳn.' : 'Spec sẽ mất hẳn. Task của feature này vẫn ở lại project.' }}</p>
      <div class="mt-6 flex justify-end gap-2"><button class="btn" @click="confirming = null">Huỷ</button><button class="btn btn-danger" @click="remove">Xoá</button></div>
    </Modal>
  </template>
</template>
