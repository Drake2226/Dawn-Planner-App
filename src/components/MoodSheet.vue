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
          v-for="mood in MOODS"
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
import { MOODS } from 'src/utils/constants'
import { todayISO } from 'src/utils/dates'
import { useFormat } from 'src/composables/useFormat'
import { saveMood, removeMood } from 'src/services/JournalService'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  date: { type: String, default: '' },
  currentMood: { type: String, default: '' },
  currentNote: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const { date: formatDate } = useFormat()
const saving = ref(false)
const error = ref('')
const form = reactive({ mood: '', note: '' })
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
    await saveMood(form.mood, form.note, props.date || todayISO())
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
  open => {
    if (!open) return
    form.mood = props.currentMood || ''
    form.note = props.currentNote || ''
    error.value = ''
    saving.value = false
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

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
