<template>
  <q-page class="page page--with-fab dashboard-page">
    <header class="home-header">
      <div class="row grow" style="min-width: 0">
        <BrandMark :size="46" />
        <div class="grow" style="min-width: 0">
          <p class="eyebrow">Your day at a glance</p>
          <h1 class="home-title">{{ greetingText }}{{ settings.name ? `, ${settings.name}` : '' }}</h1>
        </div>
      </div>
      <div class="row dashboard-header-actions">
        <button type="button" class="icon-btn" aria-label="Open command center" @click="ui.openCommandCenter()">
          <Search :size="19" />
        </button>
        <button type="button" class="icon-btn" aria-label="Customize dashboard" @click="openEditor()">
          <SlidersHorizontal :size="19" />
        </button>
        <button
          type="button"
          class="icon-btn"
          :aria-label="isDark ? 'Switch to light mode' : 'Switch to dark mode'"
          @click="toggleTheme"
        >
          <Sun v-if="isDark" :size="19" />
          <Moon v-else :size="19" />
        </button>
      </div>
    </header>

    <p class="home-date">{{ formatLongDate(today) }}</p>

    <div class="dashboard-bar">
      <div class="grow" style="min-width: 0">
        <p class="eyebrow">{{ store.kind === 'custom' ? 'Custom dashboard' : 'Dashboard preset' }}</p>
        <p class="dashboard-bar__name truncate">{{ store.name }}</p>
      </div>
      <div class="dashboard-bar__actions">
        <template v-if="!store.editing">
          <button type="button" class="btn btn-sm" @click="openEditor()">
            <LayoutGrid :size="15" /> Presets
          </button>
          <button type="button" class="btn btn-sm btn-primary" @click="startEdit">
            <SlidersHorizontal :size="15" /> Customize
          </button>
        </template>
        <template v-else>
          <button type="button" class="btn btn-sm" :disabled="store.saving" @click="openEditor()">
            <Plus :size="15" /> Widgets
          </button>
          <button type="button" class="btn btn-sm" :disabled="store.saving" @click="store.cancelEditing()">Cancel</button>
          <button type="button" class="btn btn-sm btn-primary" :disabled="store.saving" @click="saveEdits">
            <Check :size="15" /> {{ store.saving ? 'Saving…' : 'Save' }}
          </button>
        </template>
      </div>
    </div>

    <p v-if="store.editing" class="dashboard-hint">
      <GripVertical :size="14" /> Drag the handle to reorder widgets. Use the buttons on each card to resize, hide, configure or remove.
    </p>

    <div v-if="store.loading && !store.loaded" class="dash-grid" aria-label="Loading dashboard">
      <div v-for="n in 4" :key="n" class="clay-card dash-placeholder">
        <span class="dash-placeholder__line dash-placeholder__line--lg"></span>
        <span class="dash-placeholder__line"></span>
        <span class="dash-placeholder__line dash-placeholder__line--sm"></span>
      </div>
    </div>

    <ClayCard v-else-if="store.error && !store.loaded" padding="lg" class="center">
      <div class="empty-state">
        <div class="empty-state__icon" style="background: var(--rose); color: var(--tone-ink)">
          <CircleAlert :size="28" />
        </div>
        <p class="empty-state__title">We could not load your dashboard</p>
        <p class="empty-state__text">{{ store.error }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="store.load()">Try again</button>
      </div>
    </ClayCard>

    <template v-else-if="store.loaded">
      <div v-if="!displayWidgets.length" class="clay-card dashboard-empty">
        <div class="empty-state">
          <div class="empty-state__icon" style="background: var(--lavender); color: var(--tone-ink)">
            <LayoutGrid :size="28" />
          </div>
          <p class="empty-state__title">This dashboard is empty</p>
          <p class="empty-state__text">Add widgets from your tasks, calendar, finance, wellness and growth modules.</p>
          <button type="button" class="btn btn-primary btn-sm" @click="openEditor()">
            <Plus :size="15" /> Add widgets
          </button>
        </div>
      </div>

      <div v-else ref="gridEl" class="dash-grid" :class="{ 'is-editing': store.editing }">
        <DashboardWidget
          v-for="(widget, index) in displayWidgets"
          :key="widget.type"
          :widget="widget"
          :editing="store.editing"
          :index="index"
          :total="displayWidgets.length"
          @configure="openEditor(widget.type)"
          @remove="store.removeWidget(widget.type)"
          @resize="store.updateWidget(widget.type, { size: widget.size === 'wide' ? 'small' : 'wide' })"
          @toggle-hidden="store.updateWidget(widget.type, { hidden: !widget.hidden })"
          @move="store.moveWidgetBy(widget.type, $event)"
        />
      </div>
    </template>

    <DashboardEditorSheet v-model="editorOpen" :focus-type="editorFocus" />
  </q-page>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Dark } from 'quasar'
import Sortable from 'sortablejs'
import {
  Search, Sun, Moon, SlidersHorizontal, LayoutGrid, Plus, Check, CircleAlert, GripVertical
} from 'lucide-vue-next'
import BrandMark from 'src/components/BrandMark.vue'
import ClayCard from 'src/components/ClayCard.vue'
import DashboardWidget from 'src/components/dashboard/DashboardWidget.vue'
import DashboardEditorSheet from 'src/components/dashboard/DashboardEditorSheet.vue'
import { useDashboardStore } from 'src/stores/dashboard'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { formatLongDate, greeting, todayISO } from 'src/utils/dates'

const router = useRouter()
const store = useDashboardStore()
const settings = useSettingsStore()
const ui = useUiStore()

const today = todayISO()
const greetingText = greeting()
const isDark = computed(() => Dark.isActive)
const editorOpen = ref(false)
const editorFocus = ref('')
const gridEl = ref(null)
let sortable = null

const displayWidgets = computed(() => {
  if (store.editing) return store.draft.widgets
  return store.layout.widgets.filter(widget => !widget.hidden)
})

function toggleTheme() {
  Dark.toggle()
}

function openEditor(type = '') {
  editorFocus.value = type || ''
  editorOpen.value = true
}

function startEdit() {
  store.startEditing()
}

function handleEditorRequest() {
  if (!store.requestEditor || !store.loaded) return
  store.requestEditor = false
  if (!store.editing) store.startEditing()
  editorOpen.value = true
}

async function saveEdits() {
  await store.save()
}

function destroySortable() {
  if (sortable) {
    try { sortable.destroy() } catch { /* ignore */ }
    sortable = null
  }
}

function setupSortable() {
  destroySortable()
  if (!store.editing || !gridEl.value) return
  sortable = Sortable.create(gridEl.value, {
    animation: 160,
    handle: '.drag-handle',
    draggable: '.dash-widget',
    filter: '.mini-icon-btn',
    preventOnFilter: false,
    ghostClass: 'dash-widget--ghost',
    chosenClass: 'dash-widget--chosen',
    onEnd(event) {
      const { oldIndex, newIndex } = event
      if (oldIndex === newIndex || oldIndex === undefined || newIndex === undefined) return
      store.moveWidget(oldIndex, newIndex)
      nextTick(() => {
        destroySortable()
        setupSortable()
      })
    }
  })
}

watch(
  () => store.editing,
  async editing => {
    await nextTick()
    if (editing) setupSortable()
    else destroySortable()
  }
)

watch(editorOpen, visible => {
  if (!visible) editorFocus.value = ''
})

watch(() => store.requestEditor, handleEditorRequest)
watch(() => store.loaded, handleEditorRequest)

onMounted(async () => {
  await store.load()
  handleEditorRequest()
})

onBeforeUnmount(destroySortable)
</script>

<style scoped>
.dashboard-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.dashboard-page > * {
  min-width: 0;
}

.home-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}

.home-header > .row:first-child {
  flex: 1 1 190px;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.home-header .eyebrow {
  margin-bottom: 2px;
  line-height: 1.25;
}

.home-title {
  margin: 0;
  color: var(--text);
  font-size: clamp(1.12rem, 5vw, 1.34rem);
  font-weight: 800;
  line-height: 1.18;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}

.home-date {
  margin: -4px 2px 0;
  color: var(--text-soft);
  font-size: 0.84rem;
  font-weight: 700;
  line-height: 1.35;
}

.dashboard-header-actions {
  align-self: flex-start;
  margin-left: auto;
  gap: clamp(5px, 1.8vw, 8px);
  flex-shrink: 0;
}

.dashboard-header-actions .icon-btn {
  width: clamp(38px, 10.5vw, 42px);
  height: clamp(38px, 10.5vw, 42px);
  border-radius: 14px;
}

.dashboard-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 18px;
  background: var(--surface-strong);
  box-shadow: var(--clay-shadow-sm, 0 2px 8px rgba(0, 0, 0, 0.04));
}

.dashboard-bar__name {
  margin: 0;
  font-size: 0.92rem;
  font-weight: 800;
  color: var(--text);
}

.dashboard-bar__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.dashboard-hint {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  font-size: 0.76rem;
  line-height: 1.4;
  color: var(--text-soft);
}

.dashboard-hint svg {
  flex-shrink: 0;
  margin-top: 1px;
}

.dash-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  align-items: start;
}

.dash-grid.is-editing {
  padding-bottom: 6px;
}

.dash-placeholder {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 16px;
  border-radius: 22px;
  min-height: 140px;
}

.dash-placeholder__line {
  display: block;
  height: 11px;
  width: 80%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--surface-strong), var(--input-bg), var(--surface-strong));
  background-size: 200% 100%;
  animation: dash-page-shimmer 1.2s linear infinite;
}

.dash-placeholder__line--lg { height: 24px; width: 48%; }
.dash-placeholder__line--sm { width: 38%; }

@keyframes dash-page-shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}

.dashboard-empty {
  padding: 26px 18px;
  border-radius: 22px;
}

:deep(.dash-widget--ghost) {
  opacity: 0.35;
}

:deep(.dash-widget--chosen) {
  box-shadow: var(--clay-inset), 0 8px 22px rgba(0, 0, 0, 0.1);
}

@media (max-width: 640px) {
  .dash-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .dashboard-bar {
    flex-wrap: wrap;
    gap: 10px 12px;
    padding: 12px;
  }

  .dashboard-bar > .grow {
    flex-basis: 100%;
  }

  .dashboard-bar__actions {
    width: 100%;
    justify-content: flex-start;
    gap: 8px;
  }

  .dashboard-bar__actions .btn {
    flex: 1 1 auto;
  }
}
</style>
