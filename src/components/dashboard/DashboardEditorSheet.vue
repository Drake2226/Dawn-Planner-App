<template>
  <ClaySheet
    :model-value="modelValue"
    title="Customize dashboard"
    subtitle="Add, arrange and configure widgets. Drag the handle to reorder."
    @update:model-value="onVisible"
  >
    <div class="editor">
      <label class="field">
        <span class="field-label">Layout name</span>
        <input v-model="layoutName" class="field-input" type="text" maxlength="60" placeholder="My Dashboard" />
      </label>

      <!-- Active widgets -->
      <section class="editor-section">
        <div class="row-between">
          <h3 class="editor-heading">Widgets on this dashboard</h3>
          <span class="badge">{{ store.draft.widgets.length }}</span>
        </div>
        <p v-if="!store.draft.widgets.length" class="tiny">No widgets yet. Add one from the widget library below.</p>
        <div v-else class="editor-widgets">
          <div v-for="(widget, index) in store.draft.widgets" :key="widget.type" class="editor-widget">
            <div class="editor-widget__row">
              <span class="icon-bubble icon-bubble--sm" style="background: var(--surface-strong); color: var(--tone-ink)">
                <AppIcon :name="definitionFor(widget.type)?.icon || 'sparkles'" :size="16" />
              </span>
              <div class="grow" style="min-width: 0">
                <p class="editor-widget__title truncate">{{ definitionFor(widget.type)?.title || widget.type }}</p>
                <p class="tiny">
                  {{ widget.size === 'wide' ? 'Wide' : 'Small' }}
                  <template v-if="widget.hidden"> · Hidden</template>
                </p>
              </div>
              <div class="editor-widget__controls">
                <button type="button" class="mini-btn" aria-label="Move up" :disabled="index === 0" @click="store.moveWidgetBy(widget.type, -1)">
                  <ChevronUp :size="15" />
                </button>
                <button type="button" class="mini-btn" aria-label="Move down" :disabled="index === store.draft.widgets.length - 1" @click="store.moveWidgetBy(widget.type, 1)">
                  <ChevronDown :size="15" />
                </button>
                <button
                  type="button"
                  class="mini-btn"
                  :class="{ 'is-active': selectedType === widget.type }"
                  aria-label="Widget settings"
                  @click="selectedType = selectedType === widget.type ? '' : widget.type"
                >
                  <Settings2 :size="15" />
                </button>
              </div>
            </div>

            <div v-if="selectedType === widget.type" class="editor-settings">
              <p class="tiny">{{ definitionFor(widget.type)?.description }}</p>
              <div class="editor-settings__row">
                <span class="field-label">Widget size</span>
                <div class="size-toggle">
                  <button type="button" class="size-pill" :class="{ active: widget.size === 'small' }" @click="store.updateWidget(widget.type, { size: 'small' })">
                    Small
                  </button>
                  <button type="button" class="size-pill" :class="{ active: widget.size === 'wide' }" @click="store.updateWidget(widget.type, { size: 'wide' })">
                    Wide
                  </button>
                </div>
              </div>
              <template v-for="setting in definitionFor(widget.type)?.settings || []" :key="setting.key">
                <label v-if="setting.type === 'toggle'" class="editor-check">
                  <input
                    type="checkbox"
                    :checked="Boolean(widget.config[setting.key])"
                    @change="store.updateWidget(widget.type, { config: { [setting.key]: $event.target.checked } })"
                  />
                  <span>{{ setting.label }}</span>
                </label>
                <label v-else-if="setting.type === 'select'" class="field">
                  <span class="field-label">{{ setting.label }}</span>
                  <select
                    class="field-input"
                    :value="widget.config[setting.key]"
                    @change="store.updateWidget(widget.type, { config: { [setting.key]: $event.target.value } })"
                  >
                    <option v-for="option in setting.options" :key="option.value" :value="option.value">{{ option.label }}</option>
                  </select>
                </label>
                <label v-else-if="setting.type === 'account'" class="field">
                  <span class="field-label">{{ setting.label }}</span>
                  <select
                    class="field-input"
                    :value="widget.config[setting.key] ?? 'all'"
                    @change="store.updateWidget(widget.type, { config: { [setting.key]: $event.target.value } })"
                  >
                    <option value="all">All accounts</option>
                    <option v-for="account in accounts" :key="account.id" :value="String(account.id)">{{ account.name }}</option>
                  </select>
                </label>
                <label v-else-if="setting.type === 'number'" class="field">
                  <span class="field-label">{{ setting.label }}</span>
                  <input
                    class="field-input"
                    type="number"
                    :min="setting.min"
                    :max="setting.max"
                    :value="widget.config[setting.key]"
                    @change="store.updateWidget(widget.type, { config: { [setting.key]: $event.target.value } })"
                  />
                </label>
                <label v-else class="field">
                  <span class="field-label">{{ setting.label }}</span>
                  <input
                    class="field-input"
                    type="text"
                    :value="widget.config[setting.key] ?? ''"
                    @change="store.updateWidget(widget.type, { config: { [setting.key]: $event.target.value } })"
                  />
                </label>
              </template>
              <div class="editor-settings__actions">
                <button
                  type="button"
                  class="btn btn-sm"
                  @click="store.updateWidget(widget.type, { hidden: !widget.hidden }); selectedType = ''"
                >
                  <component :is="widget.hidden ? Eye : EyeOff" :size="15" />
                  {{ widget.hidden ? 'Show widget' : 'Hide widget' }}
                </button>
                <button type="button" class="btn btn-sm editor-remove-btn" @click="removeWidget(widget.type)">
                  <Trash2 :size="15" /> Remove
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Widget library -->
      <section class="editor-section">
        <h3 class="editor-heading">Widget library</h3>
        <div v-for="category in WIDGET_CATEGORIES" :key="category.id" class="editor-category">
          <p class="editor-category__title">{{ category.label }}</p>
          <div class="editor-library">
            <button
              v-for="item in widgetsByCategory(category.id)"
              :key="item.type"
              type="button"
              class="editor-library__item"
              :disabled="hasWidget(item.type)"
              @click="addWidget(item.type)"
            >
              <span class="icon-bubble icon-bubble--sm" style="background: var(--surface-strong); color: var(--tone-ink)">
                <AppIcon :name="item.icon" :size="15" />
              </span>
              <span class="grow">
                <span class="editor-library__title">{{ item.title }}</span>
                <span class="editor-library__desc">{{ item.description }}</span>
              </span>
              <span class="badge">{{ hasWidget(item.type) ? 'Added' : 'Add' }}</span>
            </button>
          </div>
        </div>
      </section>

      <!-- Presets -->
      <section class="editor-section">
        <h3 class="editor-heading">Presets</h3>
        <p class="tiny">Applying a preset does not delete your saved custom layouts.</p>
        <div class="editor-presets">
          <button
            v-for="preset in store.presets"
            :key="preset.id"
            type="button"
            class="editor-preset"
            :class="{ active: store.kind === 'preset' && store.id === preset.id }"
            @click="applyPreset(preset.id)"
          >
            <span class="editor-preset__name">{{ preset.name }}</span>
            <span class="editor-preset__desc">{{ preset.description }}</span>
            <span class="badge">{{ store.kind === 'preset' && store.id === preset.id ? 'Active' : 'Use' }}</span>
          </button>
        </div>
      </section>

      <!-- Saved custom layouts -->
      <section class="editor-section">
        <h3 class="editor-heading">My layouts</h3>
        <p v-if="!store.customLayouts.length" class="tiny">No saved custom layouts yet. Save this dashboard to create one.</p>
        <div v-else class="editor-layouts">
          <div v-for="layout in store.customLayouts" :key="layout.id" class="editor-layout-row">
            <div class="grow" style="min-width: 0">
              <p class="editor-widget__title truncate">{{ layout.name }}</p>
              <p class="tiny">{{ (layout.layout?.widgets || []).length }} widgets</p>
            </div>
            <button
              type="button"
              class="btn btn-sm"
              :disabled="store.kind === 'custom' && Number(store.id) === Number(layout.id)"
              @click="applyCustom(layout.id)"
            >
              {{ store.kind === 'custom' && Number(store.id) === Number(layout.id) ? 'Active' : 'Load' }}
            </button>
            <template v-if="confirmDeleteId === layout.id">
              <button type="button" class="btn btn-sm editor-remove-btn" @click="deleteCustom(layout.id)">Confirm</button>
              <button type="button" class="btn btn-sm" @click="confirmDeleteId = null">Cancel</button>
            </template>
            <button v-else type="button" class="mini-btn mini-btn--danger" aria-label="Delete layout" @click="confirmDeleteId = layout.id">
              <Trash2 :size="15" />
            </button>
          </div>
        </div>
      </section>

      <!-- Reset -->
      <section class="editor-section">
        <h3 class="editor-heading">Restore default</h3>
        <template v-if="!confirmReset">
          <button type="button" class="btn btn-sm" @click="confirmReset = true">
            <RotateCcw :size="15" /> Restore default dashboard
          </button>
        </template>
        <div v-else class="editor-confirm">
          <p class="tiny">This switches to the default All-in-One dashboard. Your saved custom layouts stay in My layouts.</p>
          <div class="row" style="gap: 8px">
            <button type="button" class="btn btn-sm editor-remove-btn" @click="resetDefault">Yes, restore default</button>
            <button type="button" class="btn btn-sm" @click="confirmReset = false">Cancel</button>
          </div>
        </div>
      </section>
    </div>

    <template #footer>
      <button type="button" class="btn" :disabled="store.saving" @click="close">Cancel</button>
      <button type="button" class="btn" :disabled="store.saving" @click="saveAsNew">Save as new</button>
      <button type="button" class="btn btn-primary" :disabled="store.saving || !store.draft.widgets.length" @click="saveChanges">
        {{ store.saving ? 'Saving…' : 'Save changes' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { ref, watch } from 'vue'
import {
  ChevronUp, ChevronDown, Settings2, Trash2, Eye, EyeOff, RotateCcw
} from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import AppIcon from 'src/components/AppIcon.vue'
import { WIDGET_CATEGORIES, WIDGET_DEFINITIONS, WIDGET_MAP } from 'src/utils/dashboardRegistry'
import { listAccounts } from 'src/services/AccountService'
import { useDashboardStore } from 'src/stores/dashboard'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  focusType: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue'])

const store = useDashboardStore()
const layoutName = ref('')
const selectedType = ref('')
const accounts = ref([])
const confirmDeleteId = ref(null)
const confirmReset = ref(false)

function definitionFor(type) {
  return WIDGET_MAP[type] || null
}

function widgetsByCategory(category) {
  return WIDGET_DEFINITIONS.filter(item => item.category === category)
}

function hasWidget(type) {
  return store.draft.widgets.some(item => item.type === type)
}

function addWidget(type) {
  if (store.addWidget(type)) {
    selectedType.value = type
    refreshName()
  }
}

function removeWidget(type) {
  store.removeWidget(type)
  if (selectedType.value === type) selectedType.value = ''
}

function refreshName() {
  layoutName.value = store.kind === 'custom' ? store.name : `${store.name} (Custom)`
}

async function applyPreset(presetId) {
  await store.applyPreset(presetId)
  store.startEditing()
  refreshName()
  selectedType.value = ''
}

async function applyCustom(id) {
  await store.applyCustom(id)
  store.startEditing()
  refreshName()
  selectedType.value = ''
}

async function deleteCustom(id) {
  confirmDeleteId.value = null
  await store.removeCustom(id)
  if (store.kind === 'preset') {
    store.startEditing()
    refreshName()
  }
}

async function resetDefault() {
  confirmReset.value = false
  await store.resetDefault()
  store.startEditing()
  refreshName()
  selectedType.value = ''
}

async function saveChanges() {
  const ok = await store.save(layoutName.value)
  if (ok) emit('update:modelValue', false)
}

async function saveAsNew() {
  let name = layoutName.value.trim()
  if (!name) return
  if (store.kind === 'custom' && name === store.name) name = `${name} copy`
  const ok = await store.saveAs(name)
  if (ok) emit('update:modelValue', false)
}

function close() {
  if (store.editing) store.cancelEditing()
  emit('update:modelValue', false)
}

function onVisible(value) {
  if (value) {
    emit('update:modelValue', true)
    return
  }
  close()
}

watch(
  () => props.modelValue,
  async open => {
    if (!open) return
    if (!store.loaded) await store.load()
    if (!store.editing) store.startEditing()
    refreshName()
    confirmDeleteId.value = null
    confirmReset.value = false
    selectedType.value = props.focusType || ''
    if (!accounts.value.length) {
      try { accounts.value = await listAccounts({ includeArchived: false }) } catch { accounts.value = [] }
    }
  },
  { immediate: true }
)

watch(
  () => store.name,
  () => { if (props.modelValue && !layoutName.value) refreshName() }
)
</script>

<style scoped>
.editor {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.editor-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.editor-heading {
  margin: 0;
  font-size: 0.92rem;
  font-weight: 800;
  color: var(--text);
}

.editor-widgets {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.editor-widget {
  padding: 10px;
  border-radius: 16px;
  background: var(--surface-strong);
}

.editor-widget__row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.editor-widget__title {
  margin: 0;
  font-size: 0.82rem;
  font-weight: 800;
  color: var(--text);
}

.editor-widget__controls {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}

.mini-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 9px;
  background: var(--input-bg);
  color: var(--text-soft);
  cursor: pointer;
}

.mini-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.mini-btn.is-active {
  box-shadow: var(--clay-inset), 0 0 0 2px rgba(169, 120, 98, 0.22);
  color: var(--text);
}

.mini-btn--danger {
  color: var(--danger, #c25b5b);
}

.editor-settings {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--line, rgba(0, 0, 0, 0.08));
}

.editor-settings__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.size-toggle {
  display: inline-flex;
  padding: 3px;
  border-radius: 12px;
  background: var(--input-bg);
  gap: 3px;
}

.size-pill {
  border: 0;
  border-radius: 9px;
  padding: 5px 11px;
  background: transparent;
  font: inherit;
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--text-soft);
  cursor: pointer;
}

.size-pill.active {
  background: var(--surface-strong);
  color: var(--text);
  box-shadow: var(--clay-shadow-sm, 0 1px 3px rgba(0, 0, 0, 0.08));
}

.editor-check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--text);
}

.editor-check input {
  accent-color: var(--clay, #a97862);
}

.editor-settings__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.editor-remove-btn {
  color: var(--danger, #c25b5b);
}

.editor-category {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.editor-category__title {
  margin: 0;
  font-size: 0.7rem;
  font-weight: 800;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--text-soft);
}

.editor-library {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 8px;
}

.editor-library__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px;
  border: 0;
  border-radius: 15px;
  background: var(--surface-strong);
  text-align: left;
  font: inherit;
  cursor: pointer;
  color: var(--text);
}

.editor-library__item:disabled {
  opacity: 0.55;
  cursor: default;
}

.editor-library__item:not(:disabled):hover,
.editor-library__item:focus-visible {
  box-shadow: var(--clay-inset);
  outline: none;
}

.editor-library__title {
  display: block;
  font-size: 0.78rem;
  font-weight: 800;
}

.editor-library__desc {
  display: block;
  font-size: 0.68rem;
  color: var(--text-soft);
  line-height: 1.25;
}

.editor-presets {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 8px;
}

.editor-preset {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  padding: 10px;
  border: 0;
  border-radius: 15px;
  background: var(--surface-strong);
  text-align: left;
  font: inherit;
  cursor: pointer;
  color: var(--text);
}

.editor-preset.active {
  box-shadow: var(--clay-inset), 0 0 0 2px rgba(169, 120, 98, 0.25);
}

.editor-preset__name {
  font-size: 0.8rem;
  font-weight: 800;
}

.editor-preset__desc {
  font-size: 0.68rem;
  color: var(--text-soft);
}

.editor-layouts {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.editor-layout-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px;
  border-radius: 15px;
  background: var(--surface-strong);
}

.editor-confirm {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: 15px;
  background: var(--surface-strong);
}
</style>
