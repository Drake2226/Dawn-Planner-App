<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Guided Journaling" subtitle="Gentle prompts and structured reflection, at your pace." :back="true" @back="router.push('/journal')">
      <template #actions>
        <button v-if="!activeSession" type="button" class="icon-btn icon-btn--primary" aria-label="Add custom prompt" @click="openCustomPrompt">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <JournalNav />

    <div class="stack">
      <!-- Active guided session -->
      <template v-if="activeSession">
        <ClayCard padding="md" class="session-head">
          <div class="row-between" style="margin-bottom: 9px">
            <button type="button" class="text-link" @click="backToBrowse">
              <ArrowLeft :size="15" /> Back to prompts
            </button>
            <span class="badge badge--lavender">{{ activeSession.category }}</span>
          </div>
          <p class="eyebrow">Guided session</p>
          <p class="session-title">{{ sessionForm.title || activeSession.category }}</p>
          <p class="tiny" style="margin-top: 3px">
            {{ autosaveLabel }}
            <template v-if="lastSavedAt"> · saved {{ formatTimeOnly(lastSavedAt) }}</template>
          </p>
          <div class="field-row" style="margin-top: 10px">
            <label class="field">
              <span class="field-label">Session title</span>
              <input v-model.trim="sessionForm.title" class="field-input" type="text" maxlength="160" @input="scheduleAutosave" />
            </label>
            <label class="field">
              <span class="field-label">Date</span>
              <input v-model="sessionForm.session_date" class="field-input" type="date" @change="scheduleAutosave" />
            </label>
          </div>
        </ClayCard>

        <ClayCard v-for="(answer, index) in answers" :key="answer.id || index" padding="md" class="question-card">
          <div class="row-start" style="gap: 8px; align-items: flex-start">
            <span class="q-number">{{ index + 1 }}</span>
            <div class="grow">
              <label :for="`guided-answer-${index}`" class="q-text">{{ answer.question_text }}</label>
              <textarea
                :id="`guided-answer-${index}`"
                v-model="answer.response_text"
                class="field-textarea"
                style="min-height: 110px; margin-top: 8px"
                maxlength="6000"
                :placeholder="answerPlaceholder(index)"
                @input="scheduleAutosave"
              ></textarea>
            </div>
          </div>
        </ClayCard>

        <ClayCard padding="md">
          <p v-if="sessionError" class="form-error" role="alert" style="margin-bottom: 9px">
            <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
            <span>{{ sessionError }}</span>
          </p>
          <div class="session-actions">
            <button type="button" class="btn btn-ghost" :disabled="sessionBusy" @click="askDeleteDraft">
              <Trash2 :size="15" /> Delete draft
            </button>
            <button type="button" class="btn btn-soft" :disabled="sessionBusy" @click="saveDraftNow(true)">
              <LoaderCircle v-if="sessionBusy && sessionAction === 'draft'" :size="15" class="spin" />
              <Save v-else :size="15" /> Save draft
            </button>
            <button type="button" class="btn btn-primary" :disabled="sessionBusy" @click="complete">
              <LoaderCircle v-if="sessionBusy && sessionAction === 'complete'" :size="15" class="spin" />
              <Check v-else :size="15" /> Complete &amp; save entry
            </button>
          </div>
          <p class="tiny" style="margin-top: 8px">
            Completing saves all answers as one guided journal entry. Your answers are kept separately too.
            AI-assisted reflection is not enabled; your words never leave this device.
          </p>
        </ClayCard>
      </template>

      <!-- Browse prompts and sessions -->
      <template v-else>
        <div v-if="loadingPrompts && !loaded" class="page-loading">
          <div class="boot-spinner"></div>
          <p class="tiny">Gathering gentle prompts…</p>
        </div>

        <ClayCard v-else-if="loadError" padding="lg">
          <EmptyState :icon="CircleAlert" title="Guided journaling could not load" :text="loadError" action-label="Try again" :show-plus="false" @action="loadBrowse" />
        </ClayCard>

        <template v-else>
          <!-- Daily prompt -->
          <ClayCard tone="butter" padding="md" class="daily-card">
            <div class="row-start" style="gap: 9px">
              <span class="icon-bubble icon-bubble--sm" style="background: rgba(255, 255, 255, 0.5); color: var(--tone-ink)">
                <Sun :size="18" />
              </span>
              <div class="grow">
                <p class="eyebrow">Today's prompt</p>
                <p class="daily-prompt">{{ dailyPrompt?.prompt_text || 'Add a custom prompt to begin.' }}</p>
                <p v-if="dailyPrompt" class="tiny" style="color: var(--tone-ink-soft); margin-top: 3px">{{ dailyPrompt.category }}</p>
              </div>
            </div>
            <div class="row-between" style="margin-top: 11px; gap: 7px">
              <button type="button" class="btn btn-soft btn-sm" :disabled="!dailyPrompt" @click="shuffleDailyPrompt">
                <Shuffle :size="15" /> Another prompt
              </button>
              <button type="button" class="btn btn-primary btn-sm" :disabled="!dailyPrompt || starting" @click="startDailyPrompt">
                <LoaderCircle v-if="starting" :size="15" class="spin" />
                <PenLine v-else :size="15" /> Start writing
              </button>
            </div>
          </ClayCard>

          <!-- Drafts -->
          <div class="section-head">
            <h2 class="section-title">Drafts</h2>
            <span class="tiny">{{ drafts.length }} saved</span>
          </div>
          <ClayCard v-if="drafts.length" padding="sm">
            <div class="stack-sm">
              <div v-for="draft in drafts" :key="draft.id" class="draft-row">
                <span class="draft-icon"><FilePenLine :size="17" /></span>
                <div class="grow" style="min-width: 0">
                  <p class="list-title clamp-2">{{ draft.title }}</p>
                  <p class="list-sub">{{ draft.category }} · {{ formatLongDate(draft.session_date, false) }}</p>
                </div>
                <div class="draft-actions">
                  <button type="button" class="btn btn-soft btn-sm" @click="continueDraft(draft.id)">Continue</button>
                  <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" :aria-label="`Delete draft ${draft.title}`" @click="askDeleteDraftById(draft)">
                    <Trash2 :size="15" />
                  </button>
                </div>
              </div>
            </div>
          </ClayCard>
          <ClayCard v-else padding="md" class="empty-soft">
            <p class="tiny">No drafts yet. Start a prompt or a category session and your work saves as a draft automatically.</p>
          </ClayCard>

          <!-- Categories -->
          <div class="section-head">
            <h2 class="section-title">Start a guided session</h2>
            <span class="tiny">Multiple related questions</span>
          </div>
          <div class="category-grid">
            <ClayCard
              v-for="category in categories"
              :key="category.name"
              padding="sm"
              interactive
              role="button"
              tabindex="0"
              class="category-card"
              @click="startCategory(category.name)"
              @keydown.enter="startCategory(category.name)"
            >
              <div class="row-between">
                <span class="category-icon" :style="{ background: category.bg }"><component :is="category.icon" :size="18" /></span>
                <span class="badge badge--pastel">{{ category.count }}</span>
              </div>
              <p class="category-name">{{ category.name }}</p>
              <p class="tiny">{{ category.blurb }}</p>
            </ClayCard>
          </div>

          <!-- Prompt library -->
          <div class="section-head" style="margin-top: 4px">
            <h2 class="section-title">Prompt library</h2>
            <button type="button" class="text-link" @click="openCustomPrompt"><Plus :size="14" /> Custom prompt</button>
          </div>
          <ClayCard padding="md">
            <label class="search-box">
              <Search :size="17" class="search-icon" />
              <input v-model="promptFilters.search" type="search" placeholder="Search prompts…" aria-label="Search guided prompts" autocomplete="off" />
              <button v-if="promptFilters.search" type="button" class="icon-btn icon-btn--sm" aria-label="Clear prompt search" @click="promptFilters.search = ''">
                <X :size="15" />
              </button>
            </label>
            <div class="chip-row" style="margin-top: 9px" role="group" aria-label="Filter prompts by category">
              <button type="button" class="chip" :class="{ 'chip--active': !promptFilters.category }" :aria-pressed="!promptFilters.category" @click="promptFilters.category = ''">All</button>
              <button
                v-for="name in categories.map(item => item.name)"
                :key="name"
                type="button"
                class="chip"
                :class="{ 'chip--active': promptFilters.category === name }"
                :aria-pressed="promptFilters.category === name"
                @click="promptFilters.category = promptFilters.category === name ? '' : name"
              >{{ name }}</button>
            </div>
            <div class="chip-row" style="margin-top: 7px">
              <button type="button" class="chip" :class="{ 'chip--active': promptFilters.favoritesOnly }" :aria-pressed="promptFilters.favoritesOnly" @click="promptFilters.favoritesOnly = !promptFilters.favoritesOnly">
                <Star :size="13" :fill="promptFilters.favoritesOnly ? 'currentColor' : 'none'" /> Favorites
              </button>
            </div>

            <div v-if="prompts.length" class="prompt-list" style="margin-top: 10px">
              <div v-for="prompt in prompts" :key="prompt.id" class="prompt-row">
                <div class="grow" style="min-width: 0">
                  <p class="prompt-text">{{ prompt.prompt_text }}</p>
                  <p class="tiny">{{ prompt.category }}<template v-if="Number(prompt.is_default) === 0"> · Custom</template></p>
                </div>
                <div class="prompt-actions">
                  <button
                    type="button"
                    class="icon-btn icon-btn--sm"
                    :class="{ 'is-favorite': Number(prompt.is_favorite) }"
                    :aria-label="Number(prompt.is_favorite) ? `Remove ${prompt.prompt_text} from favorites` : `Favorite ${prompt.prompt_text}`"
                    :aria-pressed="Boolean(Number(prompt.is_favorite))"
                    @click="toggleFavorite(prompt)"
                  >
                    <Star :size="16" :fill="Number(prompt.is_favorite) ? 'currentColor' : 'none'" />
                  </button>
                  <button type="button" class="btn btn-soft btn-sm" :disabled="starting" @click="startSinglePrompt(prompt)">
                    Write
                  </button>
                  <button v-if="Number(prompt.is_default) === 0" type="button" class="icon-btn icon-btn--sm icon-btn--danger" :aria-label="`Delete custom prompt ${prompt.prompt_text}`" @click="askDeletePrompt(prompt)">
                    <Trash2 :size="15" />
                  </button>
                </div>
              </div>
            </div>
            <p v-else class="tiny" style="margin-top: 10px">No prompts match these filters. Try another search or add a custom prompt.</p>
          </ClayCard>

          <!-- Completed sessions -->
          <template v-if="completed.length">
            <div class="section-head">
              <h2 class="section-title">Completed sessions</h2>
            </div>
            <ClayCard padding="sm">
              <div class="stack-sm">
                <div v-for="session in completed" :key="session.id" class="draft-row">
                  <span class="draft-icon" style="background: var(--mint)"><Check :size="17" /></span>
                  <div class="grow" style="min-width: 0">
                    <p class="list-title clamp-2">{{ session.title }}</p>
                    <p class="list-sub">{{ session.category }} · {{ formatLongDate(session.session_date, false) }}</p>
                  </div>
                  <button
                    v-if="session.journal_entry_id"
                    type="button"
                    class="btn btn-soft btn-sm"
                    @click="openCompletedEntry(session)"
                  >Open</button>
                  <span v-else class="badge badge--pastel">Entry deleted</span>
                </div>
              </div>
            </ClayCard>
          </template>

          <!-- Prompt history -->
          <div v-if="history.length" class="section-head">
            <h2 class="section-title">Reflection history</h2>
            <span class="tiny">Recent answers</span>
          </div>
          <ClayCard v-if="history.length" padding="md">
            <div class="stack-sm">
              <div v-for="item in history" :key="item.id" class="history-row">
                <p class="prompt-text" style="font-size: 0.82rem">{{ item.question_text }}</p>
                <p class="history-answer clamp-2">{{ item.response_text }}</p>
                <div class="row-between" style="margin-top: 4px">
                  <span class="tiny">{{ formatLongDate(item.session_date, false) }} · {{ item.session_category }}</span>
                  <button v-if="item.journal_entry_id" type="button" class="text-link" @click="openHistoryEntry(item)">Open entry</button>
                </div>
              </div>
            </div>
          </ClayCard>

          <p class="tiny" style="text-align: center; padding: 0 12px">
            Prompts are saved locally. AI-assisted reflection is not configured in this build, so no journal text is sent to an external service.
          </p>
        </template>
      </template>
    </div>

    <!-- Custom prompt sheet -->
    <ClaySheet v-model="customOpen" title="New custom prompt" subtitle="Add a question that fits your season of life.">
      <form id="custom-prompt-form" novalidate @submit.prevent="saveCustomPrompt">
        <p v-if="customError" class="form-error" role="alert">
          <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>{{ customError }}</span>
        </p>
        <label class="field">
          <span class="field-label">Category</span>
          <select v-model="customForm.category" class="field-select">
            <option v-for="category in categories" :key="category.name" :value="category.name">{{ category.name }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Prompt</span>
          <textarea v-model.trim="customForm.prompt_text" class="field-textarea" style="min-height: 96px" maxlength="300" placeholder="What would you like to ask yourself?"></textarea>
        </label>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="customOpen = false">Cancel</button>
        <button type="submit" form="custom-prompt-form" class="btn btn-primary" :disabled="customSaving">
          <LoaderCircle v-if="customSaving" :size="16" class="spin" />
          Save prompt
        </button>
      </template>
    </ClaySheet>

    <!-- Confirm sheet -->
    <ClaySheet v-model="confirmState.open" :title="confirmState.title" :subtitle="confirmState.text">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runConfirm">
          <LoaderCircle v-if="confirmBusy" :size="16" class="spin" />
          {{ confirmState.confirmLabel }}
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRouter, onBeforeRouteLeave } from 'vue-router'
import {
  Plus, ArrowLeft, Sun, Shuffle, PenLine, FilePenLine, Check, Save, Trash2, Search, X, Star,
  LoaderCircle, CircleAlert, Heart, Sprout, Flower2, SunMedium, Telescope
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import JournalNav from 'src/components/JournalNav.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import {
  GUIDED_PROMPT_CATEGORIES, listPrompts, addCustomPrompt, togglePromptFavorite, deleteCustomPrompt,
  getDailyPrompt, randomPrompt, listPromptHistory, startSession, getSession, saveDraft, completeSession,
  deleteDraftSession, listDraftSessions, listCompletedSessions
} from 'src/services/GuidedJournalService'
import { formatLongDate, isValidISO, todayISO } from 'src/utils/dates'

const router = useRouter()
const ui = useUiStore()

const categoryMeta = {
  'Self-Reflection': { blurb: 'Look back on your day with honesty.', bg: 'var(--peach)', icon: Heart },
  'Emotional Reflection': { blurb: 'Name feelings and what shaped them.', bg: 'var(--rose)', icon: Heart },
  'Personal Growth': { blurb: 'Find one small step forward.', bg: 'var(--mint)', icon: Sprout },
  'Mindfulness': { blurb: 'Return to this moment.', bg: 'var(--sky)', icon: Flower2 },
  'Daily Reflection': { blurb: 'Best moment, challenge, lesson.', bg: 'var(--butter)', icon: SunMedium },
  'Future Self': { blurb: 'Write to who you are becoming.', bg: 'var(--lavender)', icon: Telescope }
}

const loadingPrompts = ref(false)
const loaded = ref(false)
const loadError = ref('')
const starting = ref(false)
const dailyPrompt = ref(null)
const prompts = ref([])
const allPromptCounts = ref({})
const drafts = ref([])
const completed = ref([])
const history = ref([])
const promptFilters = reactive({ search: '', category: '', favoritesOnly: false })
let promptTimer = null

const activeSession = ref(null)
const answers = ref([])
const sessionForm = reactive({ title: '', session_date: todayISO() })
const sessionBusy = ref(false)
const sessionAction = ref('')
const sessionError = ref('')
const autosaveLabel = ref('Draft saved automatically')
const lastSavedAt = ref('')
let autosaveTimer = null
let dirty = false
let flushing = false
let leaving = false

const customOpen = ref(false)
const customForm = reactive({ category: GUIDED_PROMPT_CATEGORIES[0], prompt_text: '' })
const customError = ref('')
const customSaving = ref(false)

const confirmState = reactive({ open: false, title: '', text: '', confirmLabel: 'Confirm', action: null })
const confirmBusy = ref(false)

const categories = computed(() => GUIDED_PROMPT_CATEGORIES.map(name => ({
  name,
  blurb: categoryMeta[name]?.blurb || 'Reflect with a short prompt.',
  bg: categoryMeta[name]?.bg || 'var(--lavender)',
  icon: categoryMeta[name]?.icon || Heart,
  count: allPromptCounts.value[name] || 0
})))

function formatTimeOnly(value) {
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

function answerPlaceholder(index) {
  return index === 0 ? 'Start writing here…' : 'Take your time. A few honest lines are enough.'
}

async function loadPromptsOnly() {
  try {
    prompts.value = await listPrompts({ ...promptFilters })
    if (promptFilters.search || promptFilters.category || promptFilters.favoritesOnly) {
      const all = await listPrompts({})
      const counts = {}
      for (const row of all) counts[row.category] = (counts[row.category] || 0) + 1
      allPromptCounts.value = counts
    }
  } catch (err) {
    ui.notify(err?.message || 'Prompts could not be loaded.', 'error')
  }
}

async function loadBrowse() {
  loadingPrompts.value = true
  loadError.value = ''
  try {
    const [allPrompts, todayPrompt, draftRows, completedRows, historyRows] = await Promise.all([
      listPrompts({ ...promptFilters }),
      getDailyPrompt(todayISO()),
      listDraftSessions(30),
      listCompletedSessions(10),
      listPromptHistory(8)
    ])
    prompts.value = allPrompts
    dailyPrompt.value = todayPrompt
    drafts.value = draftRows
    completed.value = completedRows
    history.value = historyRows
    const all = await listPrompts({})
    const counts = {}
    for (const row of all) counts[row.category] = (counts[row.category] || 0) + 1
    allPromptCounts.value = counts
    loaded.value = true
  } catch (err) {
    loadError.value = err?.message || 'Guided journaling could not be loaded.'
  } finally {
    loadingPrompts.value = false
  }
}

async function shuffleDailyPrompt() {
  try {
    const next = await randomPrompt({ excludeIds: dailyPrompt.value ? [dailyPrompt.value.id] : [] })
    if (next) dailyPrompt.value = next
  } catch (err) {
    ui.notify(err?.message || 'Another prompt could not be loaded.', 'error')
  }
}

function prepareSession(session) {
  activeSession.value = session
  sessionForm.title = session.title
  sessionForm.session_date = session.session_date
  answers.value = (session.responses || []).map(row => ({
    id: row.id,
    prompt_id: row.prompt_id,
    question_text: row.question_text,
    response_text: row.response_text || ''
  }))
  sessionError.value = ''
  sessionBusy.value = false
  sessionAction.value = ''
  autosaveLabel.value = 'Draft saved automatically'
  lastSavedAt.value = session.updated_at || ''
  dirty = false
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

async function startSinglePrompt(prompt) {
  if (starting.value) return
  starting.value = true
  try {
    const session = await startSession({ prompt, mode: 'single', date: todayISO() })
    prepareSession(session)
  } catch (err) {
    ui.notify(err?.message || 'That session could not be started.', 'error')
  } finally {
    starting.value = false
  }
}

async function startDailyPrompt() {
  if (!dailyPrompt.value) return
  await startSinglePrompt(dailyPrompt.value)
}

async function startCategory(category) {
  if (starting.value) return
  starting.value = true
  try {
    const session = await startSession({ category, mode: 'multi', date: todayISO() })
    prepareSession(session)
  } catch (err) {
    ui.notify(err?.message || 'That session could not be started.', 'error')
  } finally {
    starting.value = false
  }
}

async function continueDraft(id) {
  try {
    const session = await getSession(id)
    if (!session) throw new Error('That draft could not be found.')
    if (session.status === 'completed') {
      await loadBrowse()
      return
    }
    prepareSession(session)
  } catch (err) {
    ui.notify(err?.message || 'The draft could not be opened.', 'error')
  }
}

function sessionPayload() {
  return {
    title: sessionForm.title,
    session_date: sessionForm.session_date,
    answers: answers.value.map(answer => ({
      id: answer.id,
      prompt_id: answer.prompt_id,
      question_text: answer.question_text,
      response_text: answer.response_text || ''
    }))
  }
}

function scheduleAutosave() {
  if (!activeSession.value || activeSession.value.status === 'completed') return
  dirty = true
  autosaveLabel.value = 'Saving…'
  clearTimeout(autosaveTimer)
  autosaveTimer = setTimeout(() => { saveDraftNow(false) }, 700)
}

async function saveDraftNow(showToast = false) {
  if (!activeSession.value) return
  if (flushing) return
  clearTimeout(autosaveTimer)
  if (!isValidISO(sessionForm.session_date)) {
    sessionError.value = 'Choose a valid session date.'
    autosaveLabel.value = 'Not saved'
    return
  }
  flushing = true
  sessionError.value = ''
  if (showToast) {
    sessionBusy.value = true
    sessionAction.value = 'draft'
  }
  try {
    const updated = await saveDraft(activeSession.value.id, sessionPayload())
    activeSession.value = updated
    // Keep response ids linked so later saves update instead of duplicating.
    for (const answer of answers.value) {
      if (answer.id) continue
      const match = (updated.responses || []).find(row => row.question_text === answer.question_text && (row.prompt_id ?? null) === (answer.prompt_id ?? null))
      if (match) answer.id = match.id
    }
    dirty = false
    lastSavedAt.value = new Date().toISOString()
    autosaveLabel.value = 'Draft saved'
    if (showToast) ui.notify('Draft saved')
  } catch (err) {
    sessionError.value = err?.message || 'The draft could not be saved.'
    autosaveLabel.value = 'Not saved'
    if (showToast) ui.notify(sessionError.value, 'error')
  } finally {
    flushing = false
    if (showToast) {
      sessionBusy.value = false
      sessionAction.value = ''
    }
  }
}

async function flushPending() {
  if (!activeSession.value || !dirty) return
  await saveDraftNow(false)
}

async function backToBrowse() {
  clearTimeout(autosaveTimer)
  await flushPending()
  activeSession.value = null
  answers.value = []
  await loadBrowse()
}

async function complete() {
  if (!activeSession.value || sessionBusy.value) return
  if (!isValidISO(sessionForm.session_date)) {
    sessionError.value = 'Choose a valid session date.'
    return
  }
  if (!answers.value.some(answer => String(answer.response_text || '').trim())) {
    sessionError.value = 'Write at least one response before completing the session.'
    return
  }
  sessionBusy.value = true
  sessionAction.value = 'complete'
  sessionError.value = ''
  clearTimeout(autosaveTimer)
  try {
    await completeSession(activeSession.value.id, sessionPayload())
    activeSession.value = null
    answers.value = []
    dirty = false
    await loadBrowse()
  } catch (err) {
    sessionError.value = err?.message || 'The session could not be completed.'
    ui.notify(sessionError.value, 'error')
  } finally {
    sessionBusy.value = false
    sessionAction.value = ''
  }
}

function askDeleteDraft() {
  if (!activeSession.value) return
  const id = activeSession.value.id
  claimConfirm(
    'Delete this draft?',
    'All answers in this draft will be removed. This cannot be undone.',
    'Delete draft',
    async () => {
      await deleteDraftSession(id)
      activeSession.value = null
      answers.value = []
      dirty = false
      await loadBrowse()
    }
  )
}

function askDeleteDraftById(draft) {
  claimConfirm(
    `Delete draft “${draft.title}”?`,
    'All answers in this draft will be removed. Completed journal entries stay.',
    'Delete draft',
    async () => {
      await deleteDraftSession(draft.id)
      await loadBrowse()
    }
  )
}

function askDeletePrompt(prompt) {
  claimConfirm(
    'Delete this custom prompt?',
    `“${prompt.prompt_text}” will be removed from your prompt library. Existing entries stay.`,
    'Delete prompt',
    async () => {
      await deleteCustomPrompt(prompt.id)
      await loadPromptsOnly()
    }
  )
}

function claimConfirm(title, text, confirmLabel, action) {
  Object.assign(confirmState, { open: true, title, text, confirmLabel, action })
}

async function runConfirm() {
  if (confirmBusy.value || !confirmState.action) return
  confirmBusy.value = true
  try {
    await confirmState.action()
    confirmState.open = false
  } catch (err) {
    ui.notify(err?.message || 'That action could not be completed.', 'error')
  } finally {
    confirmBusy.value = false
  }
}

async function toggleFavorite(prompt) {
  try {
    await togglePromptFavorite(prompt.id, !Number(prompt.is_favorite))
    await loadPromptsOnly()
  } catch (err) {
    ui.notify(err?.message || 'The favorite could not be updated.', 'error')
  }
}

function openCustomPrompt() {
  customForm.category = promptFilters.category || GUIDED_PROMPT_CATEGORIES[0]
  customForm.prompt_text = ''
  customError.value = ''
  customSaving.value = false
  customOpen.value = true
}

async function saveCustomPrompt() {
  if (customSaving.value) return
  customError.value = ''
  if (!customForm.prompt_text.trim()) {
    customError.value = 'Write the prompt text first.'
    return
  }
  customSaving.value = true
  try {
    await addCustomPrompt({ category: customForm.category, prompt_text: customForm.prompt_text })
    customOpen.value = false
    await loadPromptsOnly()
  } catch (err) {
    customError.value = err?.message || 'The prompt could not be saved.'
  } finally {
    customSaving.value = false
  }
}

function openCompletedEntry(session) {
  router.push({ path: '/journal/entries', query: { entry: session.journal_entry_id, date: session.entry_date || session.session_date } })
}

function openHistoryEntry(item) {
  router.push({ path: '/journal/entries', query: { entry: item.journal_entry_id, date: item.session_date } })
}

function onVisibilityChange() {
  if (document.visibilityState === 'hidden') flushPending()
}

onMounted(async () => {
  await loadBrowse()
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange)
  clearTimeout(autosaveTimer)
  if (activeSession.value && dirty) {
    leaveFlush()
  }
})

async function leaveFlush() {
  if (flushing || leaving) return
  leaving = true
  try {
    await saveDraftNow(false)
  } finally {
    leaving = false
  }
}

onBeforeRouteLeave(async () => {
  clearTimeout(autosaveTimer)
  if (activeSession.value && dirty) await saveDraftNow(false)
})

watch(
  () => [promptFilters.search, promptFilters.category, promptFilters.favoritesOnly],
  () => {
    clearTimeout(promptTimer)
    promptTimer = setTimeout(loadPromptsOnly, 200)
  }
)
</script>

<style scoped>
.daily-card {
  position: relative;
  overflow: hidden;
}

.daily-prompt {
  font-size: 1rem;
  font-weight: 800;
  line-height: 1.35;
  color: var(--tone-ink);
  margin-top: 2px;
}

.draft-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 9px;
  border-radius: 15px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.draft-icon {
  width: 34px;
  height: 34px;
  border-radius: 12px;
  background: var(--lavender);
  color: var(--tone-ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.draft-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.empty-soft {
  background: var(--surface-muted);
}

.category-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
}

.category-card {
  border-radius: 19px;
  cursor: pointer;
  min-height: 112px;
}

.category-card:active {
  transform: translateY(1px) scale(0.985);
}

.category-icon {
  width: 34px;
  height: 34px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--tone-ink);
}

.category-name {
  font-size: 0.82rem;
  font-weight: 800;
  line-height: 1.25;
  color: var(--text);
  margin-top: 8px;
}

.search-box {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 9px 0 12px;
  border-radius: 16px;
  background: var(--input-bg);
  box-shadow: var(--clay-inset);
}

.search-box:focus-within {
  box-shadow: var(--clay-inset), 0 0 0 2px var(--clay);
}

.search-icon {
  color: var(--text-faint);
  flex-shrink: 0;
}

.search-box input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  outline: none;
  padding: 8px 0;
}

.prompt-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.prompt-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 9px;
  border-radius: 15px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.prompt-text {
  font-size: 0.84rem;
  font-weight: 800;
  line-height: 1.35;
  color: var(--text);
}

.prompt-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.is-favorite {
  color: #D99A2B;
}

.history-row {
  padding: 9px 10px;
  border-radius: 15px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.history-answer {
  font-size: 0.78rem;
  line-height: 1.5;
  color: var(--text-soft);
  margin-top: 4px;
  white-space: pre-wrap;
}

.session-head {
  border-radius: 22px;
}

.session-title {
  font-size: 1.05rem;
  font-weight: 800;
  line-height: 1.3;
  color: var(--text);
  margin-top: 2px;
  overflow-wrap: anywhere;
}

.question-card {
  border-radius: 22px;
}

.q-number {
  width: 28px;
  height: 28px;
  border-radius: 10px;
  background: var(--lavender);
  color: var(--tone-ink);
  font-size: 0.76rem;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.q-text {
  display: block;
  font-size: 0.92rem;
  font-weight: 800;
  line-height: 1.4;
  color: var(--text);
}

.session-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.session-actions .btn-primary {
  flex: 1;
  min-width: 170px;
}

.clamp-2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
