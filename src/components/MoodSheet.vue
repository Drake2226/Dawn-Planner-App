<template>
  <ClaySheet
    :model-value="modelValue"
    title="How are you feeling?"
    :subtitle="`Mood · ${dateLabel}`"
    @update:model-value="onVisible"
  >
    <form id="mood-form" novalidate @submit.prevent="submit">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <div class="mood-grid">
        <button
          v-for="mood in moodStore.moodOptions"
          :key="mood.value"
          type="button"
          class="mood-card"
          :class="{ active: form.mood === mood.value }"
          :style="{ background: form.mood === mood.value ? mood.color : undefined }"
          :aria-pressed="form.mood === mood.value"
          @click="form.mood = mood.value"
        >
          <span class="mood-card__emoji">{{ mood.emoji }}</span>
          <span>{{ mood.label }}</span>
        </button>
      </div>

      <div v-if="form.mood" class="field" style="margin-top: 14px">
        <span class="field-label">Mood intensity (optional)</span>
        <div class="intensity-row" role="group" aria-label="Mood intensity">
          <button
            v-for="level in 5"
            :key="level"
            type="button"
            class="intensity-btn"
            :class="{ active: Number(form.intensity) === level }"
            :aria-pressed="Number(form.intensity) === level"
            :aria-label="`Intensity ${level} of 5`"
            @click="form.intensity = Number(form.intensity) === level ? '' : level"
          >
            {{ level }}
          </button>
        </div>
        <span class="field-hint">1 is gentle, 5 is intense. Tap again to clear.</span>
      </div>

      <label class="field" style="margin-top: 14px">
        <span class="field-label">A short note (optional)</span>
        <textarea
          v-model.trim="form.note"
          class="field-textarea"
          style="min-height: 84px"
          maxlength="500"
          placeholder="What shaped your mood today?"
        ></textarea>
      </label>
    </form>

    <template #footer>
      <button v-if="currentMood" type="button" class="btn btn-ghost" @click="remove">Remove</button>
      <button type="button" class="btn btn-ghost" @click="close">Cancel</button>
      <button type="submit" form="mood-form" class="btn btn-primary" :disabled="saving">
        <LoaderCircle v-if="saving" :size="17" class="spin" />
        {{ saving ? 'Saving…' : 'Save mood' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue'
import { CircleAlert, LoaderCircle } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import { todayISO } from 'src/utils/dates'
import { useFormat } from 'src/composables/useFormat'
import { useMoodStore } from 'src/services/MoodSettingsService'
import { saveMood, removeMood } from 'src/services/JournalService'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  date: { type: String, default: '' },
  currentMood: { type: String, default: '' },
  currentNote: { type: String, default: '' },
  currentIntensity: { type: [Number, String], default: null }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const moodStore = useMoodStore()
const { date: formatDate } = useFormat()
const saving = ref(false)
const error = ref('')
const form = reactive({ mood: '', note: '', intensity: '' })
const dateLabel = computed(() => formatDate(props.date || todayISO()))

function onVisible(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
}

async function submit() {
  if (saving.value) return
  error.value = ''
  if (!form.mood) {
    error.value = 'Choose the mood that fits you best.'
    return
  }
  saving.value = true
  try {
    await saveMood(form.mood, form.note, props.date || todayISO(), form.intensity === '' ? null : form.intensity)
    emit('saved', form.mood)
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'Your mood could not be saved.'
  } finally {
    saving.value = false
  }
}

async function remove() {
  try {
    await removeMood(props.date || todayISO())
    emit('saved', '')
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'The mood could not be removed.'
  }
}

watch(
  () => props.modelValue,
  async open => {
    if (!open) return
    form.mood = props.currentMood || ''
    form.note = props.currentNote || ''
    form.intensity = props.currentIntensity ? Number(props.currentIntensity) : ''
    error.value = ''
    saving.value = false
    try {
      await moodStore.load()
    } catch {
      // Default moods remain available.
    }
  }
)
</script>

<style scoped>
.mood-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}

.mood-card {
  border: 0;
  border-radius: 18px;
  background: var(--input-bg);
  color: var(--text-soft);
  padding: 10px 4px 9px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  font-size: 0.69rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: var(--clay-inset);
  transition: transform 0.15s cubic-bezier(0.34, 1.56, 0.64, 1), background 0.2s ease, color 0.2s ease;
}

.mood-card:active {
  transform: scale(0.94);
}

.mood-card__emoji {
  font-size: 1.45rem;
  line-height: 1.15;
}

.mood-card.active {
  color: var(--tone-ink);
  box-shadow: 0 0 0 2.5px var(--clay), 3px 5px 10px rgba(169, 120, 98, 0.2);
  transform: translateY(-2px);
}

.intensity-row {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 7px;
}

.intensity-btn {
  min-height: 42px;
  border: 0;
  border-radius: 14px;
  background: var(--input-bg);
  box-shadow: var(--clay-inset);
  color: var(--text-soft);
  font: inherit;
  font-weight: 800;
  cursor: pointer;
}

.intensity-btn.active {
  background: var(--lavender);
  color: var(--tone-ink);
  box-shadow: 0 0 0 2px var(--clay);
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
