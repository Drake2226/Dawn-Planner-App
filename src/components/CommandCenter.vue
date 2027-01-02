<template>
  <Teleport to="body">
    <Transition name="cc">
      <div v-if="ui.commandCenterOpen" class="cc-overlay" role="presentation" @mousedown.self="close">
        <section
          ref="panelEl"
          class="cc-panel clay-card"
          role="dialog"
          aria-modal="true"
          aria-label="Command Center"
          @keydown="onKeydown"
        >
          <header class="cc-head">
            <span class="cc-search-icon"><Search :size="19" /></span>
            <input
              ref="inputEl"
              v-model="term"
              class="cc-input"
              type="search"
              placeholder="Search records or run a command…"
              aria-label="Search records or run a command"
              autocomplete="off"
              spellcheck="false"
              @input="onQueryInput"
            />
            <button type="button" class="icon-btn icon-btn--sm" aria-label="Command Center settings" @click="showPrefs = !showPrefs">
              <Settings2 :size="17" />
            </button>
            <button type="button" class="icon-btn icon-btn--sm cc-close" aria-label="Close Command Center" @click="close">
              <X :size="18" />
            </button>
          </header>

          <!-- Preferences -->
          <div v-if="showPrefs" class="cc-prefs">
            <label class="cc-check">
              <input type="checkbox" :checked="prefs.showSuggestions" @change="updatePref('showSuggestions', $event.target.checked)" />
              <span>Show intelligent suggestions</span>
            </label>
            <label class="cc-check">
              <input type="checkbox" :checked="prefs.showRecent" @change="updatePref('showRecent', $event.target.checked)" />
              <span>Show recent commands</span>
            </label>
            <label class="cc-check">
              <input type="checkbox" :checked="prefs.saveHistory" @change="updatePref('saveHistory', $event.target.checked)" />
              <span>Save command history on this device</span>
            </label>
            <button type="button" class="btn btn-sm" :disabled="!recent.length" @click="clearHistory">
              <Trash2 :size="14" /> Clear history
            </button>
          </div>

          <!-- Module filters -->
          <div v-if="term.trim()" class="cc-filters" role="tablist" aria-label="Filter results by module">
            <button
              v-for="item in GLOBAL_SEARCH_MODULES"
              :key="item.id"
              type="button"
              role="tab"
              class="cc-filter"
              :class="{ active: activeModule === item.id }"
              :aria-selected="activeModule === item.id"
              @click="setModule(item.id)"
            >
              {{ item.label }}
              <span v-if="item.id !== 'all' && searchCounts[item.id]" class="cc-filter__count">{{ searchCounts[item.id] }}</span>
            </button>
          </div>

          <div ref="listEl" class="cc-body hide-scrollbar">
            <!-- Loading -->
            <div v-if="searching || running" class="cc-loading">
              <div class="boot-spinner"></div>
              <p class="tiny">{{ running ? 'Running command…' : 'Searching your planner…' }}</p>
            </div>

            <p v-if="error" class="form-error" role="alert">
              <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
              <span>{{ error }}</span>
            </p>

            <template v-if="!term.trim()">
              <!-- Suggestions -->
              <section v-if="prefs.showSuggestions && suggestions.length" class="cc-section">
                <p class="cc-section__title"><Sparkles :size="14" /> Suggested for you</p>
                <button
                  v-for="(suggestion, index) in suggestions"
                  :key="suggestion.id"
                  type="button"
                  class="cc-row"
                  :class="{ selected: selectedIndex === index }"
                  @mouseenter="selectedIndex = index"
                  @click="runSuggestionRow(suggestion)"
                >
                  <span class="cc-row__icon"><component :is="iconFor(suggestion.icon)" :size="17" /></span>
                  <span class="cc-row__main">
                    <span class="cc-row__title">{{ suggestion.text }}</span>
                    <span v-if="suggestion.hint" class="cc-row__sub">{{ suggestion.hint }}</span>
                  </span>
                  <ArrowRight :size="15" class="cc-row__chevron" />
                </button>
              </section>

              <!-- Recent commands -->
              <section v-if="prefs.showRecent && recent.length" class="cc-section">
                <p class="cc-section__title"><History :size="14" /> Recent</p>
                <button
                  v-for="entry in recent"
                  :key="entry.id"
                  type="button"
                  class="cc-row"
                  :class="{ selected: selectedIndex === baseOffset + recent.indexOf(entry) }"
                  @mouseenter="selectedIndex = baseOffset + recent.indexOf(entry)"
                  @click="runRecentRow(entry)"
                >
                  <span class="cc-row__icon"><component :is="iconFor(entry.kind === 'record' ? 'record' : (COMMAND_MAP[entry.command_id]?.icon || 'command'))" :size="17" /></span>
                  <span class="cc-row__main">
                    <span class="cc-row__title">{{ entry.label }}</span>
                    <span class="cc-row__sub">{{ entry.kind === 'record' ? 'Reopen record' : 'Run command again' }}</span>
                  </span>
                  <ArrowUpRight :size="15" class="cc-row__chevron" />
                </button>
              </section>

              <!-- All commands by category -->
              <section v-for="category in COMMAND_CATEGORIES" :key="category" class="cc-section">
                <p class="cc-section__title"><span class="cc-dot"></span> {{ category }}</p>
                <div class="cc-command-grid">
                  <button
                    v-for="command in commandsByCategory(category)"
                    :key="command.id"
                    type="button"
                    class="cc-command"
                    @click="runCommandRow(command)"
                  >
                    <span class="cc-row__icon"><component :is="iconFor(command.icon)" :size="17" /></span>
                    <span class="cc-command__text">
                      <span class="cc-row__title">{{ command.title }}</span>
                      <span class="cc-row__sub">{{ command.subtitle }}</span>
                    </span>
                  </button>
                </div>
              </section>
            </template>

            <template v-else>
              <section v-if="matchingCommands.length" class="cc-section">
                <p class="cc-section__title"><Terminal :size="14" /> Commands</p>
                <button
                  v-for="command in matchingCommands"
                  :key="command.id"
                  type="button"
                  class="cc-row"
                  :class="{ selected: selectedIndex === commandOffset + matchingCommands.indexOf(command) }"
                  @mouseenter="selectedIndex = commandOffset + matchingCommands.indexOf(command)"
                  @click="runCommandRow(command)"
                >
                  <span class="cc-row__icon"><component :is="iconFor(command.icon)" :size="17" /></span>
                  <span class="cc-row__main">
                    <span class="cc-row__title" v-html="highlight(command.title)"></span>
                    <span class="cc-row__sub">{{ command.category }} · {{ command.subtitle }}</span>
                  </span>
                  <span class="badge">Run</span>
                </button>
              </section>

              <section class="cc-section">
                <p class="cc-section__title"><Search :size="14" /> Records</p>
                <div v-if="!searching && !searchResults.length" class="cc-empty">
                  <p class="empty-state__title">No matching records</p>
                  <p class="tiny">Try another word, or run one of the commands above.</p>
                </div>
                <button
                  v-for="result in searchResults"
                  :key="result.id"
                  type="button"
                  class="cc-row"
                  :class="{ selected: selectedIndex === resultOffset + searchResults.indexOf(result) }"
                  @mouseenter="selectedIndex = resultOffset + searchResults.indexOf(result)"
                  @click="openResultRow(result)"
                >
                  <span class="cc-row__icon"><component :is="iconFor(result.module)" :size="17" /></span>
                  <span class="cc-row__main">
                    <span class="cc-row__title" v-html="highlight(result.title)"></span>
                    <span v-if="result.subtitle" class="cc-row__sub" v-html="highlight(result.subtitle)"></span>
                    <span class="cc-row__meta">
                      {{ result.moduleLabel }}
                      <template v-if="result.date"> · {{ formatResultDate(result.date) }}</template>
                      <template v-if="result.status"> · {{ result.status }}</template>
                    </span>
                  </span>
                  <span class="badge">{{ result.moduleLabel }}</span>
                </button>
              </section>
            </template>
          </div>

          <footer class="cc-foot">
            <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
            <span><kbd>Enter</kbd> open</span>
            <span><kbd>Esc</kbd> close</span>
            <span class="cc-foot__hint"><kbd>Ctrl</kbd> + <kbd>K</kbd> anywhere</span>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Search, Settings2, X, Trash2, Sparkles, ArrowRight, ArrowUpRight, History, Terminal,
  Home, CalendarDays, ListTodo, Wallet, NotebookPen, HeartPulse, Target, Settings, Inbox,
  Download, ShieldCheck, Trophy, Zap, Bell, LayoutGrid, Plus, StickyNote, Receipt, Timer,
  FileText, BookOpen, MapPin, Flag, Repeat, Lightbulb, SlidersHorizontal, RotateCcw, Command, CircleAlert
} from 'lucide-vue-next'
import { useUiStore } from 'src/stores/ui'
import { useDashboardStore } from 'src/stores/dashboard'
import { GLOBAL_SEARCH_MODULES, searchGlobal } from 'src/services/SearchService'
import {
  COMMAND_CATEGORIES, COMMAND_MAP, clearRecentCommands, executeCommand, getCommandPrefs,
  getCommandSuggestions, listRecentCommands, matchCommands, recordCommandExecution,
  recordRecordOpen, runRecentEntry, runSuggestion, saveCommandPrefs
} from 'src/services/CommandCenterService'
import { formatDisplayDate, formatTimestamp } from 'src/utils/dates'

const ui = useUiStore()
const dashboard = useDashboardStore()
const router = useRouter()

const term = ref('')
const activeModule = ref('all')
const searching = ref(false)
const running = ref(false)
const error = ref('')
const suggestions = ref([])
const recent = ref([])
const searchResults = ref([])
const searchCounts = ref({})
const prefs = ref({ showSuggestions: true, showRecent: true, saveHistory: true })
const showPrefs = ref(false)
const selectedIndex = ref(-1)

const inputEl = ref(null)
const panelEl = ref(null)
const listEl = ref(null)
let searchToken = 0
let searchTimer = null

const context = computed(() => ({ router, ui, dashboard }))

const matchingCommands = computed(() => matchCommands(term.value).slice(0, 12))
const commandOffset = computed(() => 0)
const resultOffset = computed(() => matchingCommands.value.length)
const baseOffset = computed(() => (prefs.value.showSuggestions ? suggestions.value.length : 0))

const ICONS = {
  dashboard: Home, calendar: CalendarDays, tasks: ListTodo, finance: Wallet, journal: NotebookPen,
  wellness: HeartPulse, goals: Target, habits: Repeat, inbox: Inbox, export: Download,
  backup: ShieldCheck, achievements: Trophy, productivity: Zap, reminders: Bell, settings: Settings,
  more: LayoutGrid, 'task-add': Plus, 'note-add': StickyNote, 'reminder-add': Bell, 'journal-add': NotebookPen,
  'expense-add': Receipt, 'quick-capture': Lightbulb, pomodoro: Timer, 'dashboard-edit': SlidersHorizontal,
  'dashboard-preset': LayoutGrid, 'dashboard-reset': RotateCcw, weekly: CalendarDays, events: CalendarDays,
  captures: Inbox, transactions: Receipt, budgets: Wallet, financialGoals: Wallet, roadmaps: Flag,
  locations: MapPin, books: BookOpen, reading: BookOpen, record: FileText, command: Command,
  ai: Sparkles, daily: Sparkles, shopping: Sparkles
}

function iconFor(name) {
  return ICONS[name] || Command
}

function commandsByCategory(category) {
  return Object.values(COMMAND_MAP).filter(command => command.category === category)
}

function close() {
  ui.closeCommandCenter()
}

function onKeydown(event) {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}

function updatePref(key, value) {
  prefs.value = { ...prefs.value, [key]: value }
  saveCommandPrefs({ [key]: value }).catch(() => {})
}

async function clearHistory() {
  try {
    await clearRecentCommands()
    recent.value = []
    ui.notify('Command history cleared')
  } catch (err) {
    ui.notify(err?.message || 'Could not clear history.', 'error')
  }
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
}

function highlight(text) {
  const safe = escapeHtml(text)
  const query = term.value.trim()
  if (!query) return safe
  try {
    const pattern = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig')
    return safe.replace(pattern, '<mark>$1</mark>')
  } catch {
    return safe
  }
}

function formatResultDate(value) {
  const text = String(value || '')
  if (!text) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    try { return formatDisplayDate(text, 'DD/MM/YYYY') } catch { return text }
  }
  try { return formatTimestamp(text, 'DD/MM/YYYY', '12h') } catch { return text.replace('T', ' ').slice(0, 16) }
}

function onQueryInput() {
  // Close preferences when the user starts searching.
  if (term.value.trim()) showPrefs.value = false
}

async function runSearch() {
  const query = term.value.trim()
  const token = ++searchToken
  if (!query) {
    searchResults.value = []
    searchCounts.value = {}
    searching.value = false
    return
  }
  searching.value = true
  error.value = ''
  try {
    const data = await searchGlobal(query, { module: activeModule.value })
    if (token !== searchToken) return
    searchResults.value = data.results
    searchCounts.value = data.counts
  } catch (err) {
    if (token !== searchToken) return
    searchResults.value = []
    error.value = err?.message || 'Search could not be completed.'
  } finally {
    if (token === searchToken) searching.value = false
  }
}

watch(term, () => {
  selectedIndex.value = -1
  clearTimeout(searchTimer)
  if (!term.value.trim()) {
    runSearch()
    return
  }
  searching.value = true
  searchTimer = setTimeout(runSearch, 180)
})

watch(activeModule, () => {
  if (term.value.trim()) runSearch()
})

function setModule(id) {
  activeModule.value = id
}

async function loadData() {
  try {
    prefs.value = await getCommandPrefs()
  } catch { /* keep defaults */ }
  try {
    [suggestions.value, recent.value] = await Promise.all([
      getCommandSuggestions(),
      listRecentCommands(6)
    ])
  } catch {
    suggestions.value = []
  }
}

async function refreshRecent() {
  try { recent.value = await listRecentCommands(6) } catch { /* ignore */ }
}

async function runCommand(command) {
  if (running.value) return
  running.value = true
  error.value = ''
  try {
    await recordCommandExecution(command, prefs.value)
    await executeCommand(command, context.value)
    close()
  } catch (err) {
    error.value = err?.message || 'That command could not be completed.'
    ui.notify(error.value, 'error')
  } finally {
    running.value = false
  }
}

function runCommandRow(command) {
  return runCommand(command)
}

async function runSuggestionRow(suggestion) {
  if (running.value) return
  running.value = true
  error.value = ''
  try {
    await runSuggestion(suggestion, context.value, prefs.value)
    close()
  } catch (err) {
    error.value = err?.message || 'That suggestion could not be completed.'
  } finally {
    running.value = false
  }
}

async function runRecentRow(entry) {
  if (running.value) return
  running.value = true
  error.value = ''
  try {
    await runRecentEntry(entry, context.value)
    close()
  } catch (err) {
    error.value = err?.message || 'That command could not be completed.'
  } finally {
    running.value = false
  }
}

async function openResult(result) {
  if (running.value) return
  running.value = true
  error.value = ''
  try {
    await recordRecordOpen(result, prefs.value)
    await router.push(result.query ? { path: result.route, query: result.query } : result.route)
    close()
  } catch (err) {
    error.value = err?.message || 'Could not open that record.'
  } finally {
    running.value = false
  }
}

function openResultRow(result) {
  return openResult(result)
}

function selectableCount() {
  if (term.value.trim()) return matchingCommands.value.length + searchResults.value.length
  let count = 0
  if (prefs.value.showSuggestions) count += suggestions.value.length
  if (prefs.value.showRecent) count += recent.value.length
  return count
}

function moveSelection(direction) {
  const total = selectableCount()
  if (!total) return
  let next = selectedIndex.value
  if (next < 0) next = direction > 0 ? 0 : total - 1
  else next = (next + direction + total) % total
  selectedIndex.value = next
  nextTick(() => {
    const rows = listEl.value?.querySelectorAll('.cc-row.selected') || []
    if (rows[0]?.scrollIntoView) rows[0].scrollIntoView({ block: 'nearest' })
  })
}

function selectCurrent() {
  const index = selectedIndex.value
  if (index < 0) return
  if (term.value.trim()) {
    if (index < matchingCommands.value.length) {
      runCommandRow(matchingCommands.value[index])
    } else {
      const result = searchResults.value[index - commandOffset.value - matchingCommands.value.length]
      if (result) openResultRow(result)
    }
    return
  }
  if (prefs.value.showSuggestions && index < suggestions.value.length) {
    runSuggestionRow(suggestions.value[index])
    return
  }
  const withoutSuggestions = index - (prefs.value.showSuggestions ? suggestions.value.length : 0)
  if (prefs.value.showRecent && withoutSuggestions < recent.value.length) {
    runRecentRow(recent.value[withoutSuggestions])
  }
}

function onGlobalKeydown(event) {
  if (!ui.commandCenterOpen) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    moveSelection(1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    moveSelection(-1)
  } else if (event.key === 'Enter') {
    if (selectedIndex.value >= 0) {
      event.preventDefault()
      selectCurrent()
    }
  }
}

watch(
  () => ui.commandCenterOpen,
  async open => {
    if (!open) {
      running.value = false
      searching.value = false
      showPrefs.value = false
      return
    }
    term.value = ''
    activeModule.value = 'all'
    searchResults.value = []
    searchCounts.value = {}
    selectedIndex.value = -1
    error.value = ''
    await loadData()
    await nextTick()
    inputEl.value?.focus()
  },
  { immediate: true }
)

onMounted(() => document.addEventListener('keydown', onGlobalKeydown))
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onGlobalKeydown)
  clearTimeout(searchTimer)
})
</script>

<style scoped>
.cc-overlay {
  position: fixed;
  inset: 0;
  z-index: 4000;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding: 8vh 14px 20px;
  background: rgba(35, 28, 32, 0.34);
  backdrop-filter: blur(4px);
}

.cc-panel {
  width: min(720px, 100%);
  max-height: 84vh;
  display: flex;
  flex-direction: column;
  border-radius: 26px;
  padding: 0;
  overflow: hidden;
  background: var(--surface);
  box-shadow: 0 22px 60px rgba(32, 24, 28, 0.22);
}

.cc-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 12px 11px 16px;
  border-bottom: 1px solid var(--line, rgba(0, 0, 0, 0.06));
}

.cc-search-icon {
  color: var(--text-faint);
  display: inline-flex;
  flex-shrink: 0;
}

.cc-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 0.98rem;
  font-weight: 600;
  color: var(--text);
  outline: none;
  padding: 8px 0;
}

.cc-input::placeholder {
  color: var(--text-faint);
  font-weight: 500;
}

.cc-prefs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  padding: 10px 14px;
  background: var(--surface-strong);
  border-bottom: 1px solid var(--line, rgba(0, 0, 0, 0.06));
}

.cc-check {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.74rem;
  font-weight: 600;
  color: var(--text);
}

.cc-check input {
  accent-color: var(--clay, #a97862);
}

.cc-filters {
  display: flex;
  gap: 6px;
  padding: 9px 14px;
  overflow-x: auto;
  border-bottom: 1px solid var(--line, rgba(0, 0, 0, 0.06));
  scrollbar-width: none;
}

.cc-filters::-webkit-scrollbar {
  display: none;
}

.cc-filter {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  padding: 5px 10px;
  border: 0;
  border-radius: 999px;
  background: var(--surface-strong);
  color: var(--text-soft);
  font: inherit;
  font-size: 0.72rem;
  font-weight: 700;
  cursor: pointer;
}

.cc-filter.active {
  background: var(--lavender);
  color: var(--tone-ink, var(--text));
}

.cc-filter__count {
  font-size: 0.64rem;
  opacity: 0.75;
}

.cc-body {
  flex: 1;
  overflow-y: auto;
  padding: 8px 10px 12px;
  min-height: 120px;
}

.cc-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 18px 0;
}

.cc-section {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 8px;
}

.cc-section__title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 4px 6px 4px;
  font-size: 0.66rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-soft);
}

.cc-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--clay, #a97862);
}

.cc-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 9px;
  border: 0;
  border-radius: 14px;
  background: transparent;
  text-align: left;
  font: inherit;
  color: var(--text);
  cursor: pointer;
}

.cc-row:hover,
.cc-row.selected {
  background: var(--surface-strong);
}

.cc-row__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  border-radius: 11px;
  background: var(--input-bg);
  color: var(--tone-ink, var(--text));
}

.cc-row__main,
.cc-command__text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.cc-row__title {
  font-size: 0.82rem;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cc-row__title :deep(mark),
.cc-row__sub :deep(mark) {
  background: color-mix(in srgb, var(--butter) 70%, transparent);
  color: inherit;
  border-radius: 4px;
  padding: 0 2px;
}

.cc-row__sub {
  font-size: 0.7rem;
  color: var(--text-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cc-row__meta {
  font-size: 0.66rem;
  color: var(--text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cc-row__chevron {
  color: var(--text-faint);
  flex-shrink: 0;
}

.cc-command-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 4px;
}

.cc-command {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 9px;
  border: 0;
  border-radius: 14px;
  background: transparent;
  text-align: left;
  font: inherit;
  color: var(--text);
  cursor: pointer;
  min-width: 0;
}

.cc-command:hover,
.cc-command:focus-visible {
  background: var(--surface-strong);
  outline: none;
}

.cc-empty {
  padding: 16px 10px;
  text-align: center;
}

.cc-foot {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 8px 14px;
  border-top: 1px solid var(--line, rgba(0, 0, 0, 0.06));
  font-size: 0.66rem;
  color: var(--text-soft);
  background: var(--surface-strong);
}

.cc-foot kbd {
  display: inline-block;
  padding: 1px 5px;
  margin: 0 1px;
  border-radius: 5px;
  background: var(--surface);
  font: inherit;
  font-size: 0.62rem;
  font-weight: 700;
  color: var(--text);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

.cc-foot__hint {
  margin-left: auto;
}

.cc-close {
  color: var(--text-soft);
}

.cc-enter-active,
.cc-leave-active {
  transition: opacity 0.16s ease;
}

.cc-enter-active .cc-panel,
.cc-leave-active .cc-panel {
  transition: transform 0.16s ease, opacity 0.16s ease;
}

.cc-enter-from,
.cc-leave-to {
  opacity: 0;
}

.cc-enter-from .cc-panel,
.cc-leave-to .cc-panel {
  transform: translateY(-10px) scale(0.985);
}

@media (max-width: 640px) {
  .cc-overlay {
    padding: 0;
    align-items: flex-end;
  }

  .cc-panel {
    width: 100%;
    max-height: 86vh;
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
    border-top-left-radius: 26px;
    border-top-right-radius: 26px;
  }

  .cc-foot__hint {
    display: none;
  }
}
</style>
