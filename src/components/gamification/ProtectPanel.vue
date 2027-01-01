<template>
  <div class="stack">
    <div v-if="loading && !overview" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Checking your streaks…</p>
    </div>

    <ClayCard v-else-if="error" padding="lg">
      <EmptyState
        :icon="CircleAlert"
        title="Could not load streak protection"
        :text="error"
        action-label="Try again"
        :show-plus="false"
        @action="load"
      />
    </ClayCard>

    <template v-else-if="overview">
      <ClayCard tone="sky" padding="lg" class="protect-hero">
        <span class="hero-blob" aria-hidden="true"></span>
        <div class="hero-top">
          <span class="shield-badge">
            <Shield :size="26" />
          </span>
          <div class="grow">
            <p class="eyebrow">Streak Protection</p>
            <h2 class="hero-heading">{{ overview.shields }} Streak {{ overview.shields === 1 ? 'Shield' : 'Shields' }} ready</h2>
            <p class="tiny">
              A shield covers one missed day so an active streak stays alive. Your real records are never changed.
            </p>
          </div>
        </div>
        <div class="hero-facts">
          <span class="fact-pill">{{ overview.rules.mode === 'auto' ? 'Auto mode' : 'Manual mode' }}</span>
          <span class="fact-pill">Up to {{ overview.rules.maxDays }} days per 30 days</span>
          <span class="fact-pill">Streak ≥ {{ overview.rules.minStreak }} before a miss</span>
        </div>
      </ClayCard>

      <!-- Rules -->
      <ClayCard padding="md" class="stack-sm">
        <div class="row-between">
          <div>
            <p class="section-title">Protection rules</p>
            <p class="tiny">Change how shields can be used. Rules apply to future protection.</p>
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="protect-mode">Mode</label>
          <select id="protect-mode" v-model="rulesForm.mode" class="field-select">
            <option value="manual">Manual — I choose when to use a shield</option>
            <option value="auto">Auto — use a shield on a missed day when I open the app</option>
          </select>
        </div>

        <div class="rule-grid">
          <div class="field">
            <label class="field-label" for="protect-max">Max days / 30 days</label>
            <input id="protect-max" v-model.number="rulesForm.maxDays" class="field-input" type="number" min="1" max="14" inputmode="numeric" />
          </div>
          <div class="field">
            <label class="field-label" for="protect-window">Protection window (days)</label>
            <input id="protect-window" v-model.number="rulesForm.windowDays" class="field-input" type="number" min="2" max="7" inputmode="numeric" />
          </div>
          <div class="field">
            <label class="field-label" for="protect-min">Minimum streak</label>
            <input id="protect-min" v-model.number="rulesForm.minStreak" class="field-input" type="number" min="1" max="60" inputmode="numeric" />
          </div>
          <div class="field">
            <label class="field-label" for="protect-cost">Shields per protection</label>
            <input id="protect-cost" v-model.number="rulesForm.cost" class="field-input" type="number" min="1" max="5" inputmode="numeric" />
          </div>
        </div>
        <p class="tiny">
          A shield can only cover a recent missed day (within the window) right after a qualifying streak. Long-broken streaks cannot be restored.
        </p>
        <button type="button" class="btn btn-primary btn-sm btn-block" :disabled="saving || !rulesChanged" @click="saveRules">
          <LoaderCircle v-if="saving" :size="15" class="spin" />
          <Save v-else :size="15" />
          {{ saving ? 'Saving…' : 'Save rules' }}
        </button>
      </ClayCard>

      <!-- Streak sources -->
      <section class="stack-sm">
        <div>
          <p class="section-title">Your streaks</p>
          <p class="tiny">Only streaks with real activity appear here. Protected days count as covered for streak math.</p>
        </div>

        <ClayCard v-if="!overview.sources.length" padding="lg">
          <EmptyState
            :icon="Flame"
            title="No streaks yet"
            text="Keep a habit, journal, workout or self-care routine going to build a streak you can protect."
            :show-plus="false"
          />
        </ClayCard>

        <ClayCard v-for="source in overview.sources" :key="source.id" padding="md" class="source-card">
          <div class="row-start">
            <span class="source-icon" :style="{ background: source.color || 'var(--lavender)' }">
              <AppIcon :name="source.icon || 'flame'" :size="18" />
            </span>
            <div class="grow">
              <p class="source-name">{{ source.label }}</p>
              <p class="source-sub">
                {{ source.typeLabel }}
                <template v-if="source.protectedDays"> · {{ source.protectedDays }} protected {{ source.protectedDays === 1 ? 'day' : 'days' }}</template>
                <template v-if="source.usageCount"> · {{ source.usageCount }} shield{{ source.usageCount === 1 ? '' : 's' }} used in 30 days</template>
              </p>
            </div>
            <div class="source-streaks">
              <span class="streak-chip"><Flame :size="12" /> {{ source.current }}</span>
              <span class="streak-best">best {{ source.longest }}</span>
            </div>
          </div>

          <div class="candidate-list">
            <div v-for="candidate in source.candidates" :key="candidate.date" class="candidate-row">
              <div class="grow">
                <p class="candidate-date">{{ date(candidate.date) }}</p>
                <p class="candidate-reason" :class="{ 'is-ok': candidate.ok }">{{ candidate.message || 'Ready to protect' }}</p>
              </div>
              <button
                v-if="candidate.ok"
                type="button"
                class="btn btn-soft btn-sm"
                :disabled="Boolean(busyKey) || overview.shields < overview.rules.cost"
                @click="protect(source, candidate)"
              >
                <Shield :size="14" />
                {{ busyKey === `${source.id}:${candidate.date}` ? 'Protecting…' : `Protect (${overview.rules.cost})` }}
              </button>
              <span v-else class="candidate-lock">{{ shortReason(candidate.reason) }}</span>
            </div>
          </div>
        </ClayCard>
      </section>

      <!-- Usage history -->
      <ClayCard v-if="overview.usage.length" padding="md" class="stack-sm">
        <div>
          <p class="section-title">Protection history</p>
          <p class="tiny">Shields you have spent. Protections are not refunded.</p>
        </div>
        <div class="usage-list">
          <div v-for="row in overview.usage" :key="row.id" class="usage-row">
            <span class="usage-dot"><Shield :size="12" /></span>
            <div class="grow">
              <p class="usage-title">{{ typeLabel(row.streak_type) }} · {{ cleanKey(row.streak_key) }}</p>
              <p class="usage-sub">Protected {{ date(row.protected_date) }} · spent {{ row.shields_spent }}</p>
            </div>
            <span class="usage-date">{{ date(row.protected_date) }}</span>
          </div>
        </div>
      </ClayCard>
    </template>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { Shield, Flame, Save, LoaderCircle, CircleAlert } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AppIcon from 'src/components/AppIcon.vue'
import { useUiStore } from 'src/stores/ui'
import { useFormat } from 'src/composables/useFormat'
import { STREAK_TYPE_LABELS } from 'src/utils/gamification/streakProtection'
import {
  getProtectionOverview,
  updateProtectionRules,
  protectStreak
} from 'src/services/StreakProtectionService'

const props = defineProps({
  active: { type: Boolean, default: false }
})

const ui = useUiStore()
const { date } = useFormat()

const loading = ref(true)
const saving = ref(false)
const error = ref('')
const busyKey = ref('')
const overview = ref(null)
const rulesForm = reactive({
  mode: 'manual',
  maxDays: 3,
  windowDays: 2,
  minStreak: 3,
  cost: 1
})

const rulesChanged = computed(() => {
  const rules = overview.value?.rules
  if (!rules) return false
  return ['mode', 'maxDays', 'windowDays', 'minStreak', 'cost'].some(key => String(rules[key]) !== String(rulesForm[key]))
})

function syncRulesForm(rules) {
  if (!rules) return
  rulesForm.mode = rules.mode
  rulesForm.maxDays = rules.maxDays
  rulesForm.windowDays = rules.windowDays
  rulesForm.minStreak = rules.minStreak
  rulesForm.cost = rules.cost
}

function typeLabel(type) {
  return STREAK_TYPE_LABELS[type] || type
}

function cleanKey(key) {
  const text = String(key || '')
  if (text.startsWith('habit:')) return 'Habit'
  if (text.startsWith('routine:')) return 'Self-care routine'
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const REASON_SHORT = {
  invalid_date: 'Invalid date',
  not_past: 'Not a past day',
  outside_window: 'Outside window',
  already_recorded: 'Already recorded',
  already_protected: 'Protected',
  no_active_streak: 'No recent streak',
  streak_too_short: 'Streak too short',
  limit_reached: 'Monthly limit',
  no_shields: 'No shield'
}

function shortReason(reason) {
  return REASON_SHORT[reason] || 'Unavailable'
}

async function saveRules() {
  if (saving.value) return
  saving.value = true
  try {
    const next = await updateProtectionRules({
      mode: rulesForm.mode,
      maxDays: Number(rulesForm.maxDays),
      windowDays: Number(rulesForm.windowDays),
      minStreak: Number(rulesForm.minStreak),
      cost: Number(rulesForm.cost)
    })
    ui.notify('Protection rules saved', 'success', 2400)
    await load({ silent: true })
    syncRulesForm(next)
  } catch (err) {
    ui.notify(err?.message || 'Could not save protection rules.', 'error')
  } finally {
    saving.value = false
  }
}

async function protect(source, candidate) {
  if (busyKey.value) return
  busyKey.value = `${source.id}:${candidate.date}`
  try {
    await protectStreak({
      streakType: source.type,
      streakKey: source.key,
      date: candidate.date
    })
    await load({ silent: true })
  } catch (err) {
    ui.notify(err?.message || 'Could not protect this streak.', 'error')
  } finally {
    busyKey.value = ''
  }
}

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  error.value = ''
  try {
    const data = await getProtectionOverview()
    overview.value = data
    if (!saving.value) syncRulesForm(data.rules)
  } catch (err) {
    error.value = err?.message || 'Could not load streak protection.'
  } finally {
    loading.value = false
  }
}

onMounted(() => { if (props.active) load() })
watch(() => props.active, active => { if (active) load({ silent: Boolean(overview.value) }) })
watch(() => ui.tick, () => {
  if (props.active && !busyKey.value && !saving.value) load({ silent: Boolean(overview.value) })
})
</script>

<style scoped>
.protect-hero {
  position: relative;
  overflow: hidden;
}

.hero-blob {
  position: absolute;
  width: 180px;
  height: 180px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.34);
  top: -70px;
  right: -50px;
  pointer-events: none;
}

.hero-top {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 13px;
}

.shield-badge {
  width: 52px;
  height: 52px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.6);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--tone-ink, #4c3a32);
  flex-shrink: 0;
}

.hero-heading {
  font-size: 1.12rem;
  font-weight: 800;
  line-height: 1.2;
  color: var(--tone-ink, #4c3a32);
  margin-top: 2px;
}

.hero-facts {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 13px;
}

.fact-pill {
  padding: 5px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.55);
  color: var(--tone-ink, #4c3a32);
  font-size: 0.66rem;
  font-weight: 750;
}

.rule-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.source-icon {
  width: 40px;
  height: 40px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #4c3a32;
  flex-shrink: 0;
}

.source-name {
  font-size: 0.88rem;
  font-weight: 800;
  color: var(--text, #4c3a32);
  line-height: 1.25;
}

.source-sub {
  font-size: 0.66rem;
  font-weight: 650;
  color: var(--text-soft, #8a7468);
  margin-top: 1px;
}

.source-streaks {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  flex-shrink: 0;
}

.streak-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(255, 232, 168, 0.6);
  color: #7a5a2a;
  font-size: 0.7rem;
  font-weight: 800;
}

.streak-best {
  font-size: 0.62rem;
  font-weight: 700;
  color: var(--text-faint, #a9998f);
}

.candidate-list {
  margin-top: 11px;
  padding-top: 9px;
  border-top: 1px solid rgba(169, 120, 98, 0.12);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.candidate-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.candidate-date {
  font-size: 0.76rem;
  font-weight: 750;
  color: var(--text, #4c3a32);
}

.candidate-reason {
  font-size: 0.66rem;
  font-weight: 600;
  color: var(--text-faint, #a9998f);
  line-height: 1.35;
}

.candidate-reason.is-ok {
  color: #3f6b52;
}

.candidate-lock {
  font-size: 0.63rem;
  font-weight: 800;
  color: var(--text-faint, #a9998f);
  white-space: nowrap;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.usage-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.usage-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 0;
  border-top: 1px solid rgba(169, 120, 98, 0.1);
}

.usage-row:first-child {
  border-top: 0;
}

.usage-dot {
  width: 28px;
  height: 28px;
  border-radius: 10px;
  background: rgba(207, 226, 247, 0.75);
  color: #3f5f85;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.usage-title {
  font-size: 0.76rem;
  font-weight: 750;
  color: var(--text, #4c3a32);
}

.usage-sub {
  font-size: 0.64rem;
  font-weight: 600;
  color: var(--text-faint, #a9998f);
}

.usage-date {
  font-size: 0.65rem;
  font-weight: 700;
  color: var(--text-soft, #8a7468);
  white-space: nowrap;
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
