<template>
  <q-page class="page">
    <PageHeader title="Capture Inbox" subtitle="Unprocessed thoughts, ready to organize.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Open quick capture" @click="ui.quickAdd('note')">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div class="stack">
      <div class="inbox-toolbar clay-card">
        <div class="inbox-tabs" role="tablist" aria-label="Inbox view">
          <button type="button" role="tab" :aria-selected="store.filter === 'inbox'" class="inbox-tab" :class="{ active: store.filter === 'inbox' }" @click="setFilter('inbox')">
            <Inbox :size="15" /> Inbox <span class="badge">{{ store.inboxCount }}</span>
          </button>
          <button type="button" role="tab" :aria-selected="store.filter === 'archived'" class="inbox-tab" :class="{ active: store.filter === 'archived' }" @click="setFilter('archived')">
            <Archive :size="15" /> Archived
          </button>
        </div>
        <div class="inbox-filters">
          <label class="inbox-search">
            <Search :size="16" />
            <input v-model="store.search" type="search" placeholder="Search captures" aria-label="Search captures" @input="debouncedLoad" />
          </label>
          <select v-model="store.type" class="field-select inbox-type" aria-label="Filter by capture type" @change="store.load()">
            <option value="all">All types</option>
            <option v-for="item in CAPTURE_TYPES" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </div>
      </div>

      <div v-if="store.loading && !store.loaded" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Loading captures…</p>
      </div>

      <ClayCard v-else-if="store.error && !store.loaded" padding="lg" class="center">
        <div class="empty-state">
          <p class="empty-state__title">Could not load captures</p>
          <p class="empty-state__text">{{ store.error }}</p>
          <button type="button" class="btn btn-primary btn-sm" @click="store.load()">Try again</button>
        </div>
      </ClayCard>

      <div v-else-if="!store.captures.length" class="clay-card inbox-empty">
        <div class="empty-state">
          <div class="empty-state__icon" style="background: var(--lavender); color: var(--tone-ink)">
            <Inbox :size="28" />
          </div>
          <p class="empty-state__title">{{ store.filter === 'archived' ? 'Nothing archived' : 'Your inbox is clear' }}</p>
          <p class="empty-state__text">
            Notes, ideas and captures saved for later appear here. Open Quick Capture to add one.
          </p>
          <button type="button" class="btn btn-primary btn-sm" @click="ui.quickAdd('note')">
            <Plus :size="15" /> Quick capture
          </button>
        </div>
      </div>

      <div v-else class="inbox-list">
        <article v-for="capture in store.captures" :key="capture.id" class="clay-card inbox-item" :class="{ 'is-busy': store.busyId === capture.id }">
          <header class="inbox-item__head">
            <span class="icon-bubble icon-bubble--sm" style="background: var(--surface-strong); color: var(--tone-ink)">
              <component :is="typeIcon(capture.capture_type)" :size="16" />
            </span>
            <div class="grow" style="min-width: 0">
              <p class="inbox-item__title">{{ capture.title || 'Untitled capture' }}</p>
              <p class="tiny">
                {{ typeLabel(capture.capture_type) }} · {{ formatStamp(capture.captured_at) }}
                <template v-if="capture.category"> · {{ capture.category }}</template>
              </p>
            </div>
            <span v-if="capture.related_goal_id" class="badge">Goal linked</span>
          </header>

          <p v-if="capture.content && capture.content !== capture.title" class="inbox-item__content">{{ capture.content }}</p>
          <div v-if="capture.tags.length" class="inbox-tags">
            <span v-for="tag in capture.tags" :key="tag" class="badge">#{{ tag }}</span>
          </div>

          <div v-if="store.filter === 'inbox'" class="inbox-item__actions">
            <button type="button" class="btn btn-sm btn-primary" :disabled="Boolean(store.busyId)" @click="store.convertToTask(capture.id, { category: capture.category || '' })">
              <ListTodo :size="15" /> Convert to task
            </button>
            <button type="button" class="btn btn-sm" :disabled="Boolean(store.busyId)" @click="store.convertToJournal(capture.id)">
              <NotebookPen :size="15" /> To journal
            </button>
            <button v-if="capture.capture_type !== 'note'" type="button" class="btn btn-sm" :disabled="Boolean(store.busyId)" @click="store.convertToNote(capture.id)">
              <StickyNote :size="15" /> Save as note
            </button>
            <button type="button" class="icon-btn icon-btn--sm" aria-label="Edit capture" @click="openEdit(capture)">
              <Pencil :size="16" />
            </button>
            <button type="button" class="icon-btn icon-btn--sm" aria-label="Archive capture" @click="store.archive(capture.id)">
              <Archive :size="16" />
            </button>
            <template v-if="confirmDeleteId === capture.id">
              <button type="button" class="btn btn-sm inbox-danger" @click="removeCapture(capture.id)">Delete</button>
              <button type="button" class="btn btn-sm" @click="confirmDeleteId = null">Cancel</button>
            </template>
            <button v-else type="button" class="icon-btn icon-btn--sm inbox-danger" aria-label="Delete capture" @click="confirmDeleteId = capture.id">
              <Trash2 :size="16" />
            </button>
          </div>

          <div v-else class="inbox-item__actions">
            <button type="button" class="btn btn-sm" :disabled="Boolean(store.busyId)" @click="store.restore(capture.id)">
              <RotateCcw :size="15" /> Move back to inbox
            </button>
            <button type="button" class="icon-btn icon-btn--sm inbox-danger" aria-label="Delete capture" @click="removeCapture(capture.id)">
              <Trash2 :size="16" />
            </button>
          </div>
        </article>
      </div>
    </div>

    <!-- Edit capture sheet -->
    <ClaySheet v-model="editOpen" title="Edit capture" subtitle="Assign a category, link a goal, or tidy the details.">
      <form v-if="editForm.id" id="inbox-edit-form" novalidate @submit.prevent="saveEdit">
        <label class="field">
          <span class="field-label">Type</span>
          <select v-model="editForm.capture_type" class="field-select">
            <option v-for="item in CAPTURE_TYPES" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Title</span>
          <input v-model.trim="editForm.title" class="field-input" type="text" maxlength="160" />
        </label>
        <label class="field">
          <span class="field-label">Content</span>
          <textarea v-model.trim="editForm.content" class="field-textarea" rows="4" maxlength="4000"></textarea>
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Category</span>
            <input v-model.trim="editForm.category" class="field-input" type="text" maxlength="60" placeholder="Personal" />
          </label>
          <label class="field">
            <span class="field-label">Tags</span>
            <input v-model.trim="editForm.tags" class="field-input" type="text" maxlength="200" placeholder="work, ideas" />
          </label>
        </div>
        <label class="field" style="margin-bottom: 0">
          <span class="field-label">Related goal</span>
          <select v-model="editForm.related_goal_id" class="field-select">
            <option value="">No goal</option>
            <option v-for="goal in goals" :key="goal.id" :value="String(goal.id)">{{ goal.title }}</option>
          </select>
        </label>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="editOpen = false">Cancel</button>
        <button type="submit" form="inbox-edit-form" class="btn btn-primary" :disabled="Boolean(store.busyId)">Save changes</button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { reactive, ref, onMounted, onBeforeUnmount, watch } from 'vue'
import {
  Inbox, Plus, Search, Archive, Trash2, RotateCcw, ListTodo, NotebookPen, StickyNote,
  Pencil, Lightbulb, Bell, Receipt, Flame, CalendarClock
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import { useQuickCaptureStore } from 'src/stores/quickCapture'
import { useUiStore } from 'src/stores/ui'
import { CAPTURE_TYPES, CAPTURE_TYPE_LABELS } from 'src/services/QuickCaptureService'
import { getGoalsWithMilestones } from 'src/services/GoalService'
import { formatTimestamp } from 'src/utils/dates'

const store = useQuickCaptureStore()
const ui = useUiStore()
const goals = ref([])
const editOpen = ref(false)
const confirmDeleteId = ref(null)
const editForm = reactive({
  id: null, capture_type: 'note', title: '', content: '', category: '', tags: '', related_goal_id: ''
})
let searchTimer = null

function typeLabel(type) {
  return CAPTURE_TYPE_LABELS[type] || type
}

function typeIcon(type) {
  return {
    task: ListTodo, note: StickyNote, reminder: Bell, idea: Lightbulb,
    journal: NotebookPen, expense: Receipt, habit: Flame, event: CalendarClock
  }[type] || StickyNote
}

function formatStamp(value) {
  if (!value) return ''
  try {
    return formatTimestamp(value, 'DD/MM/YYYY', '12h')
  } catch {
    return String(value).slice(0, 16).replace('T', ' ')
  }
}

function setFilter(filter) {
  store.filter = filter
  confirmDeleteId.value = null
  store.load()
}

function debouncedLoad() {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => store.load(), 220)
}

function openEdit(capture) {
  Object.assign(editForm, {
    id: capture.id,
    capture_type: capture.capture_type,
    title: capture.title || '',
    content: capture.content || '',
    category: capture.category || '',
    tags: (capture.tags || []).join(', '),
    related_goal_id: capture.related_goal_id ? String(capture.related_goal_id) : ''
  })
  editOpen.value = true
}

async function saveEdit() {
  await store.update(editForm.id, {
    capture_type: editForm.capture_type,
    title: editForm.title,
    content: editForm.content,
    category: editForm.category,
    tags: editForm.tags,
    related_goal_id: editForm.related_goal_id || null
  })
  editOpen.value = false
}

async function removeCapture(id) {
  confirmDeleteId.value = null
  await store.remove(id)
}

onMounted(async () => {
  await store.load()
  try {
    goals.value = (await getGoalsWithMilestones()).filter(goal => !['completed', 'archived', 'cancelled'].includes(String(goal.status || 'active')))
  } catch {
    goals.value = []
  }
})

watch(
  () => ui.quickAddOpen,
  async (open, wasOpen) => {
    if (wasOpen && !open) await store.load()
  }
)

onBeforeUnmount(() => clearTimeout(clearTimeout))
</script>

<style scoped>
.inbox-toolbar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-radius: 20px;
}

.inbox-tabs {
  display: flex;
  gap: 6px;
}

.inbox-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 12px;
  border: 0;
  border-radius: 12px;
  background: var(--surface-strong);
  color: var(--text-soft);
  font: inherit;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

.inbox-tab.active {
  color: var(--text);
  box-shadow: var(--clay-inset), 0 0 0 2px rgba(169, 120, 98, 0.2);
}

.inbox-filters {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.inbox-search {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 1;
  min-width: 170px;
  min-height: 42px;
  padding: 0 11px;
  border-radius: 14px;
  background: var(--input-bg);
  box-shadow: var(--clay-inset);
  color: var(--text-soft);
}

.inbox-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 0.82rem;
  color: var(--text);
  outline: none;
}

.inbox-type {
  max-width: 150px;
}

.inbox-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.inbox-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 13px 14px;
  border-radius: 20px;
}

.inbox-item.is-busy {
  opacity: 0.65;
  pointer-events: none;
}

.inbox-item__head {
  display: flex;
  align-items: flex-start;
  gap: 9px;
}

.inbox-item__title {
  margin: 0;
  font-size: 0.9rem;
  font-weight: 800;
  color: var(--text);
  word-break: break-word;
}

.inbox-item__content {
  margin: 0;
  font-size: 0.8rem;
  line-height: 1.45;
  color: var(--text-soft);
  white-space: pre-wrap;
  word-break: break-word;
}

.inbox-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.inbox-item__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.inbox-danger {
  color: var(--danger, #c25b5b);
}

.inbox-empty {
  padding: 26px 18px;
  border-radius: 22px;
}

@media (max-width: 520px) {
  .inbox-type {
    max-width: none;
    flex: 1;
  }
}
</style>
