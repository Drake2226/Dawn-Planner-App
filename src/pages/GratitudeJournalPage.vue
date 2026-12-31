<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Gratitude Journal" subtitle="Small good things, noticed and kept." :back="true" @back="router.push('/journal')">
      <template #actions>
        <button type="button" class="icon-btn" aria-label="Manage gratitude categories" @click="openCategorySheet">
          <Tags :size="20" />
        </button>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add gratitude entry" @click="openNewEntry()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <JournalNav />

    <div class="stack">
      <div v-if="loading && !loaded" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Gathering your gratitude…</p>
      </div>

      <ClayCard v-else-if="loadError" padding="lg">
        <EmptyState :icon="CircleAlert" title="Gratitude journal could not load" :text="loadError" action-label="Try again" :show-plus="false" @action="refreshAll" />
      </ClayCard>

      <template v-else>
        <!-- Today -->
        <ClayCard tone="butter" padding="md" class="today-card">
          <div class="row-between" style="margin-bottom: 8px">
            <div>
              <p class="eyebrow">Today</p>
              <h2 class="today-title">I am grateful for…</h2>
            </div>
            <span class="badge" style="background: rgba(255, 255, 255, 0.55)">{{ formatLongDate(today, false) }}</span>
          </div>

          <form class="quick-add" novalidate @submit.prevent="quickAdd">
            <label class="sr-only" for="gratitude-quick-add">Add something you are grateful for today</label>
            <input
              id="gratitude-quick-add"
              v-model="quickText"
              class="field-input quick-input"
              type="text"
              maxlength="600"
              placeholder="Add something you are grateful for today…"
              autocomplete="off"
              :disabled="quickBusy"
            />
            <button type="submit" class="btn btn-primary btn-sm" :disabled="quickBusy">
              <LoaderCircle v-if="quickBusy" :size="15" class="spin" />
              <Plus v-else :size="15" /> Add
            </button>
          </form>
          <p v-if="quickError" class="form-error" role="alert" style="margin-top: 7px">{{ quickError }}</p>
          <button type="button" class="text-link" style="margin-top: 8px" @click="openNewEntry(today)">
            <ImagePlus :size="14" /> Add with photo, category or mood
          </button>

          <div v-if="todayEntries.length" class="stack-sm" style="margin-top: 11px">
            <GratitudeEntryCard
              v-for="item in todayEntries"
              :key="item.id"
              :item="item"
              :thumb="thumbFor(item)"
              @favorite="toggleFavorite(item)"
              @edit="openEdit(item)"
              @delete="askDelete(item)"
              @open="openJournal(item)"
            />
          </div>
          <p v-else class="tiny" style="margin-top: 10px">
            Nothing yet today. One line is enough — a warm drink, a kind word, a quiet minute.
          </p>
        </ClayCard>

        <!-- Dashboard stats -->
        <div class="grat-stats">
          <ClayCard padding="sm" class="stat-mini">
            <span class="stat-mini-icon" style="background: var(--mint); color: var(--tone-ink)"><Flame :size="17" /></span>
            <p class="stat-mini-value">{{ dashboard.streak.current }}</p>
            <p class="stat-mini-label">Day streak</p>
          </ClayCard>
          <ClayCard padding="sm" class="stat-mini">
            <span class="stat-mini-icon" style="background: var(--lavender); color: var(--tone-ink)"><Trophy :size="17" /></span>
            <p class="stat-mini-value">{{ dashboard.streak.longest }}</p>
            <p class="stat-mini-label">Longest streak</p>
          </ClayCard>
          <ClayCard padding="sm" class="stat-mini">
            <span class="stat-mini-icon" style="background: var(--peach); color: var(--tone-ink)"><Heart :size="17" /></span>
            <p class="stat-mini-value">{{ dashboard.total }}</p>
            <p class="stat-mini-label">Total entries</p>
          </ClayCard>
          <ClayCard padding="sm" class="stat-mini">
            <span class="stat-mini-icon" style="background: var(--sky); color: var(--tone-ink)"><CalendarDays :size="17" /></span>
            <p class="stat-mini-value">{{ dashboard.currentMonthCount }}</p>
            <p class="stat-mini-label">This month</p>
          </ClayCard>
        </div>
        <p class="tiny" style="padding: 0 4px; margin-top: -2px">
          A day counts once when at least one gratitude entry is saved on that local date. Current streak stays alive if you wrote yesterday.
        </p>

        <!-- Monthly activity + categories -->
        <ClayCard padding="md">
          <div class="section-head" style="margin: 0 0 8px">
            <h2 class="section-title">Last 6 months</h2>
            <span class="tiny">{{ dashboard.total }} saved</span>
          </div>
          <div v-if="dashboard.monthly.some(row => row.count)" class="month-chart" role="img" aria-label="Gratitude entries over the last six months">
            <div v-for="row in dashboard.monthly" :key="row.month" class="month-col">
              <span class="month-count">{{ row.count }}</span>
              <span class="month-bar-track">
                <span class="month-bar" :style="{ height: `${barHeight(row.count)}px` }"></span>
              </span>
              <span class="month-label">{{ row.label }}</span>
            </div>
          </div>
          <p v-else class="tiny">No gratitude saved in the last six months yet. Your first entry starts the chart.</p>

          <div class="divider" style="margin: 12px 0"></div>

          <div class="row-between" style="margin-bottom: 7px">
            <h2 class="section-title" style="font-size: 0.87rem">Most-used categories</h2>
            <button type="button" class="text-link" @click="openCategorySheet"><Plus :size="13" /> Categories</button>
          </div>
          <div v-if="topCategories.length" class="category-usage">
            <div v-for="row in topCategories" :key="row.id" class="usage-row">
              <span class="usage-dot" :style="{ background: row.color || 'var(--lavender)' }"></span>
              <span class="usage-name">{{ row.name }}</span>
              <span class="usage-track"><span class="usage-fill" :style="{ width: `${usageWidth(row.total)}%`, background: row.color || 'var(--lavender)' }"></span></span>
              <span class="usage-count">{{ row.total }}</span>
            </div>
          </div>
          <p v-else class="tiny">Assign a category when you add an entry to see your most-used ones here.</p>
        </ClayCard>

        <!-- Reminder -->
        <ClayCard padding="md">
          <div class="row-between">
            <div class="row-start" style="gap: 9px">
              <span class="icon-bubble icon-bubble--sm" style="background: var(--rose); color: var(--tone-ink)"><BellRing :size="17" /></span>
              <div>
                <h2 class="section-title" style="font-size: 0.87rem">Daily gratitude reminder</h2>
                <p class="tiny">{{ reminderStatusLabel }}</p>
              </div>
            </div>
            <button
              type="button"
              class="switch"
              role="switch"
              :aria-checked="reminder.enabled"
              aria-label="Enable gratitude reminder"
              :disabled="reminderLoading"
              @click="reminder.enabled = !reminder.enabled"
            ></button>
          </div>

          <div v-if="reminder.enabled" class="reminder-options">
            <div class="chip-row" role="group" aria-label="Reminder time preset">
              <button
                v-for="preset in GRATITUDE_REMINDER_PRESETS"
                :key="preset.value"
                type="button"
                class="chip"
                :class="{ 'chip--active': reminder.preset === preset.value }"
                :aria-pressed="reminder.preset === preset.value"
                @click="choosePreset(preset)"
              >
                {{ preset.label }}<template v-if="preset.time"> · {{ formatTime(preset.time, settings.timeFormat) }}</template>
              </button>
            </div>
            <label v-if="reminder.preset === 'custom'" class="field" style="margin-top: 9px">
              <span class="field-label">Custom time</span>
              <input v-model="reminder.time" class="field-input" type="time" />
            </label>
            <div class="field" style="margin: 10px 0 0">
              <span class="field-label">Days</span>
              <div class="weekday-row" role="group" aria-label="Reminder weekdays">
                <button
                  v-for="day in weekdayOptions"
                  :key="day.value"
                  type="button"
                  class="weekday-btn"
                  :class="{ active: reminder.weekdays.includes(day.value) }"
                  :aria-pressed="reminder.weekdays.includes(day.value)"
                  :aria-label="day.label"
                  @click="toggleWeekday(day.value)"
                >{{ day.short }}</button>
              </div>
              <div class="chip-row" style="margin-top: 7px">
                <button type="button" class="chip chip--plain" @click="reminder.weekdays = [0, 1, 2, 3, 4, 5, 6]">Every day</button>
                <button type="button" class="chip chip--plain" @click="reminder.weekdays = [1, 2, 3, 4, 5]">Weekdays</button>
                <button type="button" class="chip chip--plain" @click="reminder.weekdays = [0, 6]">Weekends</button>
              </div>
            </div>
          </div>

          <p v-if="reminderError" class="form-error" role="alert" style="margin-top: 9px">{{ reminderError }}</p>
          <p class="tiny" style="margin-top: 9px">
            Reminders use Dawn Planner's notification system on this device. You can also adjust them on the Reminders page.
          </p>
          <button type="button" class="btn btn-soft btn-sm btn-block" style="margin-top: 9px" :disabled="savingReminder || reminderLoading" @click="saveReminder">
            <LoaderCircle v-if="savingReminder" :size="15" class="spin" />
            <BellRing v-else :size="15" />
            {{ reminder.enabled ? 'Save reminder' : 'Turn off gratitude reminder' }}
          </button>
        </ClayCard>

        <!-- History -->
        <div class="section-head">
          <h2 class="section-title">Gratitude history</h2>
          <div class="view-toggle" role="group" aria-label="History view">
            <button type="button" class="view-btn" :class="{ active: historyView === 'calendar' }" :aria-pressed="historyView === 'calendar'" @click="historyView = 'calendar'">
              <CalendarDays :size="14" /> Calendar
            </button>
            <button type="button" class="view-btn" :class="{ active: historyView === 'timeline' }" :aria-pressed="historyView === 'timeline'" @click="historyView = 'timeline'">
              <List :size="14" /> Timeline
            </button>
          </div>
        </div>

        <ClayCard padding="md">
          <label class="search-box">
            <Search :size="17" class="search-icon" />
            <input v-model="historyFilters.search" type="search" placeholder="Search gratitude, categories, tags…" aria-label="Search gratitude history" autocomplete="off" />
            <button v-if="historyFilters.search" type="button" class="icon-btn icon-btn--sm" aria-label="Clear search" @click="historyFilters.search = ''">
              <X :size="15" />
            </button>
          </label>
          <div class="filter-grid" style="margin-top: 9px">
            <label class="field" style="margin: 0">
              <span class="field-label">From</span>
              <input v-model="historyFilters.startDate" class="field-input" type="date" />
            </label>
            <label class="field" style="margin: 0">
              <span class="field-label">To</span>
              <input v-model="historyFilters.endDate" class="field-input" type="date" />
            </label>
            <label class="field" style="margin: 0">
              <span class="field-label">Category</span>
              <select v-model="historyFilters.categoryId" class="field-select">
                <option value="">All categories</option>
                <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
              </select>
            </label>
            <div class="field filter-favorites">
              <span class="field-label">Favorites</span>
              <button
                type="button"
                class="chip"
                :class="{ 'chip--active': historyFilters.favoritesOnly }"
                :aria-pressed="historyFilters.favoritesOnly"
                @click="historyFilters.favoritesOnly = !historyFilters.favoritesOnly"
              >
                <Star :size="13" :fill="historyFilters.favoritesOnly ? 'currentColor' : 'none'" /> Favorites only
              </button>
            </div>
          </div>
          <button v-if="hasHistoryFilters" type="button" class="chip chip--plain" style="margin-top: 9px" @click="clearHistoryFilters">
            <X :size="13" /> Clear history filters
          </button>

          <div v-if="historyError" class="form-error" role="alert" style="margin-top: 9px">{{ historyError }}</div>
          <div v-else-if="historyLoading" class="mini-loading">
            <LoaderCircle :size="17" class="spin" /> <span class="tiny">Updating history…</span>
          </div>

          <!-- Calendar view -->
          <template v-if="historyView === 'calendar' && !historyError">
            <div class="calendar-head">
              <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous month" @click="shiftCalendarMonth(-1)">
                <ChevronLeft :size="18" />
              </button>
              <button type="button" class="calendar-title" @click="goToCurrentMonth">{{ calendarTitle }}</button>
              <button type="button" class="icon-btn icon-btn--sm" aria-label="Next month" @click="shiftCalendarMonth(1)">
                <ChevronRight :size="18" />
              </button>
            </div>
            <div class="calendar-weekdays" aria-hidden="true">
              <span v-for="(label, index) in calendarWeekLabels" :key="index">{{ label }}</span>
            </div>
            <div class="calendar-grid" role="grid" aria-label="Gratitude calendar">
              <button
                v-for="day in calendarDays"
                :key="day.iso"
                type="button"
                role="gridcell"
                class="calendar-day"
                :class="{
                  'is-outside': !day.inMonth,
                  'is-today': day.isToday,
                  'is-selected': selectedDate === day.iso
                }"
                :aria-label="`${formatLongDate(day.iso)}${dayCounts[day.iso] ? `, ${dayCounts[day.iso]} gratitude entries` : ''}`"
                :aria-selected="selectedDate === day.iso"
                @click="selectDay(day)"
              >
                <span class="calendar-day-num">{{ day.day }}</span>
                <span v-if="dayCounts[day.iso]" class="calendar-dot" :title="`${dayCounts[day.iso]} entries`">
                  {{ dayCounts[day.iso] > 9 ? '9+' : dayCounts[day.iso] }}
                </span>
              </button>
            </div>

            <div class="selected-day">
              <div class="row-between" style="margin-bottom: 7px">
                <p class="selected-day-title">{{ selectedDate ? formatLongDate(selectedDate) : 'Choose a day' }}</p>
                <button type="button" class="text-link" @click="openNewEntry(selectedDate || today)">
                  <Plus :size="14" /> Add
                </button>
              </div>
              <div v-if="selectedEntries.length" class="stack-sm">
                <GratitudeEntryCard
                  v-for="item in selectedEntries"
                  :key="item.id"
                  :item="item"
                  :thumb="thumbFor(item)"
                  @favorite="toggleFavorite(item)"
                  @edit="openEdit(item)"
                  @delete="askDelete(item)"
                  @open="openJournal(item)"
                />
              </div>
              <p v-else class="tiny">
                {{ selectedDate ? 'No gratitude recorded on this day.' : 'Pick a date to see its gratitude.' }}
              </p>
            </div>
          </template>

          <!-- Timeline view -->
          <template v-else-if="historyView === 'timeline' && !historyError">
            <div v-if="historyGroups.length" class="timeline">
              <div v-for="group in historyGroups" :key="group.date" class="timeline-group">
                <div class="timeline-date">
                  <span class="timeline-dot"></span>
                  <span>{{ formatLongDate(group.date) }}</span>
                  <span class="tiny" style="margin-left: auto">{{ group.items.length }} {{ group.items.length === 1 ? 'entry' : 'entries' }}</span>
                </div>
                <div class="stack-sm">
                  <GratitudeEntryCard
                    v-for="item in group.items"
                    :key="item.id"
                    :item="item"
                    :thumb="thumbFor(item)"
                    @favorite="toggleFavorite(item)"
                    @edit="openEdit(item)"
                    @delete="askDelete(item)"
                    @open="openJournal(item)"
                  />
                </div>
              </div>
            </div>
            <p v-else class="tiny" style="margin-top: 12px">
              {{ hasHistoryFilters ? 'No gratitude entries match these filters.' : 'No gratitude entries yet. Add your first one above.' }}
            </p>
          </template>
        </ClayCard>

        <p class="tiny" style="text-align: center; padding: 0 12px">
          Each gratitude item is saved as a journal entry too, so it appears in your journal history and stays private on this device.
        </p>
      </template>
    </div>

    <!-- Entry sheet -->
    <ClaySheet v-model="entryOpen" :title="editingId ? 'Edit gratitude' : 'Add gratitude'" :subtitle="editingId ? 'Update this small good thing.' : 'What would you like to hold onto today?'">
      <form id="gratitude-entry-form" novalidate @submit.prevent="saveEntry">
        <p v-if="entryError" class="form-error" role="alert">
          <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>{{ entryError }}</span>
        </p>
        <label class="field">
          <span class="field-label">Today I am grateful for…</span>
          <textarea v-model="entryForm.gratitude_text" class="field-textarea" style="min-height: 92px" maxlength="1000" placeholder="Write one thing you appreciate…"></textarea>
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="entryForm.entry_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Category (optional)</span>
            <select v-model="entryForm.category_id" class="field-select">
              <option value="">No category</option>
              <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
            </select>
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Mood (optional)</span>
            <select v-model="entryForm.mood" class="field-select">
              <option value="">No mood</option>
              <option v-for="mood in moodStore.moodOptions" :key="mood.value" :value="mood.value">{{ mood.emoji }} {{ mood.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Tags</span>
            <input v-model.trim="entryForm.tags" class="field-input" type="text" maxlength="120" placeholder="family, quiet (comma separated)" autocomplete="off" />
          </label>
        </div>

        <div class="field">
          <div class="row-between" style="margin-bottom: 7px">
            <span class="field-label" style="margin: 0">Photo (optional)</span>
            <div class="photo-actions">
              <button type="button" class="btn btn-soft btn-sm" :disabled="photoBusy" @click="pickPhoto(false)">
                <ImagePlus :size="15" /> Gallery
              </button>
              <button type="button" class="btn btn-soft btn-sm" :disabled="photoBusy" @click="pickPhoto(true)">
                <Camera :size="15" /> Camera
              </button>
            </div>
          </div>
          <p v-if="photoBusy" class="tiny">Preparing photo…</p>
          <div v-if="newPhoto || keptExisting" class="grat-photo-preview">
            <img :src="newPhoto ? newPhoto.previewUrl : existingPreview" :alt="newPhoto ? 'New gratitude photo' : 'Current gratitude photo'" />
            <button type="button" class="grat-photo-remove" aria-label="Remove photo" @click="removePhoto">
              <Trash2 :size="13" />
            </button>
          </div>
          <p v-else class="tiny">One photo can accompany this gratitude item. Photos are compressed on this device.</p>
        </div>

        <div class="switch-row" style="margin-bottom: 4px">
          <div class="switch-copy">
            <span class="switch-title">Favorite</span>
            <span class="tiny">Keep this entry close.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="entryForm.is_favorite" aria-label="Favorite gratitude entry" @click="entryForm.is_favorite = !entryForm.is_favorite"></button>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="entryOpen = false">Cancel</button>
        <button type="submit" form="gratitude-entry-form" class="btn btn-primary" :disabled="savingEntry || photoBusy">
          <LoaderCircle v-if="savingEntry" :size="16" class="spin" />
          {{ savingEntry ? 'Saving…' : editingId ? 'Save changes' : 'Save gratitude' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Categories sheet -->
    <ClaySheet v-model="categoryOpen" title="Gratitude categories" subtitle="Use the defaults or add your own.">
      <div v-if="pendingDeleteCategory" class="confirm-inline">
        <p class="tiny">Remove the custom category “{{ pendingDeleteCategory.name }}”? Existing entries stay, without a category.</p>
        <div class="row-start" style="gap: 6px; margin-top: 7px">
          <button type="button" class="btn btn-ghost btn-sm" @click="pendingDeleteCategory = null">Cancel</button>
          <button type="button" class="btn btn-danger btn-sm" :disabled="categoryBusy" @click="confirmDeleteCategory">Remove category</button>
        </div>
      </div>

      <form class="category-add" novalidate @submit.prevent="addCategory">
        <div class="field-row" style="margin-bottom: 0">
          <label class="field" style="margin: 0">
            <span class="field-label">New category</span>
            <input v-model.trim="categoryForm.name" class="field-input" type="text" maxlength="40" placeholder="e.g. Pets, Music" autocomplete="off" />
          </label>
          <label class="field" style="margin: 0; max-width: 92px">
            <span class="field-label">Color</span>
            <input v-model="categoryForm.color" class="field-input color-input" type="color" />
          </label>
        </div>
        <p v-if="categoryError" class="form-error" role="alert" style="margin-top: 8px">{{ categoryError }}</p>
        <button type="submit" class="btn btn-soft btn-sm btn-block" style="margin-top: 9px" :disabled="categoryBusy">
          <LoaderCircle v-if="categoryBusy && categoryAction === 'add'" :size="15" class="spin" />
          <Plus v-else :size="15" /> Add category
        </button>
      </form>

      <div class="category-list" style="margin-top: 11px">
        <div v-for="cat in categories" :key="cat.id" class="category-row">
          <span class="usage-dot" :style="{ background: cat.color || 'var(--lavender)' }"></span>
          <span class="grow category-row-name">{{ cat.name }}</span>
          <span class="badge badge--pastel">{{ categoryUseCount(cat.id) }}</span>
          <span v-if="Number(cat.is_default)" class="tiny">Default</span>
          <button
            v-else
            type="button"
            class="icon-btn icon-btn--sm icon-btn--danger"
            :aria-label="`Remove category ${cat.name}`"
            @click="pendingDeleteCategory = cat"
          >
            <Trash2 :size="15" />
          </button>
        </div>
      </div>
    </ClaySheet>

    <!-- Confirm delete entry -->
    <ClaySheet v-model="confirmState.open" :title="confirmState.title" :subtitle="confirmState.text">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runConfirm">
          <LoaderCircle v-if="confirmBusy" :size="16" class="spin" />
          Delete entry
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import {
  Tags, Plus, Flame, Trophy, Heart, CalendarDays, BellRing, ImagePlus, Camera, LoaderCircle, CircleAlert,
  Search, X, Star, ChevronLeft, ChevronRight, List, Trash2
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import JournalNav from 'src/components/JournalNav.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import EmptyState from 'src/components/EmptyState.vue'
import GratitudeEntryCard from 'src/components/GratitudeEntryCard.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useMoodStore } from 'src/services/MoodSettingsService'
import {
  getGratitudeDashboard, listGratitudeEntriesWithPhotos, listGratitudeCategories, saveGratitudeEntry,
  deleteGratitudeEntryById, toggleGratitudeFavorite, addGratitudeCategory, deleteGratitudeCategory,
  getReminderConfig, saveReminderConfig, GRATITUDE_REMINDER_PRESETS
} from 'src/services/GratitudeService'
import { photoDataUrl } from 'src/services/PhotoJournalService'
import { pickImageFiles } from 'src/utils/files'
import {
  buildMonthGrid, formatLongDate, formatTime, isValidISO, monthKey, shiftMonth, todayISO
} from 'src/utils/dates'

const router = useRouter()
const ui = useUiStore()
const settings = useSettingsStore()
const moodStore = useMoodStore()

const today = todayISO()

const loading = ref(true)
const loaded = ref(false)
const loadError = ref('')
const dashboard = reactive({
  todayEntries: [],
  total: 0,
  streak: { current: 0, longest: 0, totalDays: 0 },
  categoryUsage: [],
  categories: [],
  recent: [],
  monthly: [],
  currentMonthCount: 0
})
const categories = ref([])
const entries = ref([])
const thumbs = reactive({})

const quickText = ref('')
const quickBusy = ref(false)
const quickError = ref('')

// Entry sheet
const entryOpen = ref(false)
const editingId = ref(null)
const editingItem = ref(null)
const entryForm = reactive(blankEntryForm())
const newPhoto = ref(null)
const removedPhotoIds = ref([])
const existingPreview = ref('')
const entryError = ref('')
const photoBusy = ref(false)
const savingEntry = ref(false)
const keptExisting = computed(() => Boolean(editingItem.value?.photos?.length && !removedPhotoIds.value.includes(editingItem.value.photos[0].id)))

// Reminder
const reminder = reactive({ enabled: false, preset: 'evening', time: '20:00', weekdays: [0, 1, 2, 3, 4, 5, 6] })
const reminderLoading = ref(true)
const savingReminder = ref(false)
const reminderError = ref('')
const weekdayOptions = [
  { value: 1, short: 'M', label: 'Monday' },
  { value: 2, short: 'T', label: 'Tuesday' },
  { value: 3, short: 'W', label: 'Wednesday' },
  { value: 4, short: 'T', label: 'Thursday' },
  { value: 5, short: 'F', label: 'Friday' },
  { value: 6, short: 'S', label: 'Saturday' },
  { value: 0, short: 'S', label: 'Sunday' }
]

// History
const historyView = ref('calendar')
const historyFilters = reactive({ search: '', startDate: '', endDate: '', categoryId: '', favoritesOnly: false })
const historyLoading = ref(false)
const historyError = ref('')
let historyLoaded = false
let historySeq = 0
let historyTimer = null
const calendarCursor = ref(monthKey(todayISO()))
const selectedDate = ref(todayISO())
const calendarWeekLabels = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

// Categories sheet
const categoryOpen = ref(false)
const categoryForm = reactive({ name: '', color: '#FFE8A8' })
const categoryError = ref('')
const categoryBusy = ref(false)
const categoryAction = ref('')
const pendingDeleteCategory = ref(null)

// Confirm delete
const confirmState = reactive({ open: false, title: '', text: '', item: null })
const confirmBusy = ref(false)

const todayEntries = computed(() => dashboard.todayEntries || [])
const topCategories = computed(() => (dashboard.categoryUsage || []).filter(row => Number(row.total) > 0).slice(0, 5))
const maxCategoryCount = computed(() => Math.max(1, ...topCategories.value.map(row => Number(row.total) || 0)))
const maxMonthlyCount = computed(() => Math.max(1, ...(dashboard.monthly || []).map(row => Number(row.count) || 0)))

const reminderStatusLabel = computed(() => {
  if (!reminder.enabled) return 'Off · no nudge scheduled'
  const preset = GRATITUDE_REMINDER_PRESETS.find(item => item.value === reminder.preset)
  const timeText = formatTime(reminder.time, settings.timeFormat)
  const days = reminder.weekdays.length === 7 ? 'every day' : reminder.weekdays.length ? `${reminder.weekdays.length} ${reminder.weekdays.length === 1 ? 'day' : 'days'} a week` : 'no days chosen'
  return `On · ${preset ? preset.label : 'Custom'} at ${timeText}, ${days}`
})

const hasHistoryFilters = computed(() => Boolean(
  historyFilters.search.trim() || historyFilters.startDate || historyFilters.endDate || historyFilters.categoryId !== '' || historyFilters.favoritesOnly
))

const calendarYear = computed(() => Number(calendarCursor.value.slice(0, 4)))
const calendarMonthIndex = computed(() => Number(calendarCursor.value.slice(5, 7)) - 1)
const calendarTitle = computed(() => new Date(calendarYear.value, calendarMonthIndex.value, 1, 12).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }))
const calendarDays = computed(() => buildMonthGrid(calendarYear.value, calendarMonthIndex.value, 1))

const dayCounts = computed(() => {
  const map = {}
  for (const item of entries.value) map[item.entry_date] = (map[item.entry_date] || 0) + 1
  return map
})

const selectedEntries = computed(() => selectedDate.value ? entries.value.filter(item => item.entry_date === selectedDate.value) : [])

const historyGroups = computed(() => {
  const groups = []
  for (const item of entries.value) {
    const last = groups[groups.length - 1]
    if (last && last.date === item.entry_date) last.items.push(item)
    else groups.push({ date: item.entry_date, items: [item] })
  }
  return groups
})

function blankEntryForm() {
  return { gratitude_text: '', entry_date: todayISO(), category_id: '', mood: '', tags: '', is_favorite: false }
}

function thumbFor(item) {
  const photo = item?.photos?.[0]
  return photo ? (thumbs[photo.id] || '') : ''
}

function barHeight(count) {
  if (!count) return 4
  return 8 + Math.round((Number(count) / maxMonthlyCount.value) * 62)
}

function usageWidth(total) {
  return Math.max(6, Math.round((Number(total) / maxCategoryCount.value) * 100))
}

function categoryUseCount(id) {
  const row = (dashboard.categoryUsage || []).find(item => Number(item.id) === Number(id))
  return Number(row?.total) || 0
}

async function loadThumbs(rows) {
  const seen = new Set()
  for (const row of rows) {
    for (const photo of row.photos || []) {
      if (seen.has(photo.id)) continue
      seen.add(photo.id)
      if (thumbs[photo.id]) continue
      try {
        const url = await photoDataUrl(photo, { thumb: true })
        if (url) thumbs[photo.id] = url
      } catch {
        // The card shows a missing-photo marker.
      }
    }
  }
}

async function loadDashboard() {
  try {
    const [data, cats] = await Promise.all([getGratitudeDashboard(), listGratitudeCategories()])
    Object.assign(dashboard, {
      todayEntries: data.todayEntries || [],
      total: data.total || 0,
      streak: data.streak || { current: 0, longest: 0, totalDays: 0 },
      categoryUsage: data.categoryUsage || [],
      categories: data.categories || [],
      recent: data.recent || [],
      monthly: data.monthly || [],
      currentMonthCount: data.currentMonthCount || 0
    })
    categories.value = cats
    loadThumbs([...dashboard.todayEntries, ...dashboard.recent, ...entries.value])
  } catch (err) {
    loadError.value = err?.message || 'Your gratitude journal could not be loaded.'
  }
}

async function loadHistory() {
  const seq = ++historySeq
  historyError.value = ''
  if (historyFilters.startDate && historyFilters.endDate && historyFilters.startDate > historyFilters.endDate) {
    historyError.value = 'The “From” date must be on or before the “To” date.'
    entries.value = []
    historyLoading.value = false
    return
  }
  if (historyFilters.startDate && !isValidISO(historyFilters.startDate)) return
  if (historyFilters.endDate && !isValidISO(historyFilters.endDate)) return
  historyLoading.value = true
  try {
    const rows = await listGratitudeEntriesWithPhotos({
      search: historyFilters.search.trim(),
      startDate: historyFilters.startDate,
      endDate: historyFilters.endDate,
      categoryId: historyFilters.categoryId || null,
      favoritesOnly: historyFilters.favoritesOnly,
      limit: 500
    })
    if (seq !== historySeq) return
    entries.value = rows
    historyLoaded = true
    loadThumbs(rows)
  } catch (err) {
    if (seq === historySeq) historyError.value = err?.message || 'Gratitude history could not be loaded.'
  } finally {
    if (seq === historySeq) historyLoading.value = false
  }
}

async function refreshAll() {
  loading.value = true
  loadError.value = ''
  try {
    await Promise.all([loadDashboard(), loadHistory()])
    loaded.value = true
  } finally {
    loading.value = false
  }
}

async function loadReminder() {
  reminderLoading.value = true
  try {
    const config = await getReminderConfig()
    Object.assign(reminder, config)
  } catch (err) {
    reminderError.value = err?.message || 'Reminder settings could not be loaded.'
  } finally {
    reminderLoading.value = false
  }
}

// ---------- Quick add ----------

async function quickAdd() {
  if (quickBusy.value) return
  quickError.value = ''
  const text = quickText.value.trim()
  if (!text) {
    quickError.value = 'Write one thing you are grateful for first.'
    return
  }
  quickBusy.value = true
  try {
    await saveGratitudeEntry({ gratitude_text: text, entry_date: todayISO() })
    quickText.value = ''
    await Promise.all([loadDashboard(), loadHistory()])
  } catch (err) {
    quickError.value = err?.message || 'That gratitude could not be saved.'
  } finally {
    quickBusy.value = false
  }
}

// ---------- Entry sheet ----------

function openNewEntry(date = todayISO()) {
  editingId.value = null
  editingItem.value = null
  Object.assign(entryForm, blankEntryForm(), { entry_date: date || todayISO() })
  newPhoto.value = null
  removedPhotoIds.value = []
  existingPreview.value = ''
  entryError.value = ''
  photoBusy.value = false
  savingEntry.value = false
  entryOpen.value = true
}

async function openEdit(item) {
  editingId.value = item.id
  editingItem.value = item
  Object.assign(entryForm, {
    gratitude_text: item.gratitude_text || '',
    entry_date: item.entry_date || todayISO(),
    category_id: item.category_id ?? '',
    mood: item.entry_mood || '',
    tags: item.entry_tags || '',
    is_favorite: Boolean(Number(item.entry_is_favorite))
  })
  newPhoto.value = null
  removedPhotoIds.value = []
  existingPreview.value = ''
  entryError.value = ''
  photoBusy.value = false
  savingEntry.value = false
  entryOpen.value = true
  const photo = item.photos?.[0]
  if (photo) {
    try {
      existingPreview.value = await photoDataUrl(photo, { thumb: false })
    } catch {
      existingPreview.value = ''
    }
  }
  await moodStore.load()
}

async function pickPhoto(camera = false) {
  if (photoBusy.value) return
  entryError.value = ''
  photoBusy.value = true
  try {
    const photos = await pickImageFiles({ multiple: false, camera, limit: 1 })
    if (photos[0]) newPhoto.value = { ...photos[0], previewUrl: photos[0].dataUrl }
  } catch (err) {
    entryError.value = err?.message || 'That photo could not be added.'
  } finally {
    photoBusy.value = false
  }
}

function removePhoto() {
  if (newPhoto.value) {
    newPhoto.value = null
    return
  }
  if (keptExisting.value) {
    removedPhotoIds.value.push(editingItem.value.photos[0].id)
  }
}

async function saveEntry() {
  if (savingEntry.value) return
  entryError.value = ''
  if (!entryForm.gratitude_text.trim()) {
    entryError.value = 'Write one thing you are grateful for first.'
    return
  }
  if (!isValidISO(entryForm.entry_date)) {
    entryError.value = 'Choose a valid gratitude date.'
    return
  }
  savingEntry.value = true
  try {
    const editing = Boolean(editingId.value)
    await saveGratitudeEntry({
      gratitude_text: entryForm.gratitude_text,
      entry_date: entryForm.entry_date,
      category_id: entryForm.category_id || null,
      mood: entryForm.mood,
      tags: entryForm.tags,
      is_favorite: entryForm.is_favorite,
      photo: newPhoto.value,
      removePhotoAttachmentIds: [...removedPhotoIds.value],
      replacePhoto: editing && Boolean(keptExisting.value || removedPhotoIds.value.length)
    }, { id: editingId.value })
    entryOpen.value = false
    entryForm.gratitude_text = ''
    newPhoto.value = null
    removedPhotoIds.value = []
    await Promise.all([loadDashboard(), loadHistory()])
  } catch (err) {
    entryError.value = err?.message || 'This gratitude could not be saved.'
  } finally {
    savingEntry.value = false
  }
}

async function toggleFavorite(item) {
  try {
    await toggleGratitudeFavorite(item.id, !Number(item.entry_is_favorite))
    await loadDashboard()
    await loadHistory()
  } catch (err) {
    ui.notify(err?.message || 'The favorite could not be updated.', 'error')
  }
}

function askDelete(item) {
  Object.assign(confirmState, {
    open: true,
    item,
    title: 'Delete this gratitude entry?',
    text: 'It will be removed from your gratitude journal and from journal history, along with its photo if it has one.'
  })
}

async function runConfirm() {
  if (confirmBusy.value || !confirmState.item) return
  confirmBusy.value = true
  try {
    await deleteGratitudeEntryById(confirmState.item.id)
    confirmState.open = false
    confirmState.item = null
    await Promise.all([loadDashboard(), loadHistory()])
  } catch (err) {
    ui.notify(err?.message || 'The gratitude entry could not be deleted.', 'error')
  } finally {
    confirmBusy.value = false
  }
}

function openJournal(item) {
  if (!item?.journal_entry_id) return
  router.push({ path: '/journal/entries', query: { entry: item.journal_entry_id, date: item.entry_date } })
}

// ---------- Reminder ----------

function choosePreset(preset) {
  reminder.preset = preset.value
  if (preset.time) {
    reminder.time = preset.time
  } else if (!reminder.time) {
    reminder.time = '20:00'
  }
  reminderError.value = ''
}

function toggleWeekday(value) {
  reminder.weekdays = reminder.weekdays.includes(value)
    ? reminder.weekdays.filter(day => day !== value)
    : [...reminder.weekdays, value].sort((a, b) => a - b)
  reminderError.value = ''
}

async function saveReminder() {
  if (savingReminder.value) return
  reminderError.value = ''
  if (reminder.enabled) {
    if (!reminder.weekdays.length) {
      reminderError.value = 'Choose at least one weekday for gratitude reminders.'
      return
    }
    if (!/^\d{2}:\d{2}$/.test(String(reminder.time || ''))) {
      reminderError.value = 'Choose a valid reminder time.'
      return
    }
  }
  savingReminder.value = true
  try {
    const result = await saveReminderConfig({
      enabled: reminder.enabled,
      preset: reminder.preset,
      time: reminder.enabled ? reminder.time : (reminder.time || '20:00'),
      weekdays: reminder.weekdays
    })
    Object.assign(reminder, result.config)
    await settings.update({ notifications: { gratitude: result.config.enabled } })
  } catch (err) {
    reminderError.value = err?.message || 'The reminder could not be saved.'
    ui.notify(reminderError.value, 'error')
  } finally {
    savingReminder.value = false
  }
}

// ---------- Categories ----------

function openCategorySheet() {
  categoryForm.name = ''
  categoryForm.color = '#FFE8A8'
  categoryError.value = ''
  categoryBusy.value = false
  pendingDeleteCategory.value = null
  categoryOpen.value = true
}

async function addCategory() {
  if (categoryBusy.value) return
  categoryError.value = ''
  if (!categoryForm.name.trim()) {
    categoryError.value = 'Give the category a short name.'
    return
  }
  categoryBusy.value = true
  categoryAction.value = 'add'
  try {
    await addGratitudeCategory({ name: categoryForm.name, color: categoryForm.color })
    categoryForm.name = ''
    await loadDashboard()
  } catch (err) {
    categoryError.value = err?.message || 'The category could not be added.'
  } finally {
    categoryBusy.value = false
    categoryAction.value = ''
  }
}

async function confirmDeleteCategory() {
  if (categoryBusy.value || !pendingDeleteCategory.value) return
  categoryBusy.value = true
  categoryAction.value = 'delete'
  try {
    await deleteGratitudeCategory(pendingDeleteCategory.value.id)
    pendingDeleteCategory.value = null
    await Promise.all([loadDashboard(), loadHistory()])
  } catch (err) {
    categoryError.value = err?.message || 'The category could not be removed.'
    pendingDeleteCategory.value = null
  } finally {
    categoryBusy.value = false
    categoryAction.value = ''
  }
}

// ---------- Calendar ----------

function shiftCalendarMonth(amount) {
  calendarCursor.value = shiftMonth(calendarCursor.value, amount)
  selectedDate.value = ''
}

function goToCurrentMonth() {
  calendarCursor.value = monthKey(todayISO())
  selectedDate.value = todayISO()
}

function selectDay(day) {
  selectedDate.value = day.iso
  if (!day.inMonth) calendarCursor.value = monthKey(day.iso)
}

function clearHistoryFilters() {
  Object.assign(historyFilters, { search: '', startDate: '', endDate: '', categoryId: '', favoritesOnly: false })
}

watch(
  () => [historyFilters.search, historyFilters.startDate, historyFilters.endDate, historyFilters.categoryId, historyFilters.favoritesOnly],
  () => {
    clearTimeout(historyTimer)
    historyTimer = setTimeout(loadHistory, 220)
  }
)

onMounted(async () => {
  await moodStore.load()
  await Promise.all([refreshAll(), loadReminder()])
})

onBeforeUnmount(() => {
  clearTimeout(historyTimer)
  historySeq += 1
})
</script>

<style scoped>
.today-card {
  position: relative;
  overflow: hidden;
}

.today-title {
  font-size: 1.08rem;
  font-weight: 800;
  line-height: 1.25;
  color: var(--tone-ink);
  margin-top: 2px;
}

.quick-add {
  display: flex;
  gap: 8px;
  align-items: stretch;
}

.quick-input {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 50px;
  background: rgba(255, 248, 239, 0.78);
  color: var(--tone-ink);
  caret-color: var(--tone-ink);
  -webkit-text-fill-color: var(--tone-ink);
}

.quick-input::placeholder {
  color: rgba(68, 59, 64, 0.52);
  -webkit-text-fill-color: rgba(68, 59, 64, 0.52);
  opacity: 1;
}

.quick-add .btn {
  flex-shrink: 0;
  min-height: 50px;
  min-width: 78px;
}

.grat-stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
}

.stat-mini {
  border-radius: 19px;
}

.stat-mini-icon {
  width: 32px;
  height: 32px;
  border-radius: 11px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.stat-mini-value {
  font-size: 1.35rem;
  font-weight: 800;
  line-height: 1.1;
  color: var(--text);
  margin-top: 7px;
}

.stat-mini-label {
  font-size: 0.7rem;
  font-weight: 700;
  color: var(--text-soft);
  margin-top: 2px;
}

.month-chart {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 6px;
  align-items: end;
  padding-top: 4px;
}

.month-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.month-count {
  font-size: 0.67rem;
  font-weight: 800;
  color: var(--text-soft);
}

.month-bar-track {
  width: 100%;
  max-width: 34px;
  height: 72px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.month-bar {
  width: 100%;
  border-radius: 9px 9px 5px 5px;
  background: linear-gradient(180deg, #F7D98A, #F3C46B);
  box-shadow: 0 2px 4px rgba(169, 120, 98, 0.14);
  transition: height 0.25s ease;
}

.month-label {
  font-size: 0.68rem;
  font-weight: 800;
  color: var(--text-soft);
}

.category-usage {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.usage-row {
  display: flex;
  align-items: center;
  gap: 7px;
}

.usage-dot {
  width: 12px;
  height: 12px;
  border-radius: 5px;
  flex-shrink: 0;
  box-shadow: inset 0 0 0 1px rgba(70, 50, 40, 0.08);
}

.usage-name {
  font-size: 0.76rem;
  font-weight: 800;
  color: var(--text);
  width: 94px;
  flex-shrink: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usage-track {
  flex: 1;
  height: 9px;
  border-radius: 7px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  overflow: hidden;
}

.usage-fill {
  display: block;
  height: 100%;
  border-radius: 7px;
  transition: width 0.25s ease;
}

.usage-count {
  font-size: 0.7rem;
  font-weight: 800;
  color: var(--text-soft);
  width: 20px;
  text-align: right;
}

.reminder-options {
  margin-top: 11px;
  padding-top: 10px;
  border-top: 1px solid var(--border-soft);
}

.weekday-row {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 5px;
}

.weekday-btn {
  min-height: 38px;
  border: 0;
  border-radius: 12px;
  background: var(--input-bg);
  box-shadow: var(--clay-inset);
  color: var(--text-soft);
  font: inherit;
  font-size: 0.76rem;
  font-weight: 800;
  cursor: pointer;
}

.weekday-btn.active {
  background: var(--lavender);
  color: var(--tone-ink);
  box-shadow: 0 0 0 2px var(--clay);
}

.view-toggle {
  display: inline-flex;
  padding: 3px;
  gap: 3px;
  border-radius: 14px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.view-btn {
  border: 0;
  background: transparent;
  border-radius: 11px;
  padding: 5px 9px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font: inherit;
  font-size: 0.7rem;
  font-weight: 800;
  color: var(--text-soft);
  cursor: pointer;
}

.view-btn.active {
  background: var(--surface-strong);
  color: var(--text);
  box-shadow: 0 2px 5px rgba(169, 120, 98, 0.16);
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

.filter-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.filter-grid > .field {
  min-width: 0;
}

.filter-grid .field-input,
.filter-grid .field-select {
  width: 100%;
  max-width: 100%;
  min-width: 0;
}

.filter-grid .field-input[type="date"] {
  padding-left: 10px;
  padding-right: 8px;
  font-size: 0.86rem;
}

.filter-grid .field-select {
  padding-left: 10px;
  padding-right: 26px;
  font-size: 0.86rem;
  background-position: right 9px center;
}

.filter-favorites {
  margin: 0;
  justify-content: flex-start;
}

.filter-favorites .chip {
  width: 100%;
  max-width: 100%;
  min-height: 48px;
  padding: 0 10px;
  box-sizing: border-box;
}

@media (max-width: 340px) {
  .filter-grid {
    grid-template-columns: 1fr;
  }
}

.mini-loading {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 9px;
  color: var(--text-soft);
}

.calendar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 11px;
}

.calendar-title {
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 0.88rem;
  font-weight: 800;
  color: var(--text);
  padding: 5px 10px;
  border-radius: 11px;
  cursor: pointer;
}

.calendar-weekdays,
.calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
}

.calendar-weekdays {
  margin-top: 8px;
  margin-bottom: 5px;
  padding: 0 1px;
  text-align: center;
  font-size: 0.62rem;
  font-weight: 800;
  color: var(--text-faint);
}

.calendar-day {
  position: relative;
  aspect-ratio: 1;
  min-width: 0;
  min-height: 0;
  border: 0;
  border-radius: 12px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  color: var(--text);
  font: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 2px;
}

.calendar-day.is-outside {
  opacity: 0.38;
}

.calendar-day.is-today {
  box-shadow: inset 0 0 0 2px var(--clay);
}

.calendar-day.is-selected {
  background: var(--lavender);
  color: var(--tone-ink);
  opacity: 1;
}

.calendar-day-num {
  font-size: 0.72rem;
  font-weight: 800;
  line-height: 1.1;
}

.calendar-dot {
  min-width: 16px;
  height: 15px;
  padding: 0 3px;
  border-radius: 6px;
  background: #F3C46B;
  color: #5C3D12;
  font-size: 0.56rem;
  font-weight: 800;
  line-height: 15px;
}

.selected-day {
  margin-top: 11px;
  padding-top: 10px;
  border-top: 1px solid var(--border-soft);
}

.selected-day-title {
  font-size: 0.8rem;
  font-weight: 800;
  color: var(--text);
}

.timeline {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 11px;
}

.timeline-group {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.timeline-date {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.76rem;
  font-weight: 800;
  color: var(--text);
}

.timeline-dot {
  width: 9px;
  height: 9px;
  border-radius: 4px;
  background: var(--clay);
  flex-shrink: 0;
}

.photo-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.grat-photo-preview {
  position: relative;
  width: 96px;
  height: 96px;
  border-radius: 16px;
  overflow: hidden;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.grat-photo-preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.grat-photo-remove {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 10px;
  background: rgba(255, 248, 239, 0.92);
  color: var(--danger);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.confirm-inline {
  padding: 10px;
  border-radius: 15px;
  background: #FFF0EE;
  margin-bottom: 10px;
}

.category-add {
  padding: 10px;
  border-radius: 16px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.color-input {
  padding: 4px !important;
  min-height: 44px;
  cursor: pointer;
}

.category-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.category-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 9px;
  border-radius: 14px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.category-row-name {
  font-size: 0.8rem;
  font-weight: 800;
  color: var(--text);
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
