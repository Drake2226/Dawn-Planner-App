<template>
  <div class="stack">
    <div v-if="loading && !snapshot" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Waking your companion…</p>
    </div>

    <ClayCard v-else-if="error" padding="lg">
      <EmptyState
        :icon="CircleAlert"
        title="Could not load your companion"
        :text="error"
        action-label="Try again"
        :show-plus="false"
        @action="load"
      />
    </ClayCard>

    <template v-else-if="snapshot && !snapshot.exists">
      <ClayCard tone="mint" padding="lg" class="adopt-hero">
        <p class="eyebrow">A little friend</p>
        <h2 class="adopt-heading">Choose your companion</h2>
        <p class="tiny" style="margin-top: 4px">
          Your companion grows alongside your real progress. It never scolds you for resting — it is simply glad to be here.
        </p>
      </ClayCard>

      <ClayCard padding="md" class="stack-sm">
        <p class="field-label">Companion name</p>
        <input
          v-model="form.name"
          class="field-input"
          type="text"
          maxlength="24"
          placeholder="e.g. Mochi"
          aria-label="Companion name"
        />
        <p class="tiny">Up to 24 characters.</p>
      </ClayCard>

      <div class="species-grid" role="radiogroup" aria-label="Companion species">
        <button
          v-for="species in snapshot.speciesOptions"
          :key="species.id"
          type="button"
          class="species-card"
          :class="{ 'is-selected': form.species === species.id }"
          role="radio"
          :aria-checked="form.species === species.id"
          @click="form.species = species.id"
        >
          <CompanionAvatar
            :species="species.id"
            :colors="species.classic?.colors"
            mood="happy"
            stage="baby"
            :size="120"
            :label="`${species.name} preview`"
          />
          <p class="species-name">{{ species.name }}</p>
          <p class="species-tagline">{{ species.tagline }}</p>
        </button>
      </div>

      <button type="button" class="btn btn-primary btn-block" :disabled="busy || !form.name.trim()" @click="adopt">
        <Sprout :size="17" />
        {{ busy ? 'Welcome home…' : `Adopt ${form.name.trim() || 'your companion'}` }}
      </button>
    </template>

    <template v-else-if="snapshot && snapshot.exists">
      <!-- Companion hero -->
      <ClayCard tone="lavender" padding="lg" class="companion-hero">
        <span class="hero-blob" aria-hidden="true"></span>
        <div class="avatar-stage">
          <CompanionAvatar
            :species="companion.species"
            :colors="companion.colors"
            :mood="companion.mood"
            :stage="companion.stage"
            :accessories="accessories"
            :scene="scene"
            :animation="animation"
            :size="210"
            :label="`${companion.name}, your ${companion.speciesData?.name || companion.species} companion`"
          />
        </div>

        <div class="hero-copy">
          <p class="eyebrow">{{ companion.speciesData?.name }} · {{ companion.variantData?.name }}</p>
          <h2 class="companion-name">{{ companion.name }}</h2>
          <p class="companion-mood">
            <span class="mood-dot" :class="`mood-${companion.mood}`"></span>
            {{ companion.moodData?.label }} — {{ companion.moodData?.blurb }}
          </p>
        </div>

        <div class="companion-level-row">
          <span class="level-chip">Level {{ companion.levelInfo?.level }}</span>
          <span class="stage-chip">{{ companion.stageData?.label || companion.stage }}</span>
          <span class="tiny">{{ number(companion.xp) }} companion XP</span>
        </div>
        <ProgressBar
          :value="companion.levelInfo?.progressPercent || 0"
          :height="8"
          color="#A97862"
          aria-label="Companion XP progress"
          style="margin-top: 8px"
        />
        <p class="tiny" style="margin-top: 6px">
          {{ companion.stageData?.blurb }} · {{ number(companion.levelInfo?.xpRemaining || 0) }} XP to level {{ (companion.levelInfo?.level || 1) + 1 }}
        </p>
        <p v-if="companion.last_interaction_at" class="tiny" style="margin-top: 4px">
          Last adventure together: {{ dateTime(companion.last_interaction_at) }}
        </p>
      </ClayCard>

      <!-- Name + looks -->
      <ClayCard padding="md" class="stack-sm">
        <p class="section-title">Name</p>
        <div class="inline-form">
          <input
            v-model="renameValue"
            class="field-input"
            type="text"
            maxlength="24"
            aria-label="Rename companion"
            placeholder="Companion name"
          />
          <button
            type="button"
            class="btn btn-soft btn-sm"
            :disabled="busy || !renameValue.trim() || renameValue.trim() === companion.name"
            @click="rename"
          >
            Save
          </button>
        </div>
      </ClayCard>

      <ClayCard padding="md" class="stack-sm">
        <div>
          <p class="section-title">Looks</p>
          <p class="tiny">Free classic look plus extra styles from the Reward Shop.</p>
        </div>
        <div class="option-list">
          <div
            v-for="variant in snapshot.variantOptions"
            :key="variant.id"
            class="option-row"
            :class="{ 'is-active': variant.equipped }"
          >
            <span class="swatch" :style="{ background: variant.colors?.body }"></span>
            <div class="grow">
              <p class="option-name">{{ variant.name }}</p>
              <p class="option-sub">{{ variant.equipped ? 'Currently worn' : variant.free ? 'Classic look' : variant.owned ? 'Owned' : 'Available in the shop' }}</p>
            </div>
            <button
              v-if="variant.equipped && !variant.free"
              type="button"
              class="btn btn-ghost btn-sm"
              :disabled="busy"
              @click="removeLook(variant)"
            >
              Remove
            </button>
            <button
              v-else-if="variant.equipped"
              type="button"
              class="btn btn-ghost btn-sm"
              disabled
            >
              Wearing
            </button>
            <button
              v-else-if="variant.owned && variant.itemCode"
              type="button"
              class="btn btn-soft btn-sm"
              :disabled="busy"
              @click="wearLook(variant)"
            >
              Wear
            </button>
            <button
              v-else-if="variant.free"
              type="button"
              class="btn btn-soft btn-sm"
              :disabled="busy || !equippedPaidVariant"
              @click="wearClassic"
            >
              Wear
            </button>
            <button
              v-else
              type="button"
              class="btn btn-ghost btn-sm"
              @click="$emit('navigate', 'shop')"
            >
              Shop
            </button>
          </div>
        </div>
      </ClayCard>

      <ClayCard padding="md" class="stack-sm">
        <div>
          <p class="section-title">Accessories & scenes</p>
          <p class="tiny">Equip one item per slot from the accessories you own.</p>
        </div>
        <div v-if="snapshot.accessoryOptions.length" class="option-list">
          <div
            v-for="item in snapshot.accessoryOptions"
            :key="item.code"
            class="option-row"
            :class="{ 'is-active': isAccessoryEquipped(item) }"
          >
            <span class="option-icon" :class="`tone-${item.tone || 'butter'}`" style="color: var(--tone-ink)">
              <AppIcon :name="item.icon || 'gift'" :size="16" />
            </span>
            <div class="grow">
              <p class="option-name">{{ item.name }}</p>
              <p class="option-sub">{{ slotLabel(item) }}{{ isAccessoryEquipped(item) ? ' · Wearing' : '' }}</p>
            </div>
            <button
              v-if="isAccessoryEquipped(item)"
              type="button"
              class="btn btn-ghost btn-sm"
              :disabled="busy"
              @click="toggleAccessory(item)"
            >
              Remove
            </button>
            <button
              v-else
              type="button"
              class="btn btn-soft btn-sm"
              :disabled="busy"
              @click="toggleAccessory(item)"
            >
              Wear
            </button>
          </div>
        </div>
        <div v-else class="empty-note">
          <p class="tiny">No accessories yet. Visit the Reward Shop to find hats, scenes and more.</p>
          <button type="button" class="btn btn-soft btn-sm" @click="$emit('navigate', 'shop')">
            <Gift :size="15" /> Open Reward Shop
          </button>
        </div>
      </ClayCard>

      <!-- Reactions -->
      <ClayCard padding="md" class="stack-sm">
        <div>
          <p class="section-title">Little moments</p>
          <p class="tiny">Gentle notes from your companion.</p>
        </div>
        <div v-if="snapshot.reactions.length" class="reaction-list">
          <div v-for="reaction in snapshot.reactions" :key="reaction.id" class="reaction-row">
            <span class="reaction-bubble">{{ reaction.message }}</span>
            <span class="reaction-time">{{ triggerLabel(reaction.trigger) }} · {{ dateTime(reaction.created_at) }}</span>
          </div>
        </div>
        <p v-else class="tiny">Your companion will chime in as you go about your day.</p>
      </ClayCard>

      <ClayCard v-if="snapshot.events.length" padding="md" class="stack-sm">
        <p class="section-title">Growth diary</p>
        <div class="event-list">
          <div v-for="event in snapshot.events" :key="event.id" class="event-row">
            <span class="event-dot"></span>
            <div class="grow">
              <p class="option-name">{{ event.title || 'Companion moment' }}</p>
              <p class="option-sub">{{ event.description || dateTime(event.created_at) }}</p>
            </div>
            <span v-if="event.xp_delta" class="event-xp">+{{ event.xp_delta }} XP</span>
          </div>
        </div>
      </ClayCard>
    </template>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { Sprout, Gift, CircleAlert } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AppIcon from 'src/components/AppIcon.vue'
import CompanionAvatar from 'src/components/gamification/CompanionAvatar.vue'
import { useUiStore } from 'src/stores/ui'
import { useFormat } from 'src/composables/useFormat'
import {
  getCompanionSnapshot,
  createCompanion,
  renameCompanion,
  equipCompanionItem,
  unequipCompanionItem
} from 'src/services/CompanionService'
import { unequipReward } from 'src/services/RewardShopService'

const props = defineProps({
  active: { type: Boolean, default: false }
})
defineEmits(['navigate'])

const ui = useUiStore()
const { number, dateTime } = useFormat()

const loading = ref(true)
const busy = ref(false)
const error = ref('')
const snapshot = ref(null)
const form = reactive({ name: '', species: 'sprout' })
const renameValue = ref('')

const companion = computed(() => snapshot.value?.companion || null)

const equipped = computed(() => snapshot.value?.equipped || {})
const accessories = computed(() => ({
  hat: equipped.value.hat?.effect?.style || '',
  face: equipped.value.face?.effect?.style || '',
  neck: equipped.value.neck?.effect?.style || '',
  back: equipped.value.back?.effect?.style || ''
}))
const scene = computed(() => equipped.value.background?.effect?.scene || '')
const animation = computed(() => equipped.value.animation?.effect?.animation || '')
const equippedPaidVariant = computed(() =>
  (snapshot.value?.variantOptions || []).find(variant => variant.equipped && !variant.free) || null
)

const SLOTS = ['hat', 'face', 'neck', 'back', 'background', 'animation']
const SLOT_LABELS = {
  hat: 'Hat',
  face: 'Face',
  neck: 'Neck',
  back: 'Back',
  background: 'Scene',
  animation: 'Move'
}

const TRIGGER_LABELS = {
  task_completed: 'Task',
  habit_completed: 'Habit',
  journal_saved: 'Journal',
  mood_logged: 'Mood',
  wellness_completed: 'Wellness',
  goal_milestone: 'Goal',
  challenge_completed: 'Challenge',
  quest_completed: 'Quest',
  purchase: 'Shop',
  equip: 'Dressing up',
  streak_protected: 'Streak shield',
  book_completed: 'Book',
  return_after_break: 'Welcome back'
}

function triggerLabel(trigger) {
  return TRIGGER_LABELS[String(trigger || '')] || 'Moment'
}

function slotLabel(item) {
  if (item.effect?.slot) return SLOT_LABELS[item.effect.slot] || 'Accessory'
  if (item.effect_type === 'companion_background' || item.category === 'companion_background') return 'Scene'
  if (item.effect_type === 'companion_animation' || item.category === 'companion_animation') return 'Move'
  return 'Accessory'
}

function isAccessoryEquipped(item) {
  const eq = equipped.value
  if (item.effect_type === 'companion_background' || item.category === 'companion_background') {
    return eq.background?.code === item.code
  }
  if (item.effect_type === 'companion_animation' || item.category === 'companion_animation') {
    return eq.animation?.code === item.code
  }
  const slot = item.effect?.slot
  if (!slot || !SLOTS.includes(slot)) return false
  return eq[slot]?.code === item.code
}

async function withBusy(action, fallbackMessage) {
  if (busy.value) return
  busy.value = true
  try {
    await action()
    await load({ silent: true })
  } catch (err) {
    ui.notify(err?.message || fallbackMessage, 'error')
  } finally {
    busy.value = false
  }
}

function adopt() {
  return withBusy(async () => {
    const name = form.name.trim()
    if (!name) throw new Error('Give your companion a name first.')
    await createCompanion({ name, species: form.species })
    renameValue.value = name
  }, 'Could not adopt your companion.')
}

function rename() {
  return withBusy(async () => {
    const name = renameValue.value.trim()
    if (!name) throw new Error('Give your companion a name first.')
    await renameCompanion(name)
  }, 'Could not rename your companion.')
}

function wearLook(variant) {
  if (!variant.itemCode) return
  return withBusy(() => equipCompanionItem(variant.itemCode), 'Could not wear this look.')
}

function removeLook(variant) {
  if (!variant.itemCode) return
  return withBusy(() => unequipCompanionItem(variant.itemCode), 'Could not change this look.')
}

function wearClassic() {
  const paid = equippedPaidVariant.value
  if (!paid?.itemCode) return
  return withBusy(() => unequipReward(paid.itemCode), 'Could not switch to the classic look.')
}

function toggleAccessory(item) {
  return withBusy(
    () => (isAccessoryEquipped(item) ? unequipCompanionItem(item.code) : equipCompanionItem(item.code)),
    'Could not update accessories.'
  )
}

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  error.value = ''
  try {
    const data = await getCompanionSnapshot({ refresh: true })
    snapshot.value = data
    if (data.exists) {
      if (!renameValue.value) renameValue.value = data.companion.name
      else if (!busy.value) renameValue.value = data.companion.name
    }
  } catch (err) {
    error.value = err?.message || 'Could not load your companion.'
  } finally {
    loading.value = false
  }
}

onMounted(() => { if (props.active) load() })
watch(() => props.active, active => { if (active) load({ silent: Boolean(snapshot.value) }) })
watch(() => ui.tick, () => { if (props.active && !busy.value) load({ silent: Boolean(snapshot.value) }) })
</script>

<style scoped>
.adopt-hero,
.companion-hero {
  position: relative;
  overflow: hidden;
}

.adopt-heading {
  font-size: 1.25rem;
  font-weight: 800;
  color: var(--tone-ink, #4c3a32);
  margin-top: 2px;
}

.species-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 9px;
}

.species-card {
  border: 2px solid transparent;
  border-radius: 22px;
  background: var(--surface, #fff);
  box-shadow: var(--clay-shadow, 0 6px 16px rgba(169, 120, 98, 0.14));
  padding: 8px 6px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  text-align: center;
  transition: transform 0.18s ease, border-color 0.18s ease;
}

.species-card:active {
  transform: scale(0.98);
}

.species-card.is-selected {
  border-color: var(--clay, #a97862);
  background: var(--clay-soft, #f1d9cb);
}

.species-name {
  font-size: 0.86rem;
  font-weight: 800;
  color: var(--text, #4c3a32);
}

.species-tagline {
  font-size: 0.63rem;
  font-weight: 600;
  line-height: 1.35;
  color: var(--text-soft, #8a7468);
}

.hero-blob {
  position: absolute;
  width: 200px;
  height: 200px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.32);
  top: -80px;
  right: -60px;
  pointer-events: none;
}

.avatar-stage {
  display: flex;
  justify-content: center;
  position: relative;
}

.hero-copy {
  position: relative;
  text-align: center;
  margin-top: 4px;
}

.companion-name {
  font-size: 1.35rem;
  font-weight: 800;
  color: var(--tone-ink, #4c3a32);
  line-height: 1.15;
}

.companion-mood {
  font-size: 0.74rem;
  font-weight: 650;
  color: var(--tone-ink-soft, #6d5a50);
  margin-top: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  flex-wrap: wrap;
}

.mood-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #f4c64f;
  display: inline-block;
}

.mood-dot.mood-excited { background: #ef8f6a; }
.mood-dot.mood-relaxed { background: #8fc7b4; }
.mood-dot.mood-curious { background: #a5b4e8; }
.mood-dot.mood-encouraging { background: #f2a9bd; }
.mood-dot.mood-resting { background: #b8a8c9; }

.companion-level-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  margin-top: 12px;
}

.level-chip,
.stage-chip {
  font-size: 0.68rem;
  font-weight: 800;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.65);
  color: var(--tone-ink, #4c3a32);
}

.stage-chip {
  background: rgba(255, 255, 255, 0.4);
}

.inline-form {
  display: flex;
  gap: 8px;
}

.inline-form .field-input {
  flex: 1;
  min-width: 0;
}

.option-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.option-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 9px;
  border-radius: 16px;
  background: var(--surface-muted, rgba(245, 237, 231, 0.55));
  border: 1.5px solid transparent;
}

.option-row.is-active {
  border-color: var(--clay, #a97862);
  background: var(--clay-soft, rgba(241, 217, 203, 0.6));
}

.swatch {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  box-shadow: 0 2px 5px rgba(120, 90, 75, 0.2);
  flex-shrink: 0;
}

.option-icon {
  width: 30px;
  height: 30px;
  border-radius: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.option-name {
  font-size: 0.8rem;
  font-weight: 800;
  color: var(--text, #4c3a32);
  line-height: 1.25;
}

.option-sub {
  font-size: 0.66rem;
  font-weight: 600;
  color: var(--text-soft, #8a7468);
}

.empty-note {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.reaction-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.reaction-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.reaction-bubble {
  align-self: flex-start;
  max-width: 92%;
  padding: 8px 12px;
  border-radius: 16px 16px 16px 5px;
  background: var(--lavender, #dcd2ff);
  color: #453861;
  font-size: 0.77rem;
  font-weight: 650;
  line-height: 1.4;
}

.reaction-time {
  font-size: 0.62rem;
  font-weight: 600;
  color: var(--text-faint, #a9998f);
  padding-left: 2px;
}

.event-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.event-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 0;
  border-top: 1px solid rgba(169, 120, 98, 0.1);
}

.event-row:first-child {
  border-top: 0;
}

.event-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--clay, #a97862);
  opacity: 0.55;
  flex-shrink: 0;
}

.event-xp {
  font-size: 0.68rem;
  font-weight: 800;
  color: var(--clay-strong, #8f614e);
  white-space: nowrap;
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}
</style>
