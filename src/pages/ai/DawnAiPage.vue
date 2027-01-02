<template>
  <q-page class="page">
    <PageHeader eyebrow="Dawn AI" title="Your private AI layer" subtitle="Grounded in your real records. Local first, always under your control." />

    <div class="stack">
      <AiSectionNav />

      <!-- Status hero -->
      <ClayCard tone="lavender" padding="md" class="ai-hero">
        <span class="ai-hero__blob" aria-hidden="true"></span>
        <div class="ai-hero__row">
          <span class="icon-bubble ai-hero__icon"><Sparkles :size="21" /></span>
          <div class="grow">
            <p class="eyebrow">Dawn AI</p>
            <h2 class="ai-hero__title">{{ statusTitle }}</h2>
            <p class="ai-hero__sub">{{ statusSubtitle }}</p>
          </div>
          <button type="button" class="icon-btn ai-hero__settings" aria-label="Open Dawn AI settings" @click="router.push('/ai/settings')">
            <Settings2 :size="18" />
          </button>
        </div>
        <div class="ai-hero__chips">
          <span class="ai-hero__chip"><ShieldCheck :size="13" /> No provider keys in the app</span>
          <span class="ai-hero__chip"><Cpu :size="13" /> Works offline with local analysis</span>
          <span class="ai-hero__chip"><CheckCircle2 :size="13" /> Writes need confirmation</span>
        </div>
      </ClayCard>

      <!-- Ask / command -->
      <section>
        <div class="section-head" style="margin: 4px 2px 9px">
          <h2 class="section-title">Ask or command</h2>
          <button v-if="ai.preferences?.save_conversations" type="button" class="text-link" @click="openHistory">
            <History :size="14" /> History
          </button>
        </div>
        <ClayCard padding="md">
          <label class="field" style="margin-bottom: 8px">
            <span class="field-label">Natural language control</span>
            <textarea
              v-model="input"
              class="field-textarea"
              rows="2"
              maxlength="1000"
              placeholder="Ask about your day, budget or habits — or ask to add a task, event or expense."
              @keydown.ctrl.enter.prevent="send()"
              @keydown.meta.enter.prevent="send()"
            ></textarea>
          </label>
          <div class="row-between" style="gap: 8px; flex-wrap: wrap">
            <span class="tiny">Read questions run immediately. Changes only show a preview first.</span>
            <div class="row-center" style="gap: 8px">
              <button v-if="feed.length" type="button" class="btn btn-ghost btn-sm" :disabled="busy" @click="newChat">
                <Plus :size="15" /> New
              </button>
              <button type="button" class="btn btn-primary btn-sm" :disabled="!input.trim() || busy" @click="send()">
                <LoaderCircle v-if="busy" :size="15" class="spin" />
                <Send v-else :size="15" />
                {{ busy ? 'Thinking…' : 'Send' }}
              </button>
            </div>
          </div>

          <div class="chip-row" style="margin-top: 10px">
            <button v-for="example in examples" :key="example" type="button" class="chip chip--plain ai-example" :disabled="busy" @click="send(example)">
              {{ example }}
            </button>
          </div>
          <p v-if="!ai.preferences?.ai_enabled || !ai.hasProvider" class="ai-local-note">
            <Info :size="14" />
            <span>
              {{ !ai.preferences?.ai_enabled ? 'Dawn AI provider use is off in settings.' : 'No AI gateway is configured.' }}
              Local deterministic answers and safe command previews still work. AI suggestions need a configured gateway and consent.
            </span>
          </p>
        </ClayCard>
      </section>

      <!-- Conversation feed -->
      <section v-if="feed.length" class="stack-sm" aria-live="polite">
        <template v-for="entry in feed" :key="entry.id">
          <ClayCard v-if="entry.role === 'user'" padding="sm" class="ai-user-msg">
            <p class="ai-user-msg__label">You</p>
            <p class="ai-user-msg__text">{{ entry.text }}</p>
          </ClayCard>

          <ActionPreviewCard
            v-else-if="entry.response?.kind === 'action' && entry.action"
            :action="entry.action"
            :busy="Boolean(entry.actionBusy)"
            :error="entry.actionError || ''"
            :result-summary="entry.resultSummary || ''"
            @confirm="confirmEntry(entry)"
            @cancel="cancelEntry(entry)"
          />

          <ClayCard v-else-if="entry.response?.kind === 'answer'" padding="sm" class="ai-answer">
            <div class="ai-answer__head">
              <AiSourceBadge :source="entry.response.source" />
              <AiSourceBadge v-if="entry.response.isEstimate" source="forecast" />
              <span class="tiny grow">{{ moduleLabel(entry.response.module) }}</span>
            </div>
            <p class="ai-answer__text">{{ entry.response.answer }}</p>
            <ul v-if="entry.response.points?.length" class="ai-answer__points">
              <li v-for="(point, index) in entry.response.points" :key="index">{{ point }}</li>
            </ul>
            <p v-if="entry.response.basis" class="tiny ai-answer__basis">
              <Database :size="12" /> Based on: {{ entry.response.basis }}
              <template v-if="entry.response.source === 'ai' && entry.response.meta?.provider"> · {{ entry.response.meta.provider }}{{ entry.response.meta?.model ? ` / ${entry.response.meta.model}` : '' }}</template>
            </p>
            <p v-if="entry.response.source === 'ai'" class="tiny ai-answer__basis">
              AI suggestions may be imperfect. Check important figures against the module.
            </p>
          </ClayCard>

          <ClayCard v-else-if="entry.response?.kind === 'error' || entry.error" padding="sm">
            <p class="form-error" role="alert" style="margin: 0">
              <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
              <span>{{ entry.error || entry.response?.message || 'Something went wrong.' }}</span>
            </p>
          </ClayCard>

          <ClayCard v-else padding="sm" class="ai-info">
            <div class="row-start">
              <span class="icon-bubble icon-bubble--sm" style="background: var(--surface-muted); color: var(--tone-ink)">
                <Sparkles :size="16" />
              </span>
              <p class="ai-info__text">{{ entry.response?.message || entry.text }}</p>
            </div>
          </ClayCard>
        </template>
      </section>

      <!-- Quick links -->
      <section>
        <div class="section-head" style="margin: 4px 2px 9px">
          <h2 class="section-title">AI features</h2>
        </div>
        <div class="ai-feature-grid">
          <ClayCard v-for="item in features" :key="item.to" padding="sm" interactive role="button" tabindex="0" class="ai-feature-tile" @click="router.push(item.to)" @keydown.enter="router.push(item.to)">
            <div class="ai-feature-tile__top">
              <span class="icon-bubble icon-bubble--sm" :style="{ background: item.bg, color: 'var(--tone-ink)' }">
                <component :is="item.icon" :size="18" />
              </span>
              <ArrowUpRight :size="17" class="muted" />
            </div>
            <p class="ai-feature-tile__title">{{ item.label }}</p>
            <p class="ai-feature-tile__desc">{{ item.desc }}</p>
          </ClayCard>
        </div>
      </section>

      <!-- Recommendations -->
      <section v-if="recommendations.length">
        <div class="section-head" style="margin: 4px 2px 9px">
          <h2 class="section-title"> Suggestions from your data</h2>
        </div>
        <RecommendationList :recommendations="recommendations" :busy-id="recBusyId" @accept="acceptRec" @dismiss="dismissRec" />
      </section>

      <p class="tiny ai-footnote">
        Dawn AI separates local deterministic analysis, cached results and AI suggestions. Forecasts are estimates. Provider requests only include the compact data you allow in settings.
      </p>
    </div>

    <!-- Conversation history sheet -->
    <ClaySheet v-model="historyOpen" title="Conversation history" subtitle="Stored on this device only.">
      <div v-if="!conversations.length" class="empty-inline">No saved conversations yet.</div>
      <div v-else class="stack-sm">
        <div v-for="conv in conversations" :key="conv.id" class="ai-history-row">
          <button type="button" class="ai-history-main" @click="loadConversation(conv.id)">
            <span class="strong">{{ conv.title }}</span>
            <span class="tiny">{{ formatWhen(conv.updated_at) }} · {{ conv.feature }}</span>
          </button>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Delete conversation" @click="removeConversation(conv.id)">
            <Trash2 :size="16" />
          </button>
        </div>
      </div>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import {
  Sparkles, Settings2, ShieldCheck, Cpu, CheckCircle2, History, Plus, Send, LoaderCircle, Info,
  CircleAlert, Database, ArrowUpRight, Sun, Wallet, Sprout, NotebookPen, CalendarRange, Trash2
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import AiSectionNav from 'src/components/ai/AiSectionNav.vue'
import AiSourceBadge from 'src/components/ai/AiSourceBadge.vue'
import ActionPreviewCard from 'src/components/ai/ActionPreviewCard.vue'
import RecommendationList from 'src/components/ai/RecommendationList.vue'
import { useAiStore } from 'src/stores/ai'
import { useUiStore } from 'src/stores/ui'
import {
  CONTROL_EXAMPLES, handleControlText, getConversationMessages, listConversations, deleteConversation
} from 'src/services/ai/assistantService'
import { confirmAction, cancelAction, getAction } from 'src/services/ai/actionService'
import {
  listRecommendationsForFeatures, acceptRecommendation, dismissRecommendation
} from 'src/services/ai/recommendationService'

const router = useRouter()
const route = useRoute()
const ui = useUiStore()
const ai = useAiStore()

const input = ref(typeof route.query.q === 'string' ? route.query.q.slice(0, 1000) : '')
const busy = ref(false)
const feed = ref([])
const conversationId = ref(null)
const recommendations = ref([])
const recBusyId = ref(null)
const historyOpen = ref(false)
const conversations = ref([])
let localId = 0

const examples = CONTROL_EXAMPLES.slice(0, 7)

const features = [
  { label: 'Daily Planning', desc: 'Prioritize today around real commitments.', icon: Sun, bg: 'var(--peach)', to: '/ai/daily' },
  { label: 'Budget Intelligence', desc: 'Spending patterns, anomalies and forecasts.', icon: Wallet, bg: 'var(--butter)', to: '/ai/budget' },
  { label: 'Habit Intelligence', desc: 'Consistency, weekday patterns and goal links.', icon: Sprout, bg: 'var(--mint)', to: '/ai/habits' },
  { label: 'Journal Intelligence', desc: 'Consent-first reflection without diagnoses.', icon: NotebookPen, bg: 'var(--rose)', to: '/ai/journal' },
  { label: 'Weekly Life Review', desc: 'Your week compared with real records.', icon: CalendarRange, bg: 'var(--lavender)', to: '/ai/weekly' },
  { label: 'AI Settings', desc: 'Providers, sharing, consent and data controls.', icon: Settings2, bg: 'var(--sky)', to: '/ai/settings' }
]

const statusTitle = computed(() => {
  if (!ai.preferences) return 'Loading Dawn AI…'
  if (!ai.preferences.ai_enabled) return 'Local-only mode'
  if (!ai.hasProvider) return 'Local-only mode — no gateway yet'
  const provider = ai.status?.defaultProvider
  return provider ? `AI gateway ready · ${provider.name}` : 'AI gateway ready'
})

const statusSubtitle = computed(() => {
  if (!ai.preferences) return 'Checking your device settings.'
  if (ai.localOnly) {
    return 'Every feature still works with deterministic local analysis. Add a gateway URL in settings to enable AI wording.'
  }
  const provider = ai.status?.defaultProvider
  const model = provider?.model && provider.model !== 'default' ? ` (${provider.model})` : ''
  return `AI features can use ${provider?.name || 'your gateway'}${model}. Prompts only include what your sharing toggles allow.`
})

const moduleLabels = {
  general: 'Overview', budget: 'Budget', habits: 'Habits', tasks: 'Tasks & calendar', goals: 'Goals',
  daily: 'Daily planning', weekly: 'Weekly review', journal: 'Journal privacy'
}
function moduleLabel(key) {
  return moduleLabels[key] || 'Dawn AI'
}

function pushEntry(entry) {
  localId += 1
  feed.value.push({ id: `local-${localId}`, ...entry })
  return feed.value[feed.value.length - 1]
}

async function send(preset = '') {
  const text = String(preset || input.value || '').trim()
  if (!text || busy.value) return
  const original = input.value
  input.value = ''
  pushEntry({ role: 'user', text })
  busy.value = true
  try {
    const response = await handleControlText(text, { conversationId: conversationId.value })
    if (response.conversationId) conversationId.value = response.conversationId
    if (response.kind === 'navigate' && response.path) {
      pushEntry({ role: 'assistant', response: { kind: 'info', message: response.message || `Opening ${response.label || 'page'}…` } })
      ui.notify(response.message || 'Opening…', 'info')
      await router.push(response.path)
      return
    }
    pushEntry({
      role: 'assistant',
      response,
      action: response.kind === 'action' ? response.action : null,
      actionBusy: false,
      actionError: '',
      resultSummary: ''
    })
    if (response.kind === 'action') ai.refresh(true).catch(() => {})
  } catch (error) {
    pushEntry({ role: 'assistant', response: { kind: 'error', message: String(error?.message || 'Dawn AI could not process that request.') }, error: String(error?.message || 'Dawn AI could not process that request.') })
  } finally {
    busy.value = false
    if (!input.value && original === '') input.value = ''
  }
}

function findEntryByActionId(actionId) {
  return feed.value.find(entry => entry.action && Number(entry.action.id) === Number(actionId))
}

async function confirmEntry(entry) {
  if (!entry.action || entry.actionBusy) return
  entry.actionBusy = true
  entry.actionError = ''
  try {
    const res = await confirmAction(entry.action.id)
    entry.action = res.action
    entry.resultSummary = res.result?.summary || 'Saved.'
    ui.notify(res.alreadyExecuted ? 'Already saved earlier' : 'Saved', 'success')
    ai.refresh(true).catch(() => {})
    loadRecommendations()
  } catch (error) {
    entry.actionError = String(error?.message || 'The change could not be saved.')
    try {
      entry.action = await getAction(entry.action.id)
    } catch {
      // Keep the previous card; the error message is shown.
    }
  } finally {
    entry.actionBusy = false
  }
}

async function cancelEntry(entry) {
  if (!entry.action || entry.actionBusy) return
  entry.actionBusy = true
  entry.actionError = ''
  try {
    const res = await cancelAction(entry.action.id)
    entry.action = res.action
    ui.notify('Cancelled — nothing was changed', 'info')
  } catch (error) {
    entry.actionError = String(error?.message || 'Could not cancel this preview.')
  } finally {
    entry.actionBusy = false
  }
}

function newChat() {
  feed.value = []
  conversationId.value = null
}

async function openHistory() {
  historyOpen.value = true
  try {
    conversations.value = await listConversations(30)
  } catch {
    conversations.value = []
  }
}

async function loadConversation(id) {
  const result = await getConversationMessages(id)
  const rows = []
  for (const message of result.messages || []) {
    if (message.role === 'user') {
      rows.push({ id: `msg-${message.id}`, role: 'user', text: message.content })
      continue
    }
    const structured = message.structured || {}
    if (structured.kind === 'action' && structured.action_id) {
      const action = await getAction(structured.action_id).catch(() => null)
      rows.push({
        id: `msg-${message.id}`,
        role: 'assistant',
        response: { kind: action ? 'action' : 'info', message: message.content },
        action,
        actionBusy: false,
        actionError: '',
        resultSummary: action?.result?.summary || ''
      })
      continue
    }
    if (structured.kind === 'answer') {
      rows.push({
        id: `msg-${message.id}`,
        role: 'assistant',
        response: {
          kind: 'answer',
          module: structured.module,
          source: structured.source || 'local',
          basis: structured.basis || '',
          isEstimate: Boolean(structured.isEstimate),
          points: structured.points || [],
          meta: structured.meta || {},
          answer: message.content.replace(/\n\nSource: (AI|Local deterministic analysis).*$/s, '').trim()
        }
      })
      continue
    }
    rows.push({ id: `msg-${message.id}`, role: 'assistant', response: { kind: 'info', message: message.content || structured.message || '' } })
  }
  feed.value = rows
  conversationId.value = id
  historyOpen.value = false
}

async function removeConversation(id) {
  try {
    await deleteConversation(id)
    conversations.value = conversations.value.filter(item => Number(item.id) !== Number(id))
    if (Number(conversationId.value) === Number(id)) newChat()
  } catch (error) {
    ui.notify(error?.message || 'Could not delete conversation.', 'error')
  }
}

async function loadRecommendations() {
  try {
    recommendations.value = await listRecommendationsForFeatures(['budget', 'habits', 'weekly'], { status: 'active', limit: 4 })
  } catch {
    recommendations.value = []
  }
}

async function acceptRec(item) {
  recBusyId.value = item.id
  try {
    await acceptRecommendation(item.id)
    await loadRecommendations()
  } catch (error) {
    ui.notify(error?.message || 'Could not update suggestion.', 'error')
  } finally {
    recBusyId.value = null
  }
}

async function dismissRec(item) {
  recBusyId.value = item.id
  try {
    await dismissRecommendation(item.id)
    await loadRecommendations()
  } catch (error) {
    ui.notify(error?.message || 'Could not dismiss suggestion.', 'error')
  } finally {
    recBusyId.value = null
  }
}

function formatWhen(value) {
  try {
    const date = new Date(value)
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' · ' + date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  } catch {
    return ''
  }
}

watch(() => route.query.q, value => {
  if (typeof value === 'string' && value.trim()) input.value = value.slice(0, 1000)
})

onMounted(async () => {
  ai.refresh(true)
  loadRecommendations()
  if (route.query.q) input.value = String(route.query.q).slice(0, 1000)
})
</script>

<style scoped>
.ai-hero {
  position: relative;
  overflow: hidden;
  isolation: isolate;
}
.ai-hero__blob {
  position: absolute;
  width: 150px;
  height: 150px;
  border-radius: 50%;
  right: -52px;
  top: -68px;
  background: rgba(255, 255, 255, 0.25);
  pointer-events: none;
}
.ai-hero__row {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  position: relative;
  z-index: 1;
}
.ai-hero__icon {
  background: rgba(255, 255, 255, 0.45) !important;
  color: var(--tone-ink) !important;
  flex-shrink: 0;
}
.ai-hero__title {
  font-size: 1.08rem;
  font-weight: 800;
  line-height: 1.25;
  color: var(--tone-ink);
  margin-top: 2px;
  overflow-wrap: anywhere;
}
.ai-hero__sub {
  font-size: 0.76rem;
  font-weight: 600;
  line-height: 1.45;
  color: var(--tone-ink-soft);
  margin-top: 3px;
}
.ai-hero__settings {
  background: rgba(255, 255, 255, 0.45) !important;
  color: var(--tone-ink) !important;
  flex-shrink: 0;
}
.ai-hero__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 11px;
  position: relative;
  z-index: 1;
}
.ai-hero__chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.66rem;
  font-weight: 700;
  color: var(--tone-ink);
  background: rgba(255, 255, 255, 0.42);
  border-radius: 999px;
  padding: 4px 8px;
}
.ai-example {
  font-size: 0.72rem;
  padding: 6px 10px;
  flex-shrink: 0;
}
.ai-local-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 10px;
  font-size: 0.72rem;
  line-height: 1.45;
  color: var(--text-soft);
  background: var(--surface-muted);
  padding: 8px 10px;
  border-radius: 12px;
}
.ai-user-msg {
  margin-left: auto;
  max-width: 88%;
  background: var(--surface-muted) !important;
}
.ai-user-msg__label {
  font-size: 0.62rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-faint);
}
.ai-user-msg__text {
  font-size: 0.84rem;
  font-weight: 700;
  line-height: 1.45;
  margin-top: 2px;
  overflow-wrap: anywhere;
}
.ai-answer__head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.ai-answer__text {
  font-size: 0.86rem;
  line-height: 1.55;
  margin-top: 8px;
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.ai-answer__points {
  margin: 8px 0 0;
  padding-left: 18px;
  display: grid;
  gap: 4px;
  font-size: 0.79rem;
  line-height: 1.45;
  color: var(--text-soft);
}
.ai-answer__basis {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  margin-top: 9px;
  line-height: 1.4;
}
.ai-info__text {
  font-size: 0.82rem;
  line-height: 1.5;
  white-space: pre-line;
}
.ai-feature-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(148px, 1fr));
  gap: 10px;
}
.ai-feature-tile {
  cursor: pointer;
}
.ai-feature-tile__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.ai-feature-tile__title {
  font-size: 0.83rem;
  font-weight: 800;
  line-height: 1.3;
}
.ai-feature-tile__desc {
  font-size: 0.7rem;
  line-height: 1.4;
  color: var(--text-soft);
  margin-top: 3px;
}
.ai-footnote {
  line-height: 1.5;
  padding: 0 2px 8px;
}
.ai-history-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 4px;
  border-bottom: 1px solid var(--surface-muted);
}
.ai-history-row:last-child {
  border-bottom: 0;
}
.ai-history-main {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  text-align: left;
  font: inherit;
  color: var(--text);
  cursor: pointer;
  padding: 4px;
  border-radius: 10px;
}
.ai-history-main:hover {
  background: var(--surface-muted);
}
.ai-history-main .strong {
  overflow-wrap: anywhere;
  font-size: 0.84rem;
}
.empty-inline {
  padding: 18px 6px;
  text-align: center;
  color: var(--text-soft);
  font-size: 0.8rem;
}
</style>
