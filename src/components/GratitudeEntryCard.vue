<template>
  <div class="gratitude-item">
    <div v-if="item.photos && item.photos.length" class="gratitude-photo">
      <img v-if="thumb" :src="thumb" :alt="`Photo for ${item.gratitude_text}`" />
      <span v-else class="gratitude-photo-missing" title="Photo file missing">
        <ImageOff :size="17" />
      </span>
    </div>
    <div class="gratitude-body">
      <p class="gratitude-text">{{ item.gratitude_text }}</p>
      <div class="gratitude-meta">
        <span v-if="item.category_name" class="badge" :style="{ background: item.category_color || 'var(--lavender)' }">
          {{ item.category_name }}
        </span>
        <span v-if="item.entry_mood" class="badge badge--pastel">
          {{ moodStore.meta(item.entry_mood).emoji }} {{ moodStore.meta(item.entry_mood).label }}
        </span>
        <span v-if="showDate" class="tiny">{{ formatLongDate(item.entry_date, false) }}</span>
        <span v-for="tag in tagList.slice(0, 2)" :key="tag" class="tiny">#{{ tag }}</span>
        <span v-if="tagList.length > 2" class="tiny">+{{ tagList.length - 2 }}</span>
      </div>
      <div class="gratitude-actions">
        <button
          type="button"
          class="icon-btn icon-btn--sm"
          :class="{ 'is-favorite': isFavorite }"
          :aria-label="isFavorite ? 'Remove from favorites' : 'Add to favorites'"
          :aria-pressed="isFavorite"
          @click="$emit('favorite')"
        >
          <Star :size="15" :fill="isFavorite ? 'currentColor' : 'none'" />
        </button>
        <button type="button" class="icon-btn icon-btn--sm" aria-label="Edit gratitude entry" @click="$emit('edit')">
          <Pencil :size="15" />
        </button>
        <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" aria-label="Delete gratitude entry" @click="$emit('delete')">
          <Trash2 :size="15" />
        </button>
        <button v-if="item.journal_entry_id" type="button" class="text-link" style="margin-left: auto" @click="$emit('open')">
          Open in journal
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { Star, Pencil, Trash2, ImageOff } from 'lucide-vue-next'
import { useMoodStore } from 'src/services/MoodSettingsService'
import { formatLongDate } from 'src/utils/dates'

const props = defineProps({
  item: { type: Object, required: true },
  thumb: { type: String, default: '' },
  showDate: { type: Boolean, default: false }
})
defineEmits(['edit', 'delete', 'favorite', 'open'])

const moodStore = useMoodStore()
const isFavorite = computed(() => Boolean(Number(props.item.entry_is_favorite)))
const tagList = computed(() => String(props.item.entry_tags || '').split(',').map(tag => tag.trim()).filter(Boolean))
</script>

<style scoped>
.gratitude-item {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 9px;
  border-radius: 16px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.gratitude-photo {
  width: 54px;
  height: 54px;
  border-radius: 13px;
  overflow: hidden;
  background: var(--surface-strong);
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.gratitude-photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.gratitude-photo-missing {
  color: var(--text-faint);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.gratitude-body {
  flex: 1;
  min-width: 0;
}

.gratitude-text {
  font-size: 0.87rem;
  font-weight: 700;
  line-height: 1.42;
  color: var(--text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.gratitude-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 7px;
  margin-top: 6px;
}

.gratitude-actions {
  display: flex;
  align-items: center;
  gap: 3px;
  margin-top: 5px;
}

.is-favorite {
  color: #D99A2B;
}
</style>
