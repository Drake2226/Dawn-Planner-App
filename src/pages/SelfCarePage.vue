<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Self-Care Routines" subtitle="Small moments that refill you.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add self-care routine" @click="openRoutineForm()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div v-if="loading" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Loading your self-care space…</p>
    </div>

    <div v-else class="stack">
      <SegmentedControl v-model="tab" :options="tabOptions" aria-label="Self-care view" />

      <!-- TODAY -->
      <template v-if="tab === 'today'">
        <div class="row-between">
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous day" @click="shiftDay(-1)"><ChevronLeft :size="18" /></button>
          <div class="center-copy">
            <p class="strong">{{ prettyDate }}</p>
            <button type="button" class="text-link tiny" @click="selectedDate = today">Go to today</button>
          </div>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Next day" @click="shiftDay(1)"><ChevronRight :size="18" /></button>
        </div>
        <label class="field" style="margin-bottom: 0">
          <span class="field-label">Date</span>
          <input v-model="selectedDate" class="field-input" type="date" />
        </label>

        <ClayCard padding="md">
          <div class="row-between">
            <div>
              <p class="tiny">Today's self-care progress</p>
              <p class="stat-value">{{ dayData.completedItems }}/{{ dayData.totalItems }}</p>
              <p class="tiny">{{ dayData.skippedItems }} skipped · activities count only when you confirm them</p>
            </div>
            <div class="ring" :style="{ background: `conic-gradient(var(--lavender) ${dayPercent}%, var(--surface-muted) 0)` }">
              <span>{{ dayPercent }}%</span>
            </div>
          </div>
        </ClayCard>

        <ClayCard v-for="routine in dayData.routines" :key="routine.id" padding="md">
          <div class="row-between" style="margin-bottom: 8px">
            <div class="grow">
              <p class="strong">{{ routine.name }}</p>
              <p class="tiny">{{ routine.completed }} done<template v-if="routine.preferred_time"> · {{ routine.preferred_time }}</template> · {{ routine.items.length }} activities</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" @click="startRoutine(routine)"><Play :size="14" /> Start</button>
          </div>
          <div class="meter"><span :style="{ width: `${routine.percent}%` }"></span></div>
          <div class="stack-sm">
            <div v-for="item in routine.items" :key="item.id" class="check-row" :class="{ 'check-row--done': item.completion_status === 'completed', 'check-row--skipped': item.completion_status === 'skipped' }">
              <button
                type="button"
                class="check-btn"
                :class="{ checked: item.completion_status === 'completed' }"
                :aria-label="item.completion_status === 'completed' ? `Undo ${item.name}` : `Mark ${item.name} complete`"
                :aria-pressed="item.completion_status === 'completed'"
                @click="toggleItem(routine, item)"
              >
                <Check :size="14" />
              </button>
              <div class="grow">
                <p :class="{ 'line-through': item.completion_status === 'completed' || item.completion_status === 'skipped' }">{{ item.name }}</p>
                <p class="tiny">{{ item.duration || 0 }} min<template v-if="item.notes"> · {{ item.notes }}</template><template v-if="item.completion_status === 'skipped'"> · Skipped</template></p>
              </div>
              <button v-if="item.completion_status !== 'skipped'" type="button" class="btn btn-ghost btn-sm" @click="skipItem(routine, item)">Skip</button>
            </div>
          </div>
        </ClayCard>

        <ClayCard v-if="!dayData.routines.length" padding="lg">
          <EmptyState :icon="Sparkles" title="No routines scheduled" :text="routines.length ? 'Nothing is scheduled for this day. Check your routines or change their schedule.' : 'Create a routine with a few calming activities to begin.'" action-label="New routine" @action="openRoutineForm()" />
        </ClayCard>
      </template>

      <!-- ROUTINES -->
      <template v-else-if="tab === 'routines'">
        <div class="row">
          <button type="button" class="btn btn-primary grow" @click="openRoutineForm()"><Plus :size="16" /> New routine</button>
          <button type="button" class="btn btn-soft btn-sm" @click="showArchived = !showArchived">{{ showArchived ? 'Hide archived' : 'Show archived' }}</button>
        </div>
        <ClayCard v-for="routine in visibleRoutines" :key="routine.id" padding="md">
          <div class="row-between">
            <div class="grow">
              <p class="strong">{{ routine.name }} <span v-if="Number(routine.is_archived)" class="badge">Archived</span></p>
              <p class="tiny">{{ scheduleLabel(routine) }} · {{ routine.items.length }} activities<template v-if="routine.preferred_time"> · {{ routine.preferred_time }}</template></p>
              <p v-if="routine.description" class="tiny" style="margin-top: 3px">{{ routine.description }}</p>
              <div class="chip-row" style="margin-top: 6px">
                <span v-if="routine.reminder_enabled" class="badge badge--pastel">Reminder {{ routine.reminder_time || routine.preferred_time || 'on' }}</span>
                <span v-if="routine.habit_id" class="badge badge--mint">Linked habit</span>
                <span v-if="routine.journal_entry_id" class="badge badge--mint">Linked journal</span>
                <span v-if="Number(routine.is_favorite)" class="badge badge--butter">Favorite</span>
              </div>
            </div>
            <button type="button" class="icon-btn icon-btn--sm" :aria-label="Number(routine.is_favorite) ? 'Remove favorite' : 'Mark favorite'" @click="toggleFavorite(routine)">
              <Star :size="17" :fill="Number(routine.is_favorite) ? 'currentColor' : 'none'" />
            </button>
          </div>
          <div class="row" style="margin-top: 8px; flex-wrap: wrap">
            <button v-if="!Number(routine.is_archived)" type="button" class="btn btn-primary btn-sm" @click="startRoutine(routine)"><Play :size="14" /> Start</button>
            <button type="button" class="btn btn-soft btn-sm" @click="openRoutineForm(routine)">Edit</button>
            <button type="button" class="btn btn-soft btn-sm" @click="duplicateRoutine(routine.id)">Duplicate</button>
            <button type="button" class="btn btn-soft btn-sm" @click="makeTask(routine.id)">Create task</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="archiveRoutine(routine)">{{ Number(routine.is_archived) ? 'Restore' : 'Archive' }}</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="askDeleteRoutine(routine)">Delete</button>
          </div>
        </ClayCard>
        <ClayCard v-if="!visibleRoutines.length" padding="lg">
          <EmptyState :icon="ListChecks" title="No routines yet" text="Combine activities like stretching, meditation and journaling into a reusable routine." action-label="New routine" @action="openRoutineForm()" />
        </ClayCard>
      </template>

      <!-- ACTIVITIES -->
      <template v-else-if="tab === 'activities'">
        <div class="row">
          <input v-model.trim="activityTerm" class="field-input grow" type="search" placeholder="Search activities" aria-label="Search activities" />
          <button type="button" class="btn btn-primary btn-sm" @click="openActivityForm()"><Plus :size="15" /> New</button>
        </div>
        <ClayCard v-for="activity in visibleActivities" :key="activity.id" padding="md">
          <div class="row-between">
            <div class="row grow">
              <span class="icon-dot" :style="{ background: activity.color || '#DCD2FF' }"><component :is="activityIcon(activity.icon)" :size="18" /></span>
              <div class="grow">
                <p class="strong">{{ activity.name }} <span v-if="!Number(activity.is_active)" class="badge">Inactive</span></p>
                <p class="tiny">{{ activity.category_name || 'Uncategorized' }} · {{ activity.estimated_duration }} min<template v-if="activity.preferred_time"> · {{ activity.preferred_time }}</template> · {{ activity.recurrence }}</p>
                <p v-if="activity.description" class="tiny" style="margin-top: 3px">{{ activity.description }}</p>
              </div>
            </div>
          </div>
          <div class="row" style="margin-top: 8px">
            <button type="button" class="btn btn-primary btn-sm" @click="quickAddToRoutineDraft(activity)">Add to new routine</button>
            <button type="button" class="btn btn-soft btn-sm" @click="openActivityForm(activity)">Edit</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="toggleActivityActive(activity)">{{ Number(activity.is_active) ? 'Deactivate' : 'Activate' }}</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="askDeleteActivity(activity)">Delete</button>
          </div>
        </ClayCard>
        <ClayCard v-if="!visibleActivities.length" padding="lg">
          <EmptyState :icon="Sparkles" title="No activities found" text="Create activities like stretching, reading, or drinking water." action-label="New activity" @action="openActivityForm()" />
        </ClayCard>
      </template>

      <!-- PROGRESS -->
      <template v-else>
        <div class="stat-grid">
          <ClayCard padding="md">
            <p class="tiny">Weekly consistency</p>
            <p class="stat-value">{{ dashboard.weekConsistency.percent }}%</p>
            <p class="tiny">{{ dashboard.weekConsistency.totalDone }}/{{ dashboard.weekConsistency.totalExpected }} planned activities completed</p>
          </ClayCard>
          <ClayCard padding="md">
            <p class="tiny">Monthly consistency</p>
            <p class="stat-value">{{ dashboard.monthConsistency.percent }}%</p>
            <p class="tiny">{{ dashboard.monthConsistency.totalDone }}/{{ dashboard.monthConsistency.totalExpected }} activities completed</p>
          </ClayCard>
          <ClayCard padding="md">
            <p class="tiny">Self-care time this week</p>
            <p class="stat-value">{{ formatMinutes(dashboard.totalTimeWeek) }}</p>
          </ClayCard>
          <ClayCard padding="md">
            <p class="tiny">Self-care time this month</p>
            <p class="stat-value">{{ formatMinutes(dashboard.totalTimeMonth) }}</p>
          </ClayCard>
        </div>
        <ClayCard v-if="dashboard.favorites.length" padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">Favorite routines</h2>
          <div class="chip-row wrap">
            <span v-for="routine in dashboard.favorites" :key="routine.id" class="badge badge--pastel">{{ routine.name }}</span>
          </div>
        </ClayCard>
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">Weekly completion (%)</h2>
          <ClayChart v-if="hasWeekChart" type="bar" :data="weekChart" :height="180" aria-label="Daily self-care completion for this week" />
          <p v-else class="tiny">No routines scheduled this week yet.</p>
          <p class="tiny" style="margin-top: 6px">Consistency counts completed routine activities against scheduled ones. A skipped activity counts as done for the day but adds no self-care time.</p>
        </ClayCard>
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">Routine streaks</h2>
          <div v-if="dashboard.streaks.some(item => item.streak > 0)" class="stack-sm">
            <div v-for="item in dashboard.streaks.filter(row => row.streak > 0)" :key="item.routineId" class="row-between">
              <span class="tiny">{{ item.name }}</span>
              <span class="badge badge--pastel">{{ item.streak }} day{{ item.streak === 1 ? '' : 's' }}</span>
            </div>
          </div>
          <p v-else class="tiny">No streaks yet. A day counts when every activity of a scheduled routine is completed or skipped; today is still open.</p>
        </ClayCard>
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">Most frequent activities</h2>
          <div v-if="dashboard.frequent.length" class="stack-sm">
            <div v-for="item in dashboard.frequent" :key="item.name" class="row-between">
              <span class="tiny">{{ item.name }}</span>
              <span class="tiny">{{ item.count }}×</span>
            </div>
          </div>
          <p v-else class="tiny">Complete some activities to see patterns.</p>
        </ClayCard>
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">Recent activity</h2>
          <div v-if="dashboard.recent.length" class="stack-sm">
            <div v-for="item in dashboard.recent" :key="item.id" class="row-between">
              <div>
                <p class="tiny strong">{{ item.item_name || 'Activity' }}</p>
                <p class="tiny">{{ item.routine_name }} · {{ item.log_date }}</p>
              </div>
              <span class="badge" :class="item.status === 'completed' ? 'badge--mint' : ''">{{ item.status }}</span>
            </div>
          </div>
          <p v-else class="tiny">No completed activities in the last 30 days.</p>
        </ClayCard>
      </template>
    </div>

    <!-- Routine form -->
    <ClaySheet v-model="routineFormOpen" :title="routineForm.id ? 'Edit routine' : 'New routine'" subtitle="Build a routine from your activities.">
      <form id="routine-form" novalidate class="stack-sm" @submit.prevent="saveRoutineForm">
        <p v-if="formError" class="form-error" role="alert"><CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" /><span>{{ formError }}</span></p>
        <label class="field"><span class="field-label">Routine name</span><input v-model.trim="routineForm.name" class="field-input" type="text" maxlength="120" placeholder="e.g. Morning routine" /></label>
        <label class="field"><span class="field-label">Description</span><textarea v-model.trim="routineForm.description" class="field-textarea" style="min-height: 52px" maxlength="400"></textarea></label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Schedule</span>
            <select v-model="routineForm.schedule_type" class="field-select">
              <option v-for="type in SELF_CARE_SCHEDULE_TYPES" :key="type.value" :value="type.value">{{ type.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Preferred time</span>
            <input v-model="routineForm.preferred_time" class="field-input" type="time" />
          </label>
        </div>
        <div v-if="routineForm.schedule_type === 'weekly'" class="field">
          <span class="field-label">Weekday</span>
          <select v-model="routineForm.schedule_weekday" class="field-select">
            <option v-for="day in WEEKDAY_BUTTONS" :key="day.value" :value="day.value">{{ day.label }}</option>
          </select>
        </div>
        <div v-if="['selected_weekdays', 'custom'].includes(routineForm.schedule_type)" class="field">
          <span class="field-label">Days</span>
          <div class="chip-row wrap" role="group" aria-label="Routine weekdays">
            <button v-for="day in WEEKDAY_BUTTONS" :key="day.value" type="button" class="chip" :class="{ 'chip--active': routineForm.schedule_days.includes(day.value) }" :aria-pressed="routineForm.schedule_days.includes(day.value)" @click="toggleRoutineDay(day.value)">{{ day.label }}</button>
          </div>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Reminder</span>
            <select v-model="routineForm.reminder_enabled" class="field-select">
              <option :value="false">Off</option>
              <option :value="true">On</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Reminder time</span>
            <input v-model="routineForm.reminder_time" class="field-input" type="time" :disabled="!routineForm.reminder_enabled" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Link to habit</span>
            <select v-model="routineForm.habit_id" class="field-select">
              <option value="">None</option>
              <option v-for="habit in habits" :key="habit.id" :value="habit.id">{{ habit.name }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Link to journal</span>
            <select v-model="routineForm.journal_entry_id" class="field-select">
              <option value="">None</option>
              <option v-for="entry in journals" :key="entry.id" :value="entry.id">{{ entry.entry_date }} · {{ entry.title || 'Untitled' }}</option>
            </select>
          </label>
        </div>
        <p class="tiny">When every activity is completed on a day, the linked habit is marked done once for that day.</p>

        <div class="field">
          <span class="field-label">Activities in this routine</span>
          <div v-if="routineForm.items.length" class="stack-sm">
            <div v-for="(item, index) in routineForm.items" :key="index" class="item-row">
              <div class="row">
                <input v-model.trim="item.name" class="field-input grow" type="text" maxlength="120" placeholder="Activity name" :aria-label="`Activity ${index + 1} name`" />
                <button type="button" class="icon-btn icon-btn--sm" :disabled="index === 0" :aria-label="`Move ${item.name || 'activity'} up`" @click="moveItem(index, -1)"><ArrowUp :size="14" /></button>
                <button type="button" class="icon-btn icon-btn--sm" :disabled="index === routineForm.items.length - 1" :aria-label="`Move ${item.name || 'activity'} down`" @click="moveItem(index, 1)"><ArrowDown :size="14" /></button>
                <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" :aria-label="`Remove ${item.name || 'activity'}`" @click="routineForm.items.splice(index, 1)"><X :size="14" /></button>
              </div>
              <div class="field-row">
                <label class="field"><span class="field-label">Duration (min)</span><input v-model="item.duration" class="field-input" type="number" min="0" step="1" /></label>
                <label class="field grow"><span class="field-label">Item notes</span><input v-model.trim="item.notes" class="field-input" type="text" maxlength="160" /></label>
              </div>
            </div>
          </div>
          <div class="row" style="margin: 6px 0">
            <select v-model="activityToAdd" class="field-select grow" aria-label="Add activity from library">
              <option value="">Add from activity library…</option>
              <option v-for="activity in activities.filter(item => Number(item.is_active))" :key="activity.id" :value="activity.id">{{ activity.name }} · {{ activity.estimated_duration }} min</option>
            </select>
            <button type="button" class="btn btn-soft btn-sm" :disabled="!activityToAdd" @click="addActivityToRoutine">Add</button>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="addCustomRoutineItem"><Plus :size="14" /> Custom activity</button>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="routineFormOpen = false">Cancel</button>
        <button type="submit" form="routine-form" class="btn btn-primary" :disabled="saving">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          {{ saving ? 'Saving…' : routineForm.id ? 'Save routine' : 'Create routine' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Activity form -->
    <ClaySheet v-model="activityFormOpen" :title="activityForm.id ? 'Edit activity' : 'New activity'" subtitle="A small act of care you can reuse in routines.">
      <form id="activity-form" novalidate class="stack-sm" @submit.prevent="saveActivityForm">
        <p v-if="formError" class="form-error" role="alert"><CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" /><span>{{ formError }}</span></p>
        <label class="field"><span class="field-label">Name</span><input v-model.trim="activityForm.name" class="field-input" type="text" maxlength="100" placeholder="e.g. Morning stretching" /></label>
        <label class="field"><span class="field-label">Description</span><textarea v-model.trim="activityForm.description" class="field-textarea" style="min-height: 52px" maxlength="400"></textarea></label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Category</span>
            <select v-model="activityForm.category_id" class="field-select">
              <option value="">Uncategorized</option>
              <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
            </select>
          </label>
          <label class="field"><span class="field-label">Duration (min)</span><input v-model="activityForm.estimated_duration" class="field-input" type="number" min="0" step="1" /></label>
        </div>
        <div class="row">
          <input v-model.trim="newCategoryName" class="field-input grow" type="text" maxlength="60" placeholder="New category name" aria-label="New self-care category" />
          <button type="button" class="btn btn-soft btn-sm" :disabled="!newCategoryName" @click="addCategory">Add category</button>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Preferred time</span>
            <input v-model="activityForm.preferred_time" class="field-input" type="time" />
          </label>
          <label class="field">
            <span class="field-label">Recurrence</span>
            <select v-model="activityForm.recurrence" class="field-select">
              <option value="daily">Daily</option>
              <option value="weekdays">Weekdays</option>
              <option value="weekends">Weekends</option>
              <option value="weekly">Weekly</option>
            </select>
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Icon style</span>
            <select v-model="activityForm.icon" class="field-select">
              <option v-for="icon in SELF_CARE_ICONS" :key="icon" :value="icon">{{ icon }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Color</span>
            <select v-model="activityForm.color" class="field-select">
              <option v-for="color in SC_COLORS" :key="color.hex" :value="color.hex">{{ color.label }}</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Reminder preference</span>
          <select v-model="activityForm.reminder_enabled" class="field-select">
            <option :value="false">Off</option>
            <option :value="true">On (used when this activity is in a routine with a reminder)</option>
          </select>
        </label>
        <label class="field"><span class="field-label">Notes</span><textarea v-model.trim="activityForm.notes" class="field-textarea" style="min-height: 52px" maxlength="400"></textarea></label>
        <p class="tiny">Routine reminders are scheduled per routine, so you can enable or disable them in one place.</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="activityFormOpen = false">Cancel</button>
        <button type="submit" form="activity-form" class="btn btn-primary" :disabled="saving">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          {{ saving ? 'Saving…' : activityForm.id ? 'Save activity' : 'Create activity' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Routine runner -->
    <ClaySheet v-model="runner.open" :title="runner.finished ? 'Routine summary' : (runner.routine?.name || 'Routine')" :subtitle="runnerSubtitle">
      <template v-if="runner.routine && !runner.finished">
        <div class="row-between" style="margin-bottom: 8px">
          <div>
            <p class="tiny">Elapsed</p>
            <p class="strong">{{ formatClock(elapsed) }}</p>
          </div>
          <div class="center-copy">
            <p class="tiny">Progress</p>
            <p class="strong">{{ runnerDone }}/{{ runner.items.length }}</p>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="togglePause">{{ runner.session.status === 'running' ? 'Pause' : 'Resume' }}</button>
        </div>
        <div class="meter"><span :style="{ width: `${runnerPercent}%` }"></span></div>
        <p class="tiny" style="margin-bottom: 8px">Current activity</p>
        <div class="current-item">
          <p class="strong">{{ currentRunnerItem?.name || 'All activities reviewed' }}</p>
          <p class="tiny">{{ currentRunnerItem?.duration || 0 }} min<template v-if="currentRunnerItem?.notes"> · {{ currentRunnerItem.notes }}</template></p>
          <div v-if="currentRunnerItem" class="row" style="margin-top: 10px">
            <button type="button" class="btn btn-primary btn-sm" :disabled="runner.saving" @click="markRunnerItem('completed')"><Check :size="14" /> Complete</button>
            <button type="button" class="btn btn-soft btn-sm" :disabled="runner.saving" @click="markRunnerItem('skipped')">Skip</button>
          </div>
          <p v-else class="tiny" style="margin-top: 6px">Review the list, then finish the routine. Finished activities stay as you confirmed them.</p>
        </div>
        <div class="stack-sm" style="margin-top: 10px">
          <button v-for="(item, index) in runner.items" :key="item.id" type="button" class="sequence-row" :class="{ 'sequence-row--active': index === runner.currentIndex }" @click="runner.currentIndex = index">
            <span class="seq-dot" :class="`seq-dot--${item.status}`"></span>
            <span class="grow" style="text-align: left">{{ item.name }}<span class="tiny"> · {{ item.duration || 0 }} min</span></span>
            <span class="tiny">{{ item.status === 'completed' ? 'Done' : item.status === 'skipped' ? 'Skipped' : 'Pending' }}</span>
          </button>
        </div>
        <p class="tiny" style="margin-top: 8px">Pausing, closing the sheet or a timer ending never marks activities complete. Only your confirmations count.</p>
      </template>
      <template v-else-if="runner.finished">
        <div class="current-item">
          <p class="strong">Routine finished</p>
          <p class="tiny">Total time: {{ formatClock(runner.elapsedSeconds) }}</p>
          <p class="tiny">{{ runner.summary.filter(item => item.status === 'completed').length }} completed · {{ runner.summary.filter(item => item.status === 'skipped').length }} skipped</p>
        </div>
        <div class="stack-sm" style="margin-top: 10px">
          <div v-for="item in runner.summary" :key="item.id" class="row-between">
            <span class="tiny">{{ item.item_name || 'Activity' }}</span>
            <span class="badge" :class="item.status === 'completed' ? 'badge--mint' : ''">{{ item.status }}</span>
          </div>
          <p v-if="!runner.summary.length" class="tiny">No activities were confirmed in this session.</p>
        </div>
      </template>
      <template #footer>
        <template v-if="runner.finished">
          <button type="button" class="btn btn-primary btn-block" @click="closeRunner">Done</button>
        </template>
        <template v-else>
          <button type="button" class="btn btn-ghost" :disabled="runner.finishing" @click="endRunner">End session</button>
          <button type="button" class="btn btn-primary" :disabled="runner.finishing" @click="finishRunner">
            <LoaderCircle v-if="runner.finishing" :size="17" class="spin" />
            Finish routine
          </button>
        </template>
      </template>
    </ClaySheet>

    <ClaySheet v-model="confirmState.open" :title="confirmState.title" :subtitle="confirmState.text">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runConfirm">
          <LoaderCircle v-if="confirmBusy" :size="17" class="spin" />
          {{ confirmState.label }}
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import {
  Plus, Sparkles, ChevronLeft, ChevronRight, LoaderCircle, CircleAlert, X, Play, Check, Star,
  ArrowUp, ArrowDown, ListChecks, Heart, Brain, Droplets, Sun, Moon, Bed, BookOpen, Feather, Wind, Leaf,
  Smile, Coffee, Music, Footprints, Timer
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ClayChart from 'src/components/ClayChart.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { addDays, isValidISO, todayISO } from 'src/utils/dates'
import { SELF_CARE_ICONS, SELF_CARE_SCHEDULE_TYPES } from 'src/utils/wellness'
import { listHabits } from 'src/database/repositories/habitRepository'
import { listRecentJournalEntries } from 'src/services/wellnessShared'
import {
  completeRoutineItem,
  createRoutineTask,
  deleteActivity,
  deleteRoutine,
  duplicateRoutine as duplicateRoutineService,
  finishRoutineSession,
  getSelfCareCategories,
  getSelfCareDashboard,
  getSelfCareDay,
  listActivities,
  listRoutinesWithItems,
  pauseRoutineSession,
  resumeRoutineSession,
  saveActivity,
  saveRoutine,
  saveSelfCareCategory,
  sessionElapsedSeconds,
  setActivityActive,
  setRoutineArchived,
  setRoutineFavorite,
  setSessionCurrentItem,
  startRoutineSession,
  undoRoutineItem
} from 'src/services/SelfCareService'

const route = useRoute()
const ui = useUiStore()

const tabOptions = [
  { value: 'today', label: 'Today' },
  { value: 'routines', label: 'Routines' },
  { value: 'activities', label: 'Activities' },
  { value: 'progress', label: 'Progress' }
]
const WEEKDAY_BUTTONS = [
  { value: 1, label: 'Mon' }, { value: 2, label: 'Tue' }, { value: 3, label: 'Wed' }, { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' }, { value: 6, label: 'Sat' }, { value: 0, label: 'Sun' }
]
const ACTIVITY_ICONS = {
  sparkles: Sparkles, heart: Heart, brain: Brain, droplets: Droplets, sun: Sun, moon: Moon, bed: Bed,
  'book-open': BookOpen, feather: Feather, wind: Wind, leaf: Leaf, smile: Smile, coffee: Coffee,
  music: Music, footprints: Footprints, timer: Timer
}
const SC_COLORS = [
  { label: 'Lavender', hex: '#DCD2FF' }, { label: 'Peach', hex: '#FFC9B5' }, { label: 'Mint', hex: '#C9EBD9' },
  { label: 'Butter', hex: '#FFE8A8' }, { label: 'Sky', hex: '#BFE3F7' }, { label: 'Rose', hex: '#F5C9D9' }
]

const loading = ref(true)
const saving = ref(false)
const tab = ref('today')
const today = todayISO()
const selectedDate = ref(today)
const dayData = ref({ date: today, routines: [], totalItems: 0, completedItems: 0, skippedItems: 0 })
const dashboard = ref({
  date: today, routines: [], weekStart: today, weekEnd: today,
  weekConsistency: { days: [], totalExpected: 0, totalDone: 0, percent: 0 },
  monthConsistency: { days: [], totalExpected: 0, totalDone: 0, percent: 0 },
  streaks: [], totalTimeWeek: 0, totalTimeMonth: 0, favorites: [], recent: [], frequent: []
})
const routines = ref([])
const categories = ref([])
const activities = ref([])
const habits = ref([])
const journals = ref([])
const showArchived = ref(false)
const activityTerm = ref('')
const activityToAdd = ref('')
const newCategoryName = ref('')
const formError = ref('')

const routineFormOpen = ref(false)
const routineForm = reactive(blankRoutine())
const activityFormOpen = ref(false)
const activityForm = reactive(blankActivity())

const runner = reactive({
  open: false, finished: false, saving: false, finishing: false,
  routine: null, session: null, items: [], currentIndex: 0, summary: [], elapsedSeconds: 0
})
const nowTick = ref(Date.now())
let clockTimer = null

const confirmState = reactive({ open: false, title: '', text: '', label: 'Delete', action: null })
const confirmBusy = ref(false)

const prettyDate = computed(() => {
  const parsed = new Date(`${selectedDate.value}T12:00:00`)
  return parsed.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
})
const dayPercent = computed(() => {
  if (!dayData.value.totalItems) return 0
  return Math.round(((dayData.value.completedItems + dayData.value.skippedItems) / dayData.value.totalItems) * 100)
})
const visibleRoutines = computed(() => routines.value.filter(routine => showArchived.value || !Number(routine.is_archived)))
const visibleActivities = computed(() => {
  const term = activityTerm.value.toLowerCase()
  return activities.value.filter(activity => !term || `${activity.name} ${activity.description || ''}`.toLowerCase().includes(term))
})
const hasWeekChart = computed(() => Boolean(dashboard.value.weekConsistency.days.some(day => day.expected > 0)))
const weekChart = computed(() => ({
  labels: dashboard.value.weekConsistency.days.map(day => new Date(`${day.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })),
  datasets: [{
    label: 'Completion %',
    data: dashboard.value.weekConsistency.days.map(day => (day.expected ? day.percent : null)),
    backgroundColor: '#F5C9D9',
    borderRadius: 8
  }]
}))
const currentRunnerItem = computed(() => runner.items[runner.currentIndex] && runner.items[runner.currentIndex].status === 'pending' ? runner.items[runner.currentIndex] : null)
const runnerDone = computed(() => runner.items.filter(item => item.status !== 'pending').length)
const runnerPercent = computed(() => runner.items.length ? Math.round((runnerDone.value / runner.items.length) * 100) : 0)
const elapsed = computed(() => {
  void nowTick.value
  if (!runner.session) return runner.elapsedSeconds
  return runner.finished ? runner.elapsedSeconds : sessionElapsedSeconds(runner.session, nowTick.value)
})
const runnerSubtitle = computed(() => {
  if (runner.finished || !runner.session) return ''
  return `${runner.session.session_date || today} · ${runner.session.status === 'paused' ? 'Paused' : 'In progress'}`
})

function blankActivity() {
  return {
    id: null, name: '', description: '', category_id: '', estimated_duration: 10, icon: 'sparkles',
    color: '#DCD2FF', recurrence: 'daily', preferred_time: '', reminder_enabled: false, notes: ''
  }
}

function blankRoutine() {
  return {
    id: null, name: '', description: '', schedule_type: 'daily', schedule_days: [...WEEKDAY_BUTTONS.map(day => day.value)],
    schedule_weekday: 1, preferred_time: '', reminder_enabled: false, reminder_time: '',
    habit_id: '', journal_entry_id: '', items: []
  }
}

function activityIcon(name) {
  return ACTIVITY_ICONS[name] || Sparkles
}

function scheduleLabel(routine) {
  const type = routine.schedule_type || 'daily'
  if (type === 'daily') return 'Every day'
  if (type === 'weekdays') return 'Weekdays'
  if (type === 'weekends') return 'Weekends'
  if (type === 'weekly') return WEEKDAY_BUTTONS.find(day => day.value === Number(routine.schedule_weekday))?.label || 'Weekly'
  let days = []
  try { days = JSON.parse(routine.schedule_days || '[]') } catch { days = [] }
  const labels = WEEKDAY_BUTTONS.filter(day => (Array.isArray(days) ? days : []).map(Number).includes(day.value)).map(day => day.label)
  return labels.length ? labels.join(', ') : 'Selected days'
}

function formatClock(totalSeconds) {
  const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0))
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function formatMinutes(totalSeconds) {
  const minutes = Math.round((Number(totalSeconds) || 0) / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  return `${hours}h ${minutes % 60}m`
}

function shiftDay(days) {
  const next = addDays(selectedDate.value, days)
  selectedDate.value = isValidISO(next) ? next : today
}

async function load() {
  try {
    const [day, dash, routineRows, categoryRows, activityRows, habitRows, journalRows] = await Promise.all([
      getSelfCareDay(selectedDate.value),
      getSelfCareDashboard(selectedDate.value),
      listRoutinesWithItems({ includeArchived: true }),
      getSelfCareCategories(),
      listActivities({ includeInactive: true }),
      listHabits(),
      listRecentJournalEntries()
    ])
    dayData.value = day
    dashboard.value = dash
    routines.value = routineRows
    categories.value = categoryRows
    activities.value = activityRows
    habits.value = habitRows
    journals.value = journalRows
  } catch (err) {
    ui.notify(err?.message || 'Self-care routines could not be loaded.', 'error')
  } finally {
    loading.value = false
  }
}

async function toggleItem(routine, item) {
  try {
    if (item.completion_status === 'completed') {
      await undoRoutineItem({ routineId: routine.id, itemId: item.id, date: selectedDate.value })
    } else {
      await completeRoutineItem({ routineId: routine.id, item, date: selectedDate.value, status: 'completed' })
    }
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The activity could not be updated.', 'error')
  }
}

async function skipItem(routine, item) {
  try {
    await completeRoutineItem({ routineId: routine.id, item, date: selectedDate.value, status: 'skipped' })
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The activity could not be skipped.', 'error')
  }
}

function openActivityForm(activity = null) {
  formError.value = ''
  if (activity) {
    Object.assign(activityForm, {
      id: activity.id, name: activity.name || '', description: activity.description || '',
      category_id: activity.category_id || '', estimated_duration: Number(activity.estimated_duration) || 0,
      icon: activity.icon || 'sparkles', color: activity.color || '#DCD2FF',
      recurrence: activity.recurrence || 'daily', preferred_time: activity.preferred_time || '',
      reminder_enabled: Boolean(Number(activity.reminder_enabled)), notes: activity.notes || ''
    })
  } else {
    Object.assign(activityForm, blankActivity())
  }
  newCategoryName.value = ''
  activityFormOpen.value = true
}

async function addCategory() {
  const name = newCategoryName.value.trim()
  if (!name) return
  try {
    const category = await saveSelfCareCategory(name)
    categories.value = await getSelfCareCategories()
    activityForm.category_id = category.id
    newCategoryName.value = ''
    ui.notify('Category added')
  } catch (err) {
    formError.value = err?.message || 'The category could not be added.'
  }
}

async function saveActivityForm() {
  if (saving.value) return
  formError.value = ''
  saving.value = true
  try {
    await saveActivity({ ...activityForm, is_active: 1 }, { id: activityForm.id })
    activityFormOpen.value = false
    await load()
  } catch (err) {
    formError.value = err?.message || 'The activity could not be saved.'
  } finally {
    saving.value = false
  }
}

async function toggleActivityActive(activity) {
  try {
    await setActivityActive(activity.id, !Number(activity.is_active))
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The activity could not be updated.', 'error')
  }
}

function askDeleteActivity(activity) {
  Object.assign(confirmState, {
    open: true,
    title: 'Delete this activity?',
    text: `“${activity.name}” will be removed from your library. Routines and completion history that used it stay as they are.`,
    label: 'Delete activity',
    action: async () => {
      await deleteActivity(activity.id)
      await load()
    }
  })
}

function openRoutineForm(routine = null) {
  formError.value = ''
  activityToAdd.value = ''
  if (routine) {
    const fresh = routines.value.find(item => item.id === routine.id) || routine
    let days = [...WEEKDAY_BUTTONS.map(day => day.value)]
    try {
      const parsed = JSON.parse(fresh.schedule_days || '[]')
      if (Array.isArray(parsed) && parsed.length) days = parsed.map(Number)
    } catch { /* keep all days */ }
    Object.assign(routineForm, {
      id: fresh.id, name: fresh.name || '', description: fresh.description || '',
      schedule_type: fresh.schedule_type || 'daily', schedule_days: days,
      schedule_weekday: fresh.schedule_weekday ?? 1, preferred_time: fresh.preferred_time || '',
      reminder_enabled: Boolean(Number(fresh.reminder_enabled)), reminder_time: fresh.reminder_time || '',
      habit_id: fresh.habit_id || '', journal_entry_id: fresh.journal_entry_id || '',
      items: (fresh.items || []).map(item => ({
        activity_id: item.activity_id ?? null, name: item.name || '', duration: Number(item.duration) || 0, notes: item.notes || ''
      }))
    })
  } else {
    Object.assign(routineForm, blankRoutine())
  }
  routineFormOpen.value = true
}

function toggleRoutineDay(day) {
  if (routineForm.schedule_days.includes(day)) {
    if (routineForm.schedule_days.length > 1) routineForm.schedule_days = routineForm.schedule_days.filter(item => item !== day)
  } else {
    routineForm.schedule_days = [...routineForm.schedule_days, day].sort((a, b) => a - b)
  }
}

function addCustomRoutineItem() {
  routineForm.items.push({ activity_id: null, name: '', duration: 5, notes: '' })
}

function addActivityToRoutine() {
  const activity = activities.value.find(item => Number(item.id) === Number(activityToAdd.value))
  if (!activity) return
  routineForm.items.push({
    activity_id: activity.id,
    name: activity.name,
    duration: Number(activity.estimated_duration) || 0,
    notes: activity.notes || ''
  })
  activityToAdd.value = ''
}

function quickAddToRoutineDraft(activity) {
  openRoutineForm()
  routineForm.items.push({
    activity_id: activity.id,
    name: activity.name,
    duration: Number(activity.estimated_duration) || 0,
    notes: activity.notes || ''
  })
}

function moveItem(index, direction) {
  const target = index + direction
  if (target < 0 || target >= routineForm.items.length) return
  const next = [...routineForm.items]
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved)
  routineForm.items = next
}

async function saveRoutineForm() {
  if (saving.value) return
  formError.value = ''
  saving.value = true
  try {
    await saveRoutine({
      ...routineForm,
      schedule_days: routineForm.schedule_days,
      reminder_enabled: routineForm.reminder_enabled ? 1 : 0,
      items: routineForm.items.map(item => ({ ...item }))
    }, { id: routineForm.id })
    routineFormOpen.value = false
    await load()
  } catch (err) {
    formError.value = err?.message || 'The routine could not be saved.'
  } finally {
    saving.value = false
  }
}

async function duplicateRoutine(id) {
  try {
    await duplicateRoutineService(id)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The routine could not be duplicated.', 'error')
  }
}

async function toggleFavorite(routine) {
  try {
    await setRoutineFavorite(routine.id, !Number(routine.is_favorite))
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The favorite could not be updated.', 'error')
  }
}

async function archiveRoutine(routine) {
  try {
    await setRoutineArchived(routine.id, !Number(routine.is_archived))
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The routine could not be updated.', 'error')
  }
}

async function makeTask(routineId) {
  try {
    await createRoutineTask(routineId)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The task could not be created.', 'error')
  }
}

function askDeleteRoutine(routine) {
  Object.assign(confirmState, {
    open: true,
    title: 'Delete this routine?',
    text: `“${routine.name}” and its reminder will be removed. Completion history is kept.`,
    label: 'Delete routine',
    action: async () => {
      await deleteRoutine(routine.id)
      await load()
    }
  })
}

async function startRoutine(routine) {
  try {
    const freshDay = await getSelfCareDay(selectedDate.value)
    const statuses = new Map()
    const todayRoutine = freshDay.routines.find(item => Number(item.id) === Number(routine.id))
    if (todayRoutine) {
      for (const item of todayRoutine.items) statuses.set(item.id, item.completion_status || 'pending')
    }
    const result = await startRoutineSession(routine.id, selectedDate.value)
    Object.assign(runner, {
      open: true, finished: false, saving: false, finishing: false,
      routine: result.routine,
      session: result.session,
      items: result.routine.items.map(item => ({
        ...item,
        status: ['completed', 'skipped'].includes(statuses.get(item.id)) ? statuses.get(item.id) : 'pending'
      })),
      currentIndex: 0,
      summary: [],
      elapsedSeconds: 0
    })
    const firstPending = runner.items.findIndex(item => item.status === 'pending')
    runner.currentIndex = firstPending >= 0 ? firstPending : 0
    if (result.session.current_item_id) {
      const idx = runner.items.findIndex(item => Number(item.id) === Number(result.session.current_item_id))
      if (idx >= 0 && runner.items[idx].status === 'pending') runner.currentIndex = idx
    }
  } catch (err) {
    ui.notify(err?.message || 'The routine could not be started.', 'error')
  }
}

async function markRunnerItem(status) {
  const item = runner.items[runner.currentIndex]
  if (!item || runner.saving || runner.finished) return
  runner.saving = true
  try {
    await completeRoutineItem({
      routineId: runner.routine.id,
      item,
      date: runner.session.session_date || selectedDate.value,
      status,
      actualDuration: item.duration,
      sessionId: runner.session.id
    })
    item.status = status
    const nextIndex = runner.items.findIndex((it, idx) => idx > runner.currentIndex && it.status === 'pending')
    const fallback = runner.items.findIndex(it => it.status === 'pending')
    const next = nextIndex >= 0 ? nextIndex : fallback
    if (next >= 0) {
      runner.currentIndex = next
      await setSessionCurrentItem(runner.session.id, runner.items[next].id)
    }
  } catch (err) {
    ui.notify(err?.message || 'The activity could not be recorded.', 'error')
  } finally {
    runner.saving = false
  }
}

async function togglePause() {
  if (!runner.session || runner.finished) return
  try {
    const updated = runner.session.status === 'running'
      ? await pauseRoutineSession(runner.session.id)
      : await resumeRoutineSession(runner.session.id)
    runner.session = updated
    nowTick.value = Date.now()
  } catch (err) {
    ui.notify(err?.message || 'The timer could not be updated.', 'error')
  }
}

async function finishRunner() {
  if (runner.finishing || runner.finished || !runner.session) return
  runner.finishing = true
  try {
    const result = await finishRoutineSession(runner.session.id, { completed: true })
    runner.session = result.session
    runner.summary = result.summary || []
    runner.elapsedSeconds = result.elapsedSeconds || 0
    runner.finished = true
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The routine could not be finished.', 'error')
  } finally {
    runner.finishing = false
  }
}

async function endRunner() {
  if (runner.finishing || !runner.session) return
  runner.finishing = true
  try {
    if (!runner.finished) await finishRoutineSession(runner.session.id, { completed: false })
    closeRunner()
  } catch (err) {
    ui.notify(err?.message || 'The session could not be closed.', 'error')
  } finally {
    runner.finishing = false
  }
}

function closeRunner() {
  runner.open = false
  runner.finished = false
  runner.routine = null
  runner.session = null
  runner.items = []
  runner.summary = []
  runner.elapsedSeconds = 0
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

function applyQueryDate() {
  const date = route.query.date
  if (isValidISO(String(date || ''))) selectedDate.value = String(date)
}

watch(selectedDate, load)
watch(tab, value => {
  if (value === 'today') load()
})
watch(() => ui.tick, load)
watch(() => route.query.date, async () => {
  applyQueryDate()
  await load()
})
watch(() => runner.open, async open => {
  const activeSession = runner.session && !runner.finished && ['running', 'paused'].includes(runner.session.status)
  if (!open && activeSession) {
    try {
      const updated = await pauseRoutineSession(runner.session.id)
      runner.session = updated
    } catch { /* keep session as is */ }
    runner.routine = null
    runner.session = null
    runner.items = []
    runner.summary = []
  }
})

onMounted(async () => {
  applyQueryDate()
  clockTimer = setInterval(() => { nowTick.value = Date.now() }, 1000)
  await load()
})
onUnmounted(() => {
  if (clockTimer) clearInterval(clockTimer)
})
</script>

<style scoped>
.center-copy {
  text-align: center;
}

.ring {
  width: 66px;
  height: 66px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.ring span {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: var(--surface);
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 700;
}

.meter {
  height: 10px;
  border-radius: 999px;
  background: var(--surface-muted);
  overflow: hidden;
  margin: 6px 0 10px;
}

.meter span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--lavender), var(--rose, #F5C9D9));
}

.stat-value {
  font-family: 'Fredoka', 'Nunito', sans-serif;
  font-size: 30px;
  font-weight: 700;
  line-height: 1.15;
}

.stat-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.check-row {
  display: flex;
  align-items: center;
  gap: 10px;
  border-radius: 16px;
  padding: 10px;
  background: var(--surface-muted);
}

.check-row--done {
  background: var(--mint);
}

.check-row--skipped {
  opacity: 0.65;
}

.check-btn {
  width: 24px;
  height: 24px;
  border-radius: 8px;
  border: 2px solid var(--line);
  background: var(--surface);
  display: grid;
  place-items: center;
  color: transparent;
  cursor: pointer;
  flex-shrink: 0;
}

.check-btn.checked {
  background: var(--mint);
  border-color: transparent;
  color: var(--text);
}

.line-through {
  text-decoration: line-through;
  opacity: 0.7;
}

.icon-dot {
  width: 38px;
  height: 38px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  font-weight: 700;
  flex-shrink: 0;
}

.item-row {
  border-radius: 16px;
  padding: 10px;
  background: var(--surface-muted);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.current-item {
  border-radius: 18px;
  padding: 14px;
  background: var(--surface-muted);
}

.sequence-row {
  display: flex;
  align-items: center;
  gap: 8px;
  border: none;
  background: var(--surface-soft);
  border-radius: 14px;
  padding: 9px 10px;
  cursor: pointer;
  font-size: 13px;
}

.sequence-row--active {
  outline: 2px solid var(--lavender);
}

.seq-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--line);
  flex-shrink: 0;
}

.seq-dot--completed {
  background: var(--mint);
}

.seq-dot--skipped {
  background: var(--butter);
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
