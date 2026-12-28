<template>
  <q-page class="page">
    <PageHeader title="Goals & Vision" subtitle="Dream it, then give it a date.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Create a goal" @click="openEditor()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div class="stack">
      <!-- Summary hero -->
      <ClayCard tone="mint" padding="lg" class="goal-hero">
        <span class="hero-blob" aria-hidden="true"></span>
        <div class="hero-top">
          <ProgressRing :value="summary.avgProgress" :size="86" :stroke="9" color="#A97862" aria-label="Average goal progress">
            <span class="hero-ring-text">{{ summary.avgProgress }}<small>%</small></span>
          </ProgressRing>
          <div class="grow">
            <p class="eyebrow">Your momentum</p>
            <h2 class="hero-heading">{{ heroMessage }}</h2>
            <p class="hero-sub">{{ summary.active }} active {{ summary.active === 1 ? 'goal' : 'goals' }} · {{ summary.milestonesDone }} milestones complete</p>
            <button type="button" class="text-link" style="margin-top: 8px" @click="tab = 'vision'">
              <Sparkles :size="14" /> Open vision board
            </button>
          </div>
        </div>
      </ClayCard>

      <div class="stat-grid">
        <StatTile label="Active goals" :value="summary.active" :icon="Target" icon-bg="var(--lavender)" />
        <StatTile label="Completed" :value="summary.completed" :icon="Trophy" icon-bg="var(--butter)" />
        <StatTile label="Milestones done" :value="summary.milestonesDone" :icon="CheckCircle2" icon-bg="var(--mint)" />
        <StatTile label="Vision pieces" :value="summary.withImage" :icon="ImageIcon" icon-bg="var(--peach)" />
      </div>

      <SegmentedControl v-model="tab" :options="tabOptions" aria-label="Goal view" />

      <div v-if="loading && !loaded" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Gathering your goals…</p>
      </div>

      <template v-else>
        <!-- Goal cards -->
        <div v-if="tab !== 'vision' && visibleGoals.length" class="stack">
          <ClayCard v-for="goal in visibleGoals" :key="goal.id" padding="md" class="goal-card">
            <div v-if="goal.image" class="goal-banner">
              <img :src="goal.image" :alt="`Vision image for ${goal.title}`" />
            </div>

            <div class="goal-head">
              <span class="goal-dot" :style="{ background: goal.color || '#DCD2FF' }" aria-hidden="true">
                <Target :size="19" />
              </span>
              <div class="grow">
                <p class="goal-title">{{ goal.title }}</p>
                <p class="goal-sub">{{ goal.category || 'Personal' }} · {{ goalTypeLabel(goal) }}</p>
              </div>
              <div class="goal-ring-wrap">
                <ProgressRing :value="Number(goal.progress) || 0" :size="52" :stroke="6" :color="goal.color || '#A97862'" :aria-label="`${goal.title} progress`">
                  <span class="goal-ring-text">{{ Math.round(Number(goal.progress) || 0) }}</span>
                </ProgressRing>
              </div>
            </div>

            <p v-if="goal.description" class="goal-desc clamp-2">{{ goal.description }}</p>

            <div class="badge-row" style="margin-top: 8px">
              <span class="badge" :class="statusBadge(goal.status)">{{ statusLabel(goal.status) }}</span>
              <span v-if="goal.target_date" class="badge"><CalendarDays :size="11" /> {{ date(goal.target_date) }}</span>
              <span v-if="goal.milestones.length" class="badge">{{ doneMilestones(goal) }}/{{ goal.milestones.length }} milestones</span>
            </div>

            <!-- Milestones -->
            <div v-if="goal.milestones.length" class="milestone-list">
              <div v-for="milestone in goal.milestones" :key="milestone.id" class="milestone-row">
                <button
                  type="button"
                  class="check check--round"
                  role="checkbox"
                  :aria-checked="Boolean(Number(milestone.is_done))"
                  :aria-label="`Toggle milestone ${milestone.title}`"
                  @click="toggleMilestone(milestone)"
                >
                  <Check :size="14" :stroke-width="3" />
                </button>
                <div class="grow">
                  <p class="milestone-title" :class="{ 'is-done': Number(milestone.is_done) }">{{ milestone.title }}</p>
                  <p v-if="milestone.due_date" class="tiny">{{ date(milestone.due_date) }}</p>
                </div>
                <button
                  type="button"
                  class="icon-btn icon-btn--sm"
                  :aria-label="`Delete milestone ${milestone.title}`"
                  @click="removeMilestone(milestone)"
                >
                  <X :size="14" />
                </button>
              </div>
            </div>

            <!-- Progress slider for goals without milestones -->
            <div v-else class="progress-slider">
              <div class="row-between tiny">
                <span>Progress</span>
                <span class="strong">{{ Number(goal.progress) || 0 }}%</span>
              </div>
              <input
                class="range"
                type="range"
                min="0"
                max="100"
                step="5"
                :value="Number(goal.progress) || 0"
                :aria-label="`Progress for ${goal.title}`"
                @change="changeProgress(goal, $event.target.value)"
              />
            </div>

            <div class="goal-actions">
              <button type="button" class="btn btn-soft btn-sm" @click="openMilestoneSheet(goal)">
                <Plus :size="15" /> Milestone
              </button>
              <button type="button" class="btn btn-soft btn-sm" @click="openEditor(goal)">
                <Pencil :size="15" /> Edit
              </button>
              <button
                v-if="goal.status !== 'archived'"
                type="button"
                class="btn btn-soft btn-sm"
                @click="setStatus(goal, 'archived')"
              >
                <Archive :size="15" /> Archive
              </button>
              <button v-else type="button" class="btn btn-soft btn-sm" @click="setStatus(goal, 'active')">
                <RotateCcw :size="15" /> Reopen
              </button>
              <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" :aria-label="`Delete ${goal.title}`" @click="askDelete(goal)">
                <Trash2 :size="16" />
              </button>
            </div>
          </ClayCard>
        </div>

        <!-- Vision board -->
        <div v-else-if="tab === 'vision' && visionGoals.length" class="vision-grid">
          <button
            v-for="goal in visionGoals"
            :key="goal.id"
            type="button"
            class="vision-tile"
            :style="{ background: goal.color || '#DCD2FF' }"
            :aria-label="`Edit goal ${goal.title}`"
            @click="openEditor(goal)"
          >
            <img v-if="goal.image" :src="goal.image" :alt="`Vision image for ${goal.title}`" />
            <span v-else class="vision-fallback">
              <Target :size="26" />
            </span>
            <span class="vision-overlay">
              <span class="vision-title">{{ goal.title }}</span>
              <span class="vision-meta">{{ Math.round(Number(goal.progress) || 0) }}% · {{ statusLabel(goal.status) }}</span>
            </span>
          </button>
        </div>

        <!-- Empty states -->
        <ClayCard v-else padding="lg">
          <EmptyState
            v-if="!goals.length"
            :icon="Target"
            title="Set your first goal"
            text="Choose something that matters, break it into small milestones, and let the planner keep it close."
            action-label="Create a goal"
            @action="openEditor()"
          />
          <EmptyState
            v-else-if="tab === 'vision'"
            :icon="ImageIcon"
            title="Your vision board is blank"
            text="Add a photo to any goal and it will appear here as a visual reminder of what you are building."
            :show-plus="false"
            action-label="See active goals"
            @action="tab = 'active'"
          />
          <EmptyState
            v-else-if="tab === 'archived'"
            :icon="Archive"
            title="No archived goals"
            text="Goals you archive wait here quietly. You can reopen them whenever you are ready."
            :show-plus="false"
          />
          <EmptyState
            v-else-if="tab === 'completed'"
            :icon="Trophy"
            title="No completed goals yet"
            text="Every milestone you tick moves a goal closer to this shelf. Keep going."
            :show-plus="false"
            action-label="See active goals"
            @action="tab = 'active'"
          />
          <EmptyState
            v-else
            :icon="Target"
            title="No active goals"
            text="Create a new goal or reopen one from your archive to begin again."
            action-label="Create a goal"
            @action="openEditor()"
          />
        </ClayCard>
      </template>
    </div>

    <!-- Goal editor -->
    <GoalEditorSheet v-model="editorOpen" :goal="editingGoal" @saved="onGoalSaved" />

    <!-- Milestone sheet -->
    <ClaySheet v-model="milestoneOpen" title="Add a milestone" :subtitle="milestoneGoal?.title || ''">
      <form id="milestone-form" novalidate @submit.prevent="saveMilestone">
        <label class="field">
          <span class="field-label">Milestone</span>
          <input v-model.trim="milestoneForm.title" class="field-input" type="text" maxlength="140" placeholder="A small, clear step" autocomplete="off" />
        </label>
        <label class="field">
          <span class="field-label">Due date (optional)</span>
          <input v-model="milestoneForm.due_date" class="field-input" type="date" />
        </label>
        <p class="form-note">
          <Flag :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>Progress is calculated from milestones, so keep them small enough to finish.</span>
        </p>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="milestoneOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="milestone-form" :disabled="saving">Add milestone</button>
      </template>
    </ClaySheet>

    <!-- Confirm delete -->
    <ClaySheet v-model="confirmState.open" :title="confirmState.title" :subtitle="confirmState.text">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runDelete">
          <LoaderCircle v-if="confirmBusy" :size="17" class="spin" />
          Delete goal
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Plus, Target, Trophy, Archive, Pencil, Trash2, Check, X, CalendarDays, Image as ImageIcon,
  RotateCcw, Flag, Sparkles, CheckCircle2, LoaderCircle
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ProgressRing from 'src/components/ProgressRing.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import GoalEditorSheet from 'src/components/GoalEditorSheet.vue'
import { useUiStore } from 'src/stores/ui'
import { useFormat } from 'src/composables/useFormat'
import {
  getGoalsWithMilestones, addGoalMilestone, toggleGoalMilestone, deleteGoalMilestone,
  updateGoalProgress, setGoalStatus, deleteGoalById
} from 'src/services/GoalService'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const { date } = useFormat()

const tabOptions = [
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
  { value: 'archived', label: 'Archived' },
  { value: 'vision', label: 'Vision' }
]

const tab = ref('active')
const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const goals = ref([])

const editorOpen = ref(false)
const editingGoal = ref(null)

const milestoneOpen = ref(false)
const milestoneGoal = ref(null)
const milestoneForm = reactive({ title: '', due_date: '' })

const confirmState = reactive({ open: false, title: '', text: '', goal: null })
const confirmBusy = ref(false)

const summary = computed(() => {
  const active = goals.value.filter(goal => goal.status === 'active')
  const completed = goals.value.filter(goal => goal.status === 'completed')
  const milestonesDone = goals.value.reduce(
    (total, goal) => total + goal.milestones.filter(milestone => Number(milestone.is_done)).length,
    0
  )
  const avgProgress = active.length
    ? Math.round(active.reduce((total, goal) => total + (Number(goal.progress) || 0), 0) / active.length)
    : 0
  return {
    active: active.length,
    completed: completed.length,
    milestonesDone,
    avgProgress,
    withImage: goals.value.filter(goal => Boolean(goal.image)).length
  }
})

const heroMessage = computed(() => {
  if (!summary.value.active) return 'A blank page, full of possibility'
  if (summary.value.avgProgress >= 75) return 'So close you can feel it'
  if (summary.value.avgProgress >= 40) return 'Steady progress, well done'
  return 'Small steps, real direction'
})

const visibleGoals = computed(() => {
  if (tab.value === 'vision') return []
  return goals.value.filter(goal => goal.status === tab.value)
})

const visionGoals = computed(() => goals.value.filter(goal => goal.status !== 'archived'))

function statusLabel(value) {
  if (value === 'completed') return 'Completed'
  if (value === 'archived') return 'Archived'
  return 'Active'
}

function statusBadge(value) {
  if (value === 'completed') return 'badge--mint'
  if (value === 'archived') return 'badge--butter'
  return 'badge--sky'
}

function goalTypeLabel(goal) {
  return goal.goal_type === 'long' ? 'Long-term' : 'Short-term'
}

function doneMilestones(goal) {
  return goal.milestones.filter(milestone => Number(milestone.is_done)).length
}

function openEditor(goal = null) {
  editingGoal.value = goal
  editorOpen.value = true
}

async function onGoalSaved() {
  await load()
}

function openMilestoneSheet(goal) {
  milestoneGoal.value = goal
  Object.assign(milestoneForm, { title: '', due_date: '' })
  milestoneOpen.value = true
}

async function saveMilestone() {
  if (saving.value || !milestoneGoal.value) return
  if (!milestoneForm.title.trim()) {
    ui.notify('Give the milestone a short title.', 'error')
    return
  }
  saving.value = true
  try {
    await addGoalMilestone(milestoneGoal.value.id, milestoneForm.title, milestoneForm.due_date || null)
    milestoneOpen.value = false
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not add the milestone.', 'error')
  } finally {
    saving.value = false
  }
}

async function toggleMilestone(milestone) {
  try {
    await toggleGoalMilestone(milestone.id)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not update the milestone.', 'error')
  }
}

async function removeMilestone(milestone) {
  try {
    await deleteGoalMilestone(milestone.id)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not delete the milestone.', 'error')
  }
}

async function changeProgress(goal, value) {
  try {
    await updateGoalProgress(goal.id, value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not update progress.', 'error')
  }
}

async function setStatus(goal, status) {
  try {
    await setGoalStatus(goal.id, status)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not update the goal.', 'error')
  }
}

function askDelete(goal) {
  Object.assign(confirmState, {
    open: true,
    title: `Delete “${goal.title}”?`,
    text: 'This removes the goal and its milestones from this device. This cannot be undone.',
    goal
  })
}

async function runDelete() {
  if (confirmBusy.value || !confirmState.goal) return
  confirmBusy.value = true
  try {
    await deleteGoalById(confirmState.goal.id)
    confirmState.open = false
    confirmState.goal = null
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not delete the goal.', 'error')
  } finally {
    confirmBusy.value = false
  }
}

async function load() {
  loading.value = true
  try {
    const [open, archived] = await Promise.all([
      getGoalsWithMilestones(),
      getGoalsWithMilestones({ status: 'archived' })
    ])
    goals.value = [...open, ...archived]
    loaded.value = true
  } catch (err) {
    ui.notify(err?.message || 'Could not load your goals.', 'error')
  } finally {
    loading.value = false
  }
}

async function handleQuery() {
  const query = route.query || {}
  if (!query.goal) return
  const queryId = String(query.goal)
  // The route watcher can fire before the goal list finishes loading, so fall
  // back to reading the goal straight from the database.
  let goal = goals.value.find(item => String(item.id) === queryId)
  if (!goal) {
    try {
      goal = await getGoalWithMilestones(Number(query.goal))
    } catch {
      goal = null
    }
  }
  // Strip the deep-link query before opening the sheet: navigating while a
  // q-dialog is visible makes Quasar close it again.
  const nextQuery = { ...route.query }
  delete nextQuery.goal
  await router.replace({ path: route.path, query: nextQuery })
  if (!goal) return
  tab.value = goal.status === 'archived' ? 'archived' : goal.status === 'completed' ? 'completed' : 'active'
  openEditor(goal)
}

onMounted(async () => {
  await load()
  await handleQuery()
})

watch(() => ui.tick, load)
watch(() => route.query, query => {
  if (query.goal) handleQuery()
})
</script>

<style scoped>
.goal-hero {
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
  align-items: center;
  gap: 16px;
}

.hero-ring-text {
  font-size: 1.2rem;
  font-weight: 800;
  color: var(--tone-ink);
  line-height: 1;
}

.hero-ring-text small {
  font-size: 0.68em;
  font-weight: 700;
}

.hero-heading {
  font-size: 1.12rem;
  font-weight: 800;
  line-height: 1.25;
  margin-top: 2px;
}

.hero-sub {
  font-size: 0.8rem;
  font-weight: 650;
  color: var(--tone-ink-soft);
  margin-top: 3px;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.badge-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.goal-card {
  border-radius: 22px;
}

.goal-banner {
  margin: -16px -16px 14px;
  border-radius: 22px 22px 0 0;
  overflow: hidden;
  max-height: 170px;
}

.goal-banner img {
  width: 100%;
  height: 100%;
  max-height: 170px;
  object-fit: cover;
  display: block;
}

.goal-head {
  display: flex;
  align-items: flex-start;
  gap: 11px;
}

.goal-dot {
  width: 40px;
  height: 40px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--tone-ink);
  box-shadow: 3px 4px 10px rgba(169, 120, 98, 0.18), -2px -2px 7px rgba(255, 255, 255, 0.6);
}

.goal-title {
  font-size: 1rem;
  font-weight: 800;
  line-height: 1.28;
  color: var(--text);
  overflow-wrap: anywhere;
}

.goal-sub {
  font-size: 0.76rem;
  font-weight: 650;
  color: var(--text-soft);
  margin-top: 2px;
}

.goal-ring-wrap {
  flex-shrink: 0;
}

.goal-ring-text {
  font-size: 0.78rem;
  font-weight: 800;
}

.goal-desc {
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--text-soft);
  line-height: 1.5;
  margin-top: 9px;
}

.milestone-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 12px;
  padding-top: 8px;
  border-top: 1px solid var(--border-soft);
}

.milestone-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 5px 0;
}

.milestone-title {
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--text);
  line-height: 1.35;
}

.milestone-title.is-done {
  color: var(--text-faint);
  text-decoration: line-through;
}

.progress-slider {
  margin-top: 12px;
}

.range {
  width: 100%;
  accent-color: var(--clay);
  height: 28px;
  cursor: pointer;
}

.goal-actions {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  margin-top: 12px;
}

.vision-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.vision-tile {
  position: relative;
  border: 0;
  padding: 0;
  border-radius: 20px;
  overflow: hidden;
  aspect-ratio: 4 / 5;
  cursor: pointer;
  box-shadow: var(--clay-shadow);
  color: var(--tone-ink);
}

.vision-tile img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.vision-fallback {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.75;
}

.vision-overlay {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 26px 11px 11px;
  text-align: left;
  background: linear-gradient(to top, rgba(69, 67, 74, 0.72), rgba(69, 67, 74, 0));
  color: #fff;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.vision-title {
  font-size: 0.82rem;
  font-weight: 800;
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.vision-meta {
  font-size: 0.68rem;
  font-weight: 650;
  opacity: 0.88;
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
