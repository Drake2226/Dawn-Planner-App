<template>
  <q-page class="page">
    <PageHeader title="Wellness" subtitle="Water, rest and a little calm." />

    <div class="stack">
      <!-- Date navigation -->
      <div class="date-nav">
        <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous day" @click="shiftDay(-1)">
          <ChevronLeft :size="18" />
        </button>
        <button type="button" class="grow date-nav__label" :aria-label="`Jump to today, currently ${formatLongDate(selectedDate)}`" @click="goToday">
          <span class="strong">{{ isToday ? 'Today' : formatLongDate(selectedDate) }}</span>
          <span class="tiny">{{ isToday ? formatLongDate(selectedDate) : 'Tap to return to today' }}</span>
        </button>
        <button type="button" class="icon-btn icon-btn--sm" aria-label="Next day" @click="shiftDay(1)">
          <ChevronRight :size="18" />
        </button>
      </div>

      <SegmentedControl v-model="tab" :options="tabOptions" aria-label="Wellness view" />

      <div v-if="loading && !loaded" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Checking in with your day…</p>
      </div>

      <template v-else>
        <!-- Overview -->
        <template v-if="tab === 'overview'">
          <div v-if="!wellnessDashboard" class="notice-card">
            <p class="tiny">Your wellness overview could not be loaded.</p>
          </div>
          <div v-else class="stack">
            <div class="ov-grid">
              <RouterLink to="/wellness/workouts" class="ov-tile">
                <span class="ov-icon" style="background: var(--peach)"><Dumbbell :size="20" /></span>
                <div class="grow">
                  <p class="strong">Workout Tracker</p>
                  <p class="tiny">{{ wellnessDashboard.workout.todaySessions.length ? wellnessDashboard.workout.todaySessions.map(item => item.name).join(', ') : 'No workout logged today' }}</p>
                  <p class="tiny">This week: {{ wellnessDashboard.workout.week.count }} sessions · {{ wellnessDashboard.workout.week.totalMinutes }} min · streak {{ wellnessDashboard.workout.streak }}d</p>
                </div>
                <ChevronRight :size="18" />
              </RouterLink>
              <RouterLink to="/wellness/meals" class="ov-tile">
                <span class="ov-icon" style="background: var(--mint)"><Utensils :size="20" /></span>
                <div class="grow">
                  <p class="strong">Meal Planner</p>
                  <p class="tiny">{{ wellnessDashboard.meals.length ? wellnessDashboard.meals.slice(0, 3).map(item => item.meal_name).join(', ') : 'No meals planned today' }}</p>
                  <p class="tiny">{{ wellnessDashboard.meals.length }} {{ wellnessDashboard.meals.length === 1 ? 'meal' : 'meals' }} planned for {{ selectedDate }}</p>
                </div>
                <ChevronRight :size="18" />
              </RouterLink>
              <RouterLink to="/wellness/food-diary" class="ov-tile">
                <span class="ov-icon" style="background: var(--butter)"><Apple :size="20" /></span>
                <div class="grow">
                  <p class="strong">Food Diary</p>
                  <p class="tiny">{{ wellnessDashboard.diary.entries.length ? `${wellnessDashboard.summary.calories === null ? 'Calories partly unknown' : wellnessDashboard.summary.calories + ' kcal'} · ${wellnessDashboard.summary.foodEntries} entries` : 'Nothing logged today' }}</p>
                  <p class="tiny">Planned meals are counted only after you mark them consumed.</p>
                </div>
                <ChevronRight :size="18" />
              </RouterLink>
              <RouterLink to="/wellness/medications" class="ov-tile">
                <span class="ov-icon" style="background: var(--lavender)"><Pill :size="20" /></span>
                <div class="grow">
                  <p class="strong">Medication Reminders</p>
                  <p class="tiny">{{ wellnessDashboard.medication.total ? `${wellnessDashboard.medication.taken}/${wellnessDashboard.medication.total} doses taken today` : 'No doses scheduled today' }}</p>
                  <p class="tiny">{{ wellnessDashboard.medication.upcoming.length ? `Next: ${wellnessDashboard.medication.upcoming[0].medication.name} at ${wellnessDashboard.medication.upcoming[0].time}` : 'No upcoming doses' }}</p>
                </div>
                <ChevronRight :size="18" />
              </RouterLink>
              <RouterLink to="/wellness/self-care" class="ov-tile">
                <span class="ov-icon" style="background: var(--rose)"><Sparkles :size="20" /></span>
                <div class="grow">
                  <p class="strong">Self-Care Routines</p>
                  <p class="tiny">{{ wellnessDashboard.selfCare.routines.length ? wellnessDashboard.selfCare.routines.map(item => item.name).join(', ') : 'No routines scheduled today' }}</p>
                  <p class="tiny">{{ wellnessDashboard.selfCare.completedItems }}/{{ wellnessDashboard.selfCare.totalItems }} activities done<template v-if="wellnessDashboard.selfCare.skippedItems"> · {{ wellnessDashboard.selfCare.skippedItems }} skipped</template></p>
                </div>
                <ChevronRight :size="18" />
              </RouterLink>
            </div>
            <ClayCard padding="md">
              <h2 class="section-title" style="margin-bottom: 8px">Today's wellness snapshot</h2>
              <div class="ov-snapshot">
                <div><p class="tiny">Workouts today</p><p class="strong">{{ wellnessDashboard.workout.todaySessions.length }}</p></div>
                <div><p class="tiny">Meals planned</p><p class="strong">{{ wellnessDashboard.summary.mealCount }}</p></div>
                <div><p class="tiny">Food entries</p><p class="strong">{{ wellnessDashboard.summary.foodEntries }}</p></div>
                <div><p class="tiny">Doses taken</p><p class="strong">{{ wellnessDashboard.medication.taken }}/{{ wellnessDashboard.medication.total }}</p></div>
                <div><p class="tiny">Self-care done</p><p class="strong">{{ wellnessDashboard.selfCare.completedItems }}/{{ wellnessDashboard.selfCare.totalItems }}</p></div>
                <div><p class="tiny">Workout streak</p><p class="strong">{{ wellnessDashboard.workout.streak }}d</p></div>
              </div>
              <p class="tiny" style="margin-top: 8px">Every number above comes from records saved on this device. Water, sleep and cycle tracking stay in the Today and Cycle tabs.</p>
            </ClayCard>
          </div>
        </template>
        <!-- Today -->
        <template v-else-if="tab === 'today'">
          <ClayCard tone="rose" padding="lg" class="wellness-hero">
            <span class="hero-blob" aria-hidden="true"></span>
            <div class="hero-top">
              <ProgressRing :value="score" :size="88" :stroke="9" color="#A97862" aria-label="Daily wellness score">
                <span class="hero-ring-text">{{ score }}<small>%</small></span>
              </ProgressRing>
              <div class="grow">
                <p class="eyebrow">Today's balance</p>
                <h2 class="hero-heading">{{ scoreMessage }}</h2>
                <p class="hero-sub">{{ completedHabits }} of 5 daily wellness goals met</p>
              </div>
            </div>
            <div class="hero-stats">
              <div class="hero-stat">
                <strong>{{ day.cups }}</strong>
                <span>cups of water</span>
              </div>
              <div class="hero-stat">
                <strong>{{ stepsKmLabel(day.steps) }}</strong>
                <span>steps walked</span>
              </div>
              <div class="hero-stat">
                <strong>{{ sleepHoursLabel }}</strong>
                <span>sleep</span>
              </div>
              <div class="hero-stat">
                <strong>{{ day.log?.meditation_minutes || 0 }}</strong>
                <span>min mindful</span>
              </div>
            </div>
          </ClayCard>

          <!-- Water -->
          <ClayCard padding="md" class="water-card">
            <div class="wellness-head">
              <span class="wellness-icon" style="background: var(--sky); color: var(--tone-ink)">
                <Droplets :size="21" />
              </span>
              <div class="grow">
                <p class="wellness-title">Water</p>
                <p class="wellness-sub">{{ number(day.waterMl) }} ml · goal {{ day.waterGoal }} cups</p>
              </div>
              <ProgressRing :value="waterPercent" :size="56" :stroke="6" color="#8FC7EC" :aria-label="`Water goal ${waterPercent}% complete`">
                <span class="mini-ring-text">{{ day.cups }}/{{ day.waterGoal }}</span>
              </ProgressRing>
            </div>

            <div class="cup-row" aria-hidden="true">
              <span
                v-for="index in Math.max(day.waterGoal, day.cups)"
                :key="index"
                class="cup"
                :class="{ 'cup--filled': index <= day.cups }"
              >
                <GlassWater :size="17" />
              </span>
            </div>

            <div class="water-actions">
              <button type="button" class="btn btn-soft btn-sm" :disabled="!day.cups" @click="removeWater">
                <Minus :size="15" /> Remove
              </button>
              <button type="button" class="btn btn-primary btn-sm grow" @click="addWater">
                <Plus :size="15" /> Add a cup ({{ WATER_CUP_ML }} ml)
              </button>
            </div>
          </ClayCard>

          <!-- Steps -->
          <ClayCard padding="md" class="steps-card">
            <div class="wellness-head">
              <span class="wellness-icon" style="background: var(--mint); color: var(--tone-ink)">
                <Footprints :size="21" />
              </span>
              <div class="grow">
                <p class="wellness-title">Steps</p>
                <p class="wellness-sub">
                  {{ number(day.steps) }} steps · {{ stepsKmLabel(day.steps) }} · goal {{ number(day.stepsGoal) }}
                </p>
              </div>
              <ProgressRing :value="stepsPercent" :size="56" :stroke="6" color="#9BD3B4" :aria-label="`Steps goal ${stepsPercent}% complete`">
                <span class="mini-ring-text">{{ stepsPercent }}%</span>
              </ProgressRing>
            </div>

            <ProgressBar
              :value="stepsPercent"
              :height="8"
              color="#9BD3B4"
              aria-label="Steps goal progress"
              style="margin-top: 14px"
            />

            <div class="water-actions" style="margin-top: 12px">
              <template v-if="phoneSteps.enabled">
                <button type="button" class="btn btn-soft btn-sm" :disabled="phoneSteps.busy" @click="turnOffPhoneSteps">
                  <Smartphone :size="15" /> Turn off
                </button>
                <button type="button" class="btn btn-primary btn-sm grow" :disabled="phoneSteps.busy" @click="syncPhoneNow">
                  <RefreshCw :size="15" :class="{ spin: phoneSteps.busy }" /> Sync now
                </button>
              </template>
              <template v-else>
                <button type="button" class="btn btn-soft btn-sm" :disabled="!day.steps" @click="removeSteps">
                  <Minus :size="15" /> Clear
                </button>
                <button type="button" class="btn btn-primary btn-sm grow" @click="openStepsSheet">
                  <Plus :size="15" /> Log steps
                </button>
              </template>
            </div>

            <div v-if="phoneSteps.supported && !phoneSteps.enabled" class="steps-phone">
              <button type="button" class="btn btn-soft btn-sm" :disabled="phoneSteps.busy" @click="enablePhoneSteps">
                <Smartphone :size="14" /> Use phone steps
              </button>
              <span class="tiny">From Apple Health or Health Connect</span>
            </div>
            <p v-else-if="phoneSteps.enabled" class="tiny steps-phone">
              Synced from your phone's health data.
            </p>
          </ClayCard>

          <!-- Sleep -->
          <ClayCard padding="md">
            <div class="wellness-head">
              <span class="wellness-icon" style="background: var(--lavender); color: var(--tone-ink)">
                <Bed :size="21" />
              </span>
              <div class="grow">
                <p class="wellness-title">Sleep</p>
                <p class="wellness-sub">{{ sleepSummaryLabel }}</p>
              </div>
              <button type="button" class="btn btn-soft btn-sm" @click="openSleepSheet()">
                {{ day.sleep ? 'Add' : 'Log' }}
              </button>
            </div>

            <div v-if="day.sleep" class="sleep-summary">
              <div>
                <p class="sleep-number">{{ formatDuration(day.sleep.duration_minutes) }}</p>
                <p class="tiny">
                  of a {{ day.sleepGoal }}h goal{{ day.sleep.entries.length > 1 ? ` · ${day.sleep.entries.length} entries` : '' }}
                </p>
              </div>
              <div class="quality-stars" :aria-label="`Average sleep quality ${day.sleep.quality} of 5`">
                <Star
                  v-for="index in 5"
                  :key="index"
                  :size="17"
                  :fill="index <= Number(day.sleep.quality) ? 'currentColor' : 'none'"
                />
              </div>
            </div>
            <ul v-if="day.sleep?.entries?.length" class="sleep-entries">
              <li v-for="entry in day.sleep.entries" :key="entry.id" class="sleep-entry">
                <div class="grow">
                  <p class="strong" style="font-size: 0.86rem">
                    {{ entry.bedtime }} → {{ entry.wake_time }}
                    <span class="tiny">· {{ formatDuration(entry.duration_minutes) }}</span>
                  </p>
                  <div class="quality-stars" :aria-label="`Sleep quality ${entry.quality} of 5`">
                    <Star
                      v-for="index in 5"
                      :key="index"
                      :size="12"
                      :fill="index <= Number(entry.quality) ? 'currentColor' : 'none'"
                    />
                  </div>
                  <p v-if="entry.note" class="tiny" style="margin-top: 3px">{{ entry.note }}</p>
                </div>
                <div class="sleep-entry-actions">
                  <button type="button" class="btn btn-soft btn-sm" @click="openSleepSheet(entry)">Edit</button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    :aria-label="`Delete sleep ${entry.bedtime} to ${entry.wake_time}`"
                    @click="removeSleepEntry(entry.id)"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </li>
            </ul>
            <p v-else class="tiny" style="margin-top: 10px">
              A regular bedtime and wake time helps your body find its rhythm. You can log naps as extra entries.
            </p>
          </ClayCard>

          <!-- Meditation + breathing -->
          <div class="wellness-grid">
            <ClayCard padding="md">
              <span class="wellness-icon" style="background: var(--butter); color: var(--tone-ink)">
                <Brain :size="20" />
              </span>
              <p class="wellness-title" style="margin-top: 9px">Meditation</p>
              <p class="wellness-sub">{{ day.log?.meditation_minutes || 0 }} of {{ day.meditationGoal }} min</p>
              <ProgressBar :value="meditationPercent" :height="7" color="#E9CE7A" aria-label="Meditation goal progress" style="margin-top: 8px" />
              <div class="mini-actions">
                <button type="button" class="chip" @click="addMeditation(5)">+5</button>
                <button type="button" class="chip" @click="addMeditation(10)">+10</button>
                <button type="button" class="chip" @click="openMeditationSheet">Custom</button>
              </div>
            </ClayCard>

            <ClayCard padding="md">
              <span class="wellness-icon" style="background: var(--mint); color: var(--tone-ink)">
                <Wind :size="20" />
              </span>
              <p class="wellness-title" style="margin-top: 9px">Breathing</p>
              <p class="wellness-sub">{{ day.log?.breathing_sessions || 0 }} of {{ day.breathingGoal }} sessions</p>
              <ProgressBar :value="breathingPercent" :height="7" color="#9BD3B4" aria-label="Breathing goal progress" style="margin-top: 8px" />
              <div class="mini-actions">
                <button type="button" class="btn btn-soft btn-sm" style="flex: 1" @click="logBreathing">
                  <Wind :size="14" /> Log session
                </button>
              </div>
            </ClayCard>
          </div>
        </template>

        <!-- Cycle -->
        <template v-else-if="tab === 'cycle'">
          <ClayCard tone="rose" padding="lg" class="cycle-hero">
            <span class="hero-blob" aria-hidden="true"></span>
            <p class="eyebrow">Cycle</p>
            <h2 class="hero-heading">{{ cycleStatus.headline }}</h2>
            <p class="hero-sub">{{ cycleStatus.detail }}</p>

            <div class="cycle-hero-stats">
              <div class="hero-stat">
                <strong>{{ cycleOverview.cycleLength }}</strong>
                <span>day cycle</span>
              </div>
              <div class="hero-stat">
                <strong>{{ cycleOverview.periodLength }}</strong>
                <span>day period</span>
              </div>
              <div class="hero-stat">
                <strong>{{ cycleOverview.loggedCycles }}</strong>
                <span>{{ cycleOverview.loggedCycles === 1 ? 'cycle logged' : 'cycles logged' }}</span>
              </div>
            </div>

            <div class="cycle-hero-actions">
              <button type="button" class="btn btn-soft btn-sm" @click="logFlowToday">
                <Droplet :size="14" /> Log today
              </button>
              <button type="button" class="btn btn-soft btn-sm" @click="openCycleSettings">
                <Settings2 :size="14" /> Settings
              </button>
            </div>
            <p v-if="!cycleOverview.episodes.length" class="cycle-hint">
              Tap a day on the calendar and choose “Had flow” to start tracking. Cycle length is set to your defaults until you log a few periods.
            </p>
            <p v-else-if="!hasAveragedCycle" class="cycle-hint">
              Log a second period and Dawn will start estimating your next cycle from your own dates.
            </p>
          </ClayCard>

          <ClayCard padding="md">
            <div class="section-head" style="margin: 0 0 4px">
              <h2 class="section-title">Cycle calendar</h2>
              <button type="button" class="text-link" @click="goCycleCalendarToday">Today</button>
            </div>
            <CycleCalendar
              ref="cycleCalendarRef"
              v-model:model-month="calendarMonth"
              :selected-date="cycleSelectedDate"
              :logs-by-date="cycleOverview.logsByDate"
              :predictions="cycleOverview.predictions"
              @select="openCycleDaySheet"
            />
            <div class="cycle-legend-sub">
              <span><i class="legend-dot legend-light"></i> Light</span>
              <span><i class="legend-dot legend-medium"></i> Medium</span>
              <span><i class="legend-dot legend-heavy"></i> Heavy</span>
              <span><i class="legend-dot legend-symptom"></i> Symptoms</span>
              <span><i class="legend-dot legend-noflow"></i> No flow logged</span>
              <span><i class="legend-dot legend-predicted"></i> Predicted</span>
            </div>
            <p class="cycle-disclaimer">
              <Info :size="15" style="flex-shrink: 0; margin-top: 1px" />
              <span>Estimates only, based on your logs. Not medical advice or contraception.</span>
            </p>
          </ClayCard>

          <ClayCard padding="md">
            <div class="section-head" style="margin: 0 0 8px">
              <h2 class="section-title">Recent periods</h2>
              <span class="tiny">{{ cycleOverview.episodes.length }} logged</span>
            </div>
            <div v-if="!recentPeriods.length" class="tiny">No periods logged yet.</div>
            <div v-else class="cycle-list">
              <div v-for="period in recentPeriods" :key="period.start" class="cycle-row">
                <div class="grow">
                  <p class="cycle-row__title">{{ formatPeriodRange(period) }}</p>
                </div>
                <span class="cycle-badge">{{ periodLengthLabel(period) }}</span>
              </div>
            </div>
          </ClayCard>

          <ClayCard padding="md">
            <div class="section-head" style="margin: 0 0 8px">
              <h2 class="section-title">Symptoms</h2>
              <span class="tiny">Period days</span>
            </div>
            <div v-if="!recentSymptoms.length" class="tiny">No symptoms logged yet.</div>
            <div v-else class="symptom-summary">
              <div v-for="item in recentSymptoms" :key="item.value" class="symptom-bar">
                <span class="symptom-bar__label">{{ item.label }}</span>
                <span class="symptom-bar__track" aria-hidden="true">
                  <span class="symptom-bar__fill" :style="{ width: `${item.percent}%` }"></span>
                </span>
                <span class="symptom-bar__count">{{ item.count }}</span>
              </div>
            </div>
          </ClayCard>
        </template>

        <!-- Trends -->
        <template v-else-if="tab === 'trends'">
          <ClayCard padding="md">
            <div class="section-head" style="margin: 0 0 6px">
              <h2 class="section-title">Water · last 14 days</h2>
              <span class="tiny">{{ trend?.totals.waterMetDays || 0 }} goal days</span>
            </div>
            <ClayChart
              v-if="waterChartData"
              type="bar"
              :data="waterChartData"
              :height="190"
              aria-label="Water cups over the last fourteen days"
            />
          </ClayCard>

          <ClayCard padding="md">
            <div class="section-head" style="margin: 0 0 6px">
              <h2 class="section-title">Steps · last 14 days</h2>
              <span class="tiny">{{ trend?.totals.stepsMetDays || 0 }} goal days</span>
            </div>
            <ClayChart
              v-if="stepsChartData"
              type="bar"
              :data="stepsChartData"
              :height="190"
              aria-label="Steps over the last fourteen days"
            />
          </ClayCard>

          <div class="stat-grid">
            <StatTile label="Avg steps" :value="avgStepsLabel" :icon="Footprints" icon-bg="var(--mint)" :hint="avgStepsKmLabel" />
            <StatTile label="Step goal days" :value="trend?.totals.stepsMetDays || 0" :icon="Target" icon-bg="var(--mint)" :hint="`of ${trend?.days.length || 14} days`" />
            <StatTile label="Avg sleep" :value="avgSleepLabel" :icon="Bed" icon-bg="var(--lavender)" />
            <StatTile label="Water goal days" :value="trend?.totals.waterMetDays || 0" :icon="Droplets" icon-bg="var(--sky)" :hint="`of ${trend?.days.length || 14} days`" />
            <StatTile label="Mindful minutes" :value="trend?.totals.meditationMinutes || 0" :icon="Brain" icon-bg="var(--butter)" />
            <StatTile label="Breathing sessions" :value="trend?.totals.breathingSessions || 0" :icon="Wind" icon-bg="var(--mint)" />
          </div>

          <ClayCard padding="md">
            <h2 class="section-title" style="margin-bottom: 10px">Recent days</h2>
            <div class="trend-list">
              <div v-for="row in recentDays" :key="row.date" class="trend-row">
                <span class="trend-date">
                  <strong>{{ shortWeekday(row.date) }}</strong>
                  <small>{{ formatShortDate(row.date) }}</small>
                </span>
                <span class="trend-metric" :class="{ 'is-met': row.waterMet }">
                  <Droplets :size="13" /> {{ row.cups }}/{{ row.waterGoal }}
                </span>
                <span class="trend-metric" :class="{ 'is-met': row.stepsMet }">
                  <Footprints :size="13" /> {{ compactSteps(row.steps) }}
                </span>
                <span class="trend-metric" :class="{ 'is-met': row.sleepMet }">
                  <Bed :size="13" /> {{ row.sleepMinutes ? formatDuration(row.sleepMinutes) : '—' }}
                </span>
                <span class="trend-metric" :class="{ 'is-met': row.meditationMinutes >= day.meditationGoal }">
                  <Brain :size="13" /> {{ row.meditationMinutes }}m
                </span>
              </div>
            </div>
          </ClayCard>
        </template>

        <!-- Goals -->
        <template v-else>
          <ClayCard padding="md">
            <h2 class="section-title" style="margin-bottom: 4px">Daily wellness goals</h2>
            <p class="tiny" style="margin-bottom: 12px">These targets apply to every new day.</p>

            <form id="wellness-goals-form" novalidate @submit.prevent="saveGoals">
              <div class="field-row">
                <label class="field">
                  <span class="field-label">Water (cups)</span>
                  <input v-model.number="goalsForm.water_goal" class="field-input" type="number" min="1" max="30" inputmode="numeric" />
                </label>
                <label class="field">
                  <span class="field-label">Sleep (hours)</span>
                  <input v-model.number="goalsForm.sleep_goal" class="field-input" type="number" min="3" max="16" step="0.5" inputmode="decimal" />
                </label>
              </div>
              <div class="field-row">
                <label class="field">
                  <span class="field-label">Meditation (min)</span>
                  <input v-model.number="goalsForm.meditation_goal" class="field-input" type="number" min="1" max="240" inputmode="numeric" />
                </label>
                <label class="field">
                  <span class="field-label">Breathing sessions</span>
                  <input v-model.number="goalsForm.breathing_goal" class="field-input" type="number" min="1" max="20" inputmode="numeric" />
                </label>
              </div>
              <div class="field-row">
                <label class="field">
                  <span class="field-label">Steps (daily)</span>
                  <input v-model.number="goalsForm.steps_goal" class="field-input" type="number" min="100" max="100000" step="500" inputmode="numeric" />
                </label>
              </div>
            </form>

            <p class="form-note">
              <Target :size="16" style="flex-shrink: 0; margin-top: 1px" />
              <span>Gentle targets are easier to keep. You can adjust them whenever your season changes.</span>
            </p>

            <button type="submit" class="btn btn-primary btn-block" form="wellness-goals-form" :disabled="saving">
              <LoaderCircle v-if="saving" :size="17" class="spin" />
              Save daily goals
            </button>
          </ClayCard>
        </template>
      </template>
    </div>

    <!-- Sleep sheet -->
    <ClaySheet v-model="sleepOpen" :title="sleepForm.id ? 'Edit sleep' : 'Log sleep'" :subtitle="formatLongDate(selectedDate)">
      <form id="sleep-form" novalidate @submit.prevent="saveSleep">
        <div class="field-row">
          <label class="field">
            <span class="field-label">Bedtime</span>
            <input v-model="sleepForm.bedtime" class="field-input" type="time" />
          </label>
          <label class="field">
            <span class="field-label">Wake time</span>
            <input v-model="sleepForm.wake_time" class="field-input" type="time" />
          </label>
        </div>

        <div class="field">
          <span class="field-label">Sleep quality</span>
          <div class="quality-picker" role="group" aria-label="Sleep quality">
            <button
              v-for="index in 5"
              :key="index"
              type="button"
              class="quality-btn"
              :class="{ 'is-active': index <= sleepForm.quality }"
              :aria-label="`${index} out of 5`"
              :aria-pressed="index <= sleepForm.quality"
              @click="sleepForm.quality = index"
            >
              <Star :size="24" :fill="index <= sleepForm.quality ? 'currentColor' : 'none'" />
            </button>
          </div>
        </div>

        <label class="field">
          <span class="field-label">Note (optional)</span>
          <input v-model.trim="sleepForm.note" class="field-input" type="text" maxlength="140" placeholder="How did you rest?" />
        </label>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="sleepOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="sleep-form" :disabled="saving">Save sleep</button>
      </template>
    </ClaySheet>

    <!-- Meditation sheet -->
    <ClaySheet v-model="meditationOpen" title="Log meditation" subtitle="Even a few quiet minutes count.">
      <form id="meditation-form" novalidate @submit.prevent="saveMeditation">
        <label class="field">
          <span class="field-label">Minutes</span>
          <input v-model.number="meditationForm.minutes" class="field-input" type="number" min="1" max="240" inputmode="numeric" />
        </label>
        <div class="wrap" style="gap: 8px">
          <button v-for="value in [5, 10, 15, 20, 30]" :key="value" type="button" class="chip" @click="meditationForm.minutes = value">
            {{ value }} min
          </button>
        </div>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="meditationOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="meditation-form" :disabled="saving">Save session</button>
      </template>
    </ClaySheet>

    <!-- Steps sheet -->
    <ClaySheet v-model="stepsOpen" title="Log steps" :subtitle="formatLongDate(selectedDate)">
      <form id="steps-form" novalidate @submit.prevent="saveStepsForm">
        <label class="field">
          <span class="field-label">Steps for the day</span>
          <input v-model.number="stepsForm.steps" class="field-input" type="number" min="0" max="200000" inputmode="numeric" />
        </label>
        <p class="tiny" style="margin: -6px 0 10px 4px">≈ {{ stepsKmLabel(stepsForm.steps) }}</p>
        <div class="wrap" style="gap: 8px">
          <button
            v-for="value in STEP_ADD_OPTIONS"
            :key="value"
            type="button"
            class="chip"
            @click="stepsForm.steps = Number(stepsForm.steps || 0) + value"
          >
            +{{ number(value) }}
          </button>
        </div>
        <p class="form-note" style="margin-top: 14px">
          <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>
            1 km is about {{ number(STEPS_PER_KM) }} steps. Tap a chip to add to today's total.
            <template v-if="!phoneSteps.supported">
              Phone step counting works in the Dawn Planner phone app only.
            </template>
          </span>
        </p>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="stepsOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="steps-form" :disabled="saving">Save steps</button>
      </template>
    </ClaySheet>

    <!-- Cycle day sheet -->
    <ClaySheet v-model="cycleDayOpen" title="Log cycle day" :subtitle="cycleDaySubtitle">
      <form id="cycle-day-form" novalidate @submit.prevent="saveCycleDay">
        <div class="field">
          <span class="field-label">Flow</span>
          <div class="flow-choice" role="group" aria-label="Menstrual flow">
            <button
              type="button"
              class="flow-btn"
              :class="{ 'is-active': cycleDayForm.hasFlow === false }"
              :aria-pressed="cycleDayForm.hasFlow === false"
              @click="setFlowChoice(false)"
            >
              No flow
            </button>
            <button
              type="button"
              class="flow-btn"
              :class="{ 'is-active': cycleDayForm.hasFlow === true }"
              :aria-pressed="cycleDayForm.hasFlow === true"
              @click="setFlowChoice(true)"
            >
              Had flow
            </button>
          </div>
        </div>

        <div v-if="cycleDayForm.hasFlow" class="field">
          <span class="field-label">How heavy?</span>
          <div class="chip-row" style="padding-bottom: 2px">
            <button
              v-for="option in CYCLE_FLOW_OPTIONS"
              :key="option.value"
              type="button"
              class="chip"
              :class="{ 'chip--active': cycleDayForm.grade === option.value }"
              :aria-pressed="cycleDayForm.grade === option.value"
              @click="cycleDayForm.grade = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <div class="field">
          <span class="field-label">Symptoms</span>
          <div class="symptom-toggle-grid" role="group" aria-label="Period symptoms">
            <button
              v-for="symptom in PERIOD_SYMPTOMS"
              :key="symptom.value"
              type="button"
              class="symptom-toggle"
              :class="{ 'is-active': cycleDayForm.symptoms.includes(symptom.value) }"
              :aria-pressed="cycleDayForm.symptoms.includes(symptom.value)"
              @click="toggleSymptom(symptom.value)"
            >
              {{ symptom.label }}
            </button>
          </div>
        </div>

        <label class="field">
          <span class="field-label">Note (optional)</span>
          <input v-model.trim="cycleDayForm.note" class="field-input" type="text" maxlength="140" placeholder="Anything you want to remember?" />
        </label>

        <button
          v-if="cycleDayLog"
          type="button"
          class="btn btn-ghost btn-block"
          :disabled="saving"
          @click="clearCycleDayEntry"
        >
          <Trash2 :size="15" /> Clear this day
        </button>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="cycleDayOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="cycle-day-form" :disabled="saving">Save day</button>
      </template>
    </ClaySheet>

    <!-- Cycle settings sheet -->
    <ClaySheet v-model="cycleSettingsOpen" title="Cycle settings" subtitle="Used for predictions until you log a few periods.">
      <form id="cycle-settings-form" novalidate @submit.prevent="saveCycleSettingsForm">
        <div class="field-row">
          <label class="field">
            <span class="field-label">Average cycle (days)</span>
            <input v-model.number="cycleSettingsForm.cycle_length" class="field-input" type="number" min="15" max="60" inputmode="numeric" />
          </label>
          <label class="field">
            <span class="field-label">Period length (days)</span>
            <input v-model.number="cycleSettingsForm.period_length" class="field-input" type="number" min="1" max="14" inputmode="numeric" />
          </label>
        </div>
        <p class="form-note">
          <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>Once you log two or more periods, Dawn averages your own dates instead. Estimates only — not medical advice or contraception.</span>
        </p>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="cycleSettingsOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="cycle-settings-form" :disabled="saving">Save settings</button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import {
  ChevronLeft, ChevronRight, Droplets, Footprints, Bed, Brain, Wind, Plus, Minus, GlassWater, Star,
  Target, LoaderCircle, Droplet, Settings2, Info, Trash2, Smartphone, RefreshCw, Dumbbell, Utensils, Apple, Pill,
  Sparkles
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ProgressRing from 'src/components/ProgressRing.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import StatTile from 'src/components/StatTile.vue'
import ClayChart from 'src/components/ClayChart.vue'
import CycleCalendar from 'src/components/CycleCalendar.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useFormat } from 'src/composables/useFormat'
import {
  WATER_CUP_ML, STEPS_PER_KM, CYCLE_FLOW_OPTIONS, PERIOD_SYMPTOMS, CYCLE_SYMPTOM_MAP, DEFAULT_CYCLE_SETTINGS
} from 'src/utils/constants'
import { formatStepsKm } from 'src/utils/steps'
import { addDays, diffDays, monthKey, todayISO } from 'src/utils/dates'
import {
  getWellnessDay, addWaterCup, removeLastWaterCup, saveSteps, clearSteps, saveSleepLog, deleteSleepLog, logMeditation,
  logBreathingSession, getWellnessTrend, getWellnessGoals, saveWellnessGoals
} from 'src/services/WellnessService'
import {
  getCycleOverview, getCycleDay, saveCycleDay as saveCycleDayEntry, clearCycleDay,
  saveCycleSettings, formatCycleLogSummary
} from 'src/services/CycleService'
import {
  phoneStepsSupported, isPhoneStepsEnabled, setPhoneStepsEnabled, getPhoneStepsStatus, syncPhoneSteps
} from 'src/services/HealthStepsService'
import { getWellnessDashboard } from 'src/services/WellnessOverviewService'

const ui = useUiStore()
const settings = useSettingsStore()
const { number, formatShortDate, formatShortWeekday, formatLongDate, formatDuration } = useFormat()

const isFemale = computed(() => settings.sex === 'female')

const tabOptions = computed(() => [
  { value: 'overview', label: 'Overview' },
  { value: 'today', label: 'Today' },
  ...(isFemale.value ? [{ value: 'cycle', label: 'Cycle' }] : []),
  { value: 'trends', label: 'Trends' },
  { value: 'goals', label: 'Goals' }
])

const tab = ref('overview')
const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const selectedDate = ref(todayISO())
const STEP_ADD_OPTIONS = [500, 1000, 2500]

const day = ref({
  cups: 0,
  waterMl: 0,
  steps: 0,
  stepsKm: 0,
  waterGoal: 8,
  sleepGoal: 8,
  meditationGoal: 10,
  breathingGoal: 1,
  stepsGoal: 8000,
  log: null,
  sleep: null,
  sleepLogs: []
})
const trend = ref(null)
const wellnessDashboard = ref(null)
const wellnessGoals = ref({ water_goal: 8, sleep_goal: 8, meditation_goal: 10, breathing_goal: 1, steps_goal: 8000 })

const sleepOpen = ref(false)
const sleepForm = reactive({ id: null, bedtime: '22:30', wake_time: '06:30', quality: 3, note: '' })

const stepsOpen = ref(false)
const stepsForm = reactive({ steps: 0 })
const phoneSteps = reactive({ supported: false, enabled: false, available: false, busy: false, message: '' })

const meditationOpen = ref(false)
const meditationForm = reactive({ minutes: 10 })

const goalsForm = reactive({ water_goal: 8, sleep_goal: 8, meditation_goal: 10, breathing_goal: 1, steps_goal: 8000 })

const emptyCycleOverview = {
  episodes: [],
  logsByDate: new Map(),
  cycleLength: DEFAULT_CYCLE_SETTINGS.cycle_length,
  periodLength: DEFAULT_CYCLE_SETTINGS.period_length,
  lastEpisode: null,
  isOnPeriod: false,
  nextStart: null,
  predictions: [],
  loggedCycles: 0,
  settings: { ...DEFAULT_CYCLE_SETTINGS }
}
const cycleOverview = ref({ ...emptyCycleOverview })
const calendarMonth = ref(monthKey(todayISO()))
const cycleSelectedDate = ref(todayISO())
const cycleCalendarRef = ref(null)
const cycleDayOpen = ref(false)
const cycleDayLog = ref(null)
const cycleDayForm = reactive({ hasFlow: true, grade: 'medium', symptoms: [], note: '' })
const cycleSettingsOpen = ref(false)
const cycleSettingsForm = reactive({ ...DEFAULT_CYCLE_SETTINGS })

const isToday = computed(() => selectedDate.value === todayISO())

const waterPercent = computed(() => {
  const goal = Number(day.value.waterGoal) || 8
  return Math.min(100, Math.round((Number(day.value.cups) || 0) / goal * 100))
})

const stepsPercent = computed(() => {
  const goal = Number(day.value.stepsGoal) || 8000
  return Math.min(100, Math.round((Number(day.value.steps) || 0) / goal * 100))
})

const meditationPercent = computed(() => {
  const goal = Number(day.value.meditationGoal) || 10
  return Math.min(100, Math.round((Number(day.value.log?.meditation_minutes) || 0) / goal * 100))
})

const breathingPercent = computed(() => {
  const goal = Number(day.value.breathingGoal) || 1
  return Math.min(100, Math.round((Number(day.value.log?.breathing_sessions) || 0) / goal * 100))
})

const sleepPercent = computed(() => {
  if (!day.value.sleep) return 0
  const goalMinutes = (Number(day.value.sleepGoal) || 8) * 60
  return Math.min(100, Math.round((Number(day.value.sleep.duration_minutes) || 0) / goalMinutes * 100))
})

const score = computed(() => {
  return Math.round((waterPercent.value + stepsPercent.value + sleepPercent.value + meditationPercent.value + breathingPercent.value) / 5)
})

const completedHabits = computed(() => {
  return [waterPercent.value, stepsPercent.value, sleepPercent.value, meditationPercent.value, breathingPercent.value]
    .filter(value => value >= 100).length
})

const scoreMessage = computed(() => {
  if (score.value >= 100) return 'Beautifully balanced'
  if (score.value >= 60) return 'A caring day'
  if (score.value > 0) return 'Small kindnesses add up'
  return 'Start with one glass of water'
})

const sleepHoursLabel = computed(() => {
  if (!day.value.sleep) return '—'
  return formatDuration(day.value.sleep.duration_minutes)
})

const sleepSummaryLabel = computed(() => {
  const entries = day.value.sleep?.entries || []
  if (!entries.length) return 'No sleep logged yet'
  if (entries.length === 1) return `${entries[0].bedtime} → ${entries[0].wake_time}`
  return `${entries.length} entries · ${formatDuration(day.value.sleep.duration_minutes)} total`
})

const avgSleepLabel = computed(() => {
  const minutes = Number(trend.value?.totals.avgSleepMinutes) || 0
  return minutes ? formatDuration(minutes) : '—'
})

const waterChartData = computed(() => {
  if (!trend.value?.days?.length) return null
  return {
    labels: trend.value.days.map(row => shortWeekday(row.date)),
    datasets: [
      {
        label: 'Cups',
        data: trend.value.days.map(row => row.cups),
        backgroundColor: '#C9E1FA',
        borderRadius: 8,
        maxBarThickness: 18
      }
    ]
  }
})

const stepsChartData = computed(() => {
  if (!trend.value?.days?.length) return null
  return {
    labels: trend.value.days.map(row => shortWeekday(row.date)),
    datasets: [
      {
        label: 'Steps',
        data: trend.value.days.map(row => row.steps),
        backgroundColor: '#C9EBD9',
        borderRadius: 8,
        maxBarThickness: 18
      }
    ]
  }
})

const avgStepsLabel = computed(() => number(Number(trend.value?.totals.avgSteps) || 0))
const avgStepsKmLabel = computed(() => stepsKmLabel(Number(trend.value?.totals.avgSteps) || 0))

function stepsKmLabel(steps) {
  const value = Number(steps) || 0
  return value > 0 ? formatStepsKm(value, 2) : '0 km'
}

function compactSteps(steps) {
  const value = Number(steps) || 0
  if (!value) return '—'
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`
  return String(value)
}

const recentDays = computed(() => [...(trend.value?.days || [])].reverse().slice(0, 7))

function shortWeekday(iso) {
  return formatShortWeekday(iso)
}

function shiftDay(amount) {
  selectedDate.value = addDays(selectedDate.value, amount)
}

function goToday() {
  selectedDate.value = todayISO()
}

const cycleStatus = computed(() => {
  const overview = cycleOverview.value
  const today = todayISO()
  if (overview.isOnPeriod && overview.lastEpisode) {
    return {
      headline: `Period · day ${diffDays(overview.lastEpisode.start, today) + 1}`,
      detail: `Started ${formatShortDate(overview.lastEpisode.start)}`
    }
  }
  if (overview.nextStart) {
    const inDays = diffDays(today, overview.nextStart)
    const isLate = diffDays(overview.nextStart, today)
    if (inDays > 1) {
      return { headline: `Next period in ${inDays} days`, detail: `Estimated ${formatLongDate(overview.nextStart, false)}` }
    }
    if (inDays === 1) return { headline: 'Next period tomorrow', detail: `Estimated ${formatLongDate(overview.nextStart, false)}` }
    if (inDays === 0) return { headline: 'Period expected today', detail: 'This is only an estimate.' }
    if (isLate > 0 && isLate <= 10) return { headline: `${isLate} ${isLate === 1 ? 'day' : 'days'} past expected`, detail: 'Cycles vary. Keep logging to refine estimates.' }
    return { headline: 'No period logged recently', detail: 'Tap a calendar day to log flow.' }
  }
  if (!overview.episodes.length) {
    return { headline: 'Start tracking your cycle', detail: 'Log the first day of your period on the calendar.' }
  }
  return { headline: 'Cycle rhythm', detail: `Average ${overview.cycleLength}-day cycle` }
})

const hasAveragedCycle = computed(() => cycleOverview.value.loggedCycles >= 1)

const recentPeriods = computed(() => {
  const episodes = cycleOverview.value.episodes || []
  return [...episodes].reverse().slice(0, 4)
})

const recentSymptoms = computed(() => {
  const counts = new Map()
  for (const log of cycleOverview.value.logsByDate?.values() || []) {
    if (log?.flow && log.flow !== 'none') {
      for (const value of log.symptoms || []) counts.set(value, (counts.get(value) || 0) + 1)
    }
  }
  if (!counts.size) return []
  const max = Math.max(...counts.values())
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([value, count]) => ({
      value,
      label: CYCLE_SYMPTOM_MAP[value]?.label || value,
      count,
      percent: Math.round((count / max) * 100)
    }))
})

function openSleepSheet(entry = null) {
  Object.assign(sleepForm, {
    id: entry?.id ?? null,
    bedtime: entry?.bedtime || '22:30',
    wake_time: entry?.wake_time || '06:30',
    quality: Number(entry?.quality) || 3,
    note: entry?.note || ''
  })
  sleepOpen.value = true
}

async function addWater() {
  try {
    await addWaterCup(selectedDate.value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not add water.', 'error')
  }
}

async function removeWater() {
  try {
    await removeLastWaterCup(selectedDate.value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not remove water.', 'error')
  }
}

function openStepsSheet() {
  stepsForm.steps = Number(day.value.steps) || 0
  stepsOpen.value = true
}

async function saveStepsForm() {
  if (saving.value) return
  saving.value = true
  try {
    await saveSteps(stepsForm.steps, selectedDate.value)
    stepsOpen.value = false
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not save steps.', 'error')
  } finally {
    saving.value = false
  }
}

async function removeSteps() {
  try {
    await clearSteps(selectedDate.value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not clear steps.', 'error')
  }
}

async function loadPhoneStepsState() {
  phoneSteps.supported = phoneStepsSupported()
  if (!phoneSteps.supported) return
  phoneSteps.enabled = await isPhoneStepsEnabled()
  const status = await getPhoneStepsStatus()
  phoneSteps.available = status.available
  phoneSteps.message = status.message
}

async function disablePhoneSteps(message = '') {
  phoneSteps.enabled = false
  await setPhoneStepsEnabled(false)
  if (message) ui.notify(message, 'error', 3400)
}

async function enablePhoneSteps() {
  if (phoneSteps.busy) return
  phoneSteps.busy = true
  try {
    const status = await getPhoneStepsStatus()
    phoneSteps.available = status.available
    phoneSteps.message = status.message
    if (!status.available) {
      ui.notify(status.message || 'Health data is not available on this device.', 'error', 3400)
      return
    }
    const result = await syncPhoneSteps({ request: true })
    if (!result.ok) {
      ui.notify(result.message || 'Could not connect phone steps.', 'error', 3400)
      return
    }
    phoneSteps.enabled = true
    await setPhoneStepsEnabled(true)
    ui.notify('Phone steps are on', 'success')
  } finally {
    phoneSteps.busy = false
  }
}

async function turnOffPhoneSteps() {
  if (phoneSteps.busy) return
  phoneSteps.enabled = false
  await setPhoneStepsEnabled(false)
  ui.notify('Phone steps are off', 'info')
}

async function syncPhoneNow() {
  if (phoneSteps.busy) return
  phoneSteps.busy = true
  try {
    const result = await syncPhoneSteps()
    if (!result.ok) {
      if (result.reason === 'permission') {
        await disablePhoneSteps(result.message)
      } else {
        ui.notify(result.message || 'Could not read phone steps.', 'error', 3400)
      }
      return
    }
    ui.notify(result.changed ? `Phone steps updated · ${number(result.steps)}` : 'Steps are up to date', 'success')
  } finally {
    phoneSteps.busy = false
  }
}

async function syncPhoneStepsIfOn() {
  if (!phoneSteps.enabled || !isToday.value || phoneSteps.busy) return
  phoneSteps.busy = true
  try {
    const result = await syncPhoneSteps()
    if (!result.ok && result.reason === 'permission') {
      await disablePhoneSteps(result.message)
    }
  } finally {
    phoneSteps.busy = false
  }
}

async function saveSleep() {
  if (saving.value) return
  saving.value = true
  try {
    await saveSleepLog(selectedDate.value, sleepForm)
    sleepOpen.value = false
    sleepForm.id = null
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not save sleep.', 'error')
  } finally {
    saving.value = false
  }
}

async function removeSleepEntry(id) {
  try {
    await deleteSleepLog(id)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not remove sleep.', 'error')
  }
}

async function addMeditation(minutes) {
  try {
    await logMeditation(minutes, selectedDate.value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not log meditation.', 'error')
  }
}

function openMeditationSheet() {
  meditationForm.minutes = 10
  meditationOpen.value = true
}

async function saveMeditation() {
  if (saving.value) return
  saving.value = true
  try {
    await logMeditation(meditationForm.minutes, selectedDate.value)
    meditationOpen.value = false
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not log meditation.', 'error')
  } finally {
    saving.value = false
  }
}

async function logBreathing() {
  try {
    await logBreathingSession(selectedDate.value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not log breathing.', 'error')
  }
}

async function saveGoals() {
  if (saving.value) return
  saving.value = true
  try {
    wellnessGoals.value = await saveWellnessGoals(goalsForm)
    Object.assign(goalsForm, wellnessGoals.value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not save wellness goals.', 'error')
  } finally {
    saving.value = false
  }
}

async function openCycleDaySheet(iso) {
  cycleSelectedDate.value = iso
  try {
    const log = await getCycleDay(iso)
    cycleDayLog.value = log
    Object.assign(cycleDayForm, {
      hasFlow: log ? log.flow !== 'none' : true,
      grade: log && log.flow !== 'none' ? log.flow : 'medium',
      symptoms: Array.isArray(log?.symptoms) ? [...log.symptoms] : [],
      note: log?.note || ''
    })
    cycleDayOpen.value = true
  } catch (err) {
    ui.notify(err?.message || 'Could not open that day.', 'error')
  }
}

function logFlowToday() {
  openCycleDaySheet(todayISO())
}

function goCycleCalendarToday() {
  calendarMonth.value = monthKey(todayISO())
  cycleSelectedDate.value = todayISO()
  cycleCalendarRef.value?.goTo(todayISO())
}

function setFlowChoice(hasFlow) {
  cycleDayForm.hasFlow = hasFlow
}

function toggleSymptom(value) {
  const index = cycleDayForm.symptoms.indexOf(value)
  if (index >= 0) cycleDayForm.symptoms.splice(index, 1)
  else cycleDayForm.symptoms.push(value)
}

async function saveCycleDay() {
  if (saving.value) return
  saving.value = true
  try {
    await saveCycleDayEntry(cycleSelectedDate.value, {
      flow: cycleDayForm.hasFlow ? cycleDayForm.grade : 'none',
      symptoms: cycleDayForm.symptoms,
      note: cycleDayForm.note
    })
    cycleDayOpen.value = false
    ui.notify('Cycle day saved')
    await loadCycle()
  } catch (err) {
    ui.notify(err?.message || 'Could not save that day.', 'error')
  } finally {
    saving.value = false
  }
}

async function clearCycleDayEntry() {
  saving.value = true
  try {
    await clearCycleDay(cycleSelectedDate.value)
    cycleDayOpen.value = false
    cycleDayLog.value = null
    ui.notify('Cycle day cleared', 'info')
    await loadCycle()
  } catch (err) {
    ui.notify(err?.message || 'Could not clear that day.', 'error')
  } finally {
    saving.value = false
  }
}

function openCycleSettings() {
  const current = cycleOverview.value.settings || DEFAULT_CYCLE_SETTINGS
  Object.assign(cycleSettingsForm, {
    cycle_length: current.cycle_length,
    period_length: current.period_length
  })
  cycleSettingsOpen.value = true
}

async function saveCycleSettingsForm() {
  if (saving.value) return
  saving.value = true
  try {
    await saveCycleSettings(cycleSettingsForm)
    cycleSettingsOpen.value = false
    ui.notify('Cycle settings saved')
    await loadCycle()
  } catch (err) {
    ui.notify(err?.message || 'Could not save cycle settings.', 'error')
  } finally {
    saving.value = false
  }
}

const cycleDaySubtitle = computed(() => {
  const parts = [formatLongDate(cycleSelectedDate.value)]
  if (cycleDayLog.value) parts.push(formatCycleLogSummary(cycleDayLog.value))
  return parts.join(' · ')
})

function formatPeriodRange(period) {
  if (!period) return ''
  if (period.start === period.end) return formatLongDate(period.start, false)
  return `${formatShortDate(period.start)} – ${formatLongDate(period.end, false)}`
}

function periodLengthLabel(period) {
  return `${period.days} ${period.days === 1 ? 'day' : 'days'}`
}

async function loadCycle() {
  if (!isFemale.value) return
  try {
    const overview = await getCycleOverview(todayISO())
    cycleOverview.value = { ...emptyCycleOverview, ...overview }
  } catch (err) {
    ui.notify(err?.message || 'Could not load your cycle.', 'error')
  }
}

async function load() {
  loading.value = true
  try {
    const [dayData, trendData, goals, dashData] = await Promise.all([
      getWellnessDay(selectedDate.value),
      getWellnessTrend(14, selectedDate.value),
      getWellnessGoals(),
      getWellnessDashboard(selectedDate.value)
    ])
    day.value = dayData
    wellnessDashboard.value = dashData
    trend.value = trendData
    wellnessGoals.value = goals
    Object.assign(goalsForm, goals)
    loaded.value = true
    await loadCycle()
    await syncPhoneStepsIfOn()
  } catch (err) {
    ui.notify(err?.message || 'Could not load wellness data.', 'error')
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  await loadPhoneStepsState()
  await load()
})
watch(selectedDate, load)
watch(() => ui.tick, load)
watch(isFemale, value => {
  if (!value && tab.value === 'cycle') tab.value = 'today'
  if (value) loadCycle()
})
</script>

<style scoped>
.ov-grid {
  display: grid;
  gap: 10px;
}

.ov-tile {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px;
  border-radius: 22px;
  background: var(--surface);
  box-shadow: var(--shadow-clay);
  color: var(--text);
  text-decoration: none;
}

.ov-icon {
  width: 42px;
  height: 42px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.ov-snapshot {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.date-nav {
  display: flex;
  align-items: center;
  gap: 10px;
}

.date-nav__label {
  border: 0;
  background: transparent;
  color: var(--text);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  cursor: pointer;
  font: inherit;
}

.wellness-hero {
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

.hero-stats {
  position: relative;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px 8px;
  margin-top: 16px;
  padding-top: 13px;
  border-top: 1px solid rgba(169, 120, 98, 0.18);
}

.hero-stat {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.hero-stat strong {
  font-size: 1.08rem;
  font-weight: 800;
  color: var(--tone-ink);
}

.hero-stat span {
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--tone-ink-soft);
}

.wellness-head {
  display: flex;
  align-items: center;
  gap: 11px;
}

.wellness-icon {
  width: 40px;
  height: 40px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: 3px 4px 10px rgba(169, 120, 98, 0.18);
}

.wellness-title {
  font-size: 0.95rem;
  font-weight: 800;
  color: var(--text);
}

.wellness-sub {
  font-size: 0.76rem;
  font-weight: 650;
  color: var(--text-soft);
  margin-top: 1px;
}

.mini-ring-text {
  font-size: 0.62rem;
  font-weight: 800;
}

.cup-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin: 14px 0 12px;
}

.cup {
  width: 26px;
  height: 30px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--surface-muted);
  color: var(--text-faint);
  box-shadow: var(--clay-inset);
}

.cup--filled {
  background: var(--sky);
  color: var(--tone-ink);
  box-shadow: 2px 3px 7px rgba(169, 120, 98, 0.16);
}

.water-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.steps-phone {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}

.steps-phone .tiny {
  color: var(--text-faint);
}

.sleep-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
  padding-top: 11px;
  border-top: 1px solid var(--border-soft);
}

.sleep-number {
  font-size: 1.32rem;
  font-weight: 800;
  line-height: 1.15;
}

.quality-stars {
  display: flex;
  gap: 3px;
  color: #E9CE7A;
}

.sleep-entries {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
}

.sleep-entry {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.4);
}

.sleep-entry-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.wellness-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.mini-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 11px;
  flex-wrap: wrap;
}

.mini-actions .chip {
  font-size: 0.72rem;
  padding: 5px 10px;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.trend-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.trend-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  padding: 7px 0;
  border-bottom: 1px solid var(--border-soft);
}

.trend-row:last-child {
  border-bottom: 0;
}

.trend-date {
  width: 54px;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
}

.trend-date strong {
  font-size: 0.76rem;
  font-weight: 800;
}

.trend-date small {
  font-size: 0.66rem;
  color: var(--text-faint);
  font-weight: 650;
}

.trend-metric {
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-faint);
  background: var(--surface-muted);
  padding: 4px 7px;
  border-radius: 10px;
}

.trend-metric.is-met {
  color: var(--tone-ink);
  background: var(--mint);
}

.quality-picker {
  display: flex;
  gap: 6px;
  padding: 4px 0;
}

.quality-btn {
  border: 0;
  background: var(--surface-muted);
  color: var(--text-faint);
  width: 44px;
  height: 44px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: var(--clay-inset);
}

.quality-btn.is-active {
  background: var(--butter);
  color: var(--tone-ink);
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

.cycle-hero {
  position: relative;
  overflow: hidden;
}

.cycle-hero-stats {
  position: relative;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid rgba(169, 120, 98, 0.18);
}

.cycle-hero-actions {
  position: relative;
  display: flex;
  gap: 8px;
  margin-top: 14px;
}

.cycle-hero-actions .btn {
  flex: 1;
}

.cycle-hint {
  position: relative;
  margin-top: 11px;
  font-size: 0.78rem;
  font-weight: 650;
  color: var(--tone-ink-soft);
  line-height: 1.45;
}

.cycle-legend-sub {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 11px;
  margin-top: 10px;
  font-size: 0.66rem;
  font-weight: 700;
  color: var(--text-soft);
}

.cycle-legend-sub span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.legend-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
}

.legend-light {
  background: #fbe3ea;
  box-shadow: 0 0 0 1px rgba(169, 120, 98, 0.2);
}

.legend-medium {
  background: #f3b3c7;
}

.legend-heavy {
  background: #d9738f;
}

.legend-symptom {
  background: #8a6fb8;
}

.legend-noflow {
  background: transparent;
  box-shadow: inset 0 0 0 1.5px rgba(169, 120, 98, 0.55);
}

.legend-predicted {
  background: transparent;
  border: 1.5px solid var(--clay);
}

body.body--dark .legend-light {
  background: #4b3641;
}

body.body--dark .legend-medium {
  background: #a85f79;
}

body.body--dark .legend-symptom {
  background: #c4b0ea;
}

body.body--dark .legend-noflow {
  box-shadow: inset 0 0 0 1.5px rgba(225, 195, 175, 0.75);
}

.cycle-disclaimer {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin-top: 12px;
  font-size: 0.72rem;
  font-weight: 650;
  color: var(--text-faint);
  line-height: 1.4;
}

.cycle-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.cycle-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border-soft);
}

.cycle-row:last-child {
  border-bottom: 0;
}

.cycle-row__title {
  font-size: 0.84rem;
  font-weight: 800;
}

.cycle-badge {
  font-size: 0.68rem;
  font-weight: 800;
  color: var(--tone-ink);
  background: var(--rose);
  border-radius: 999px;
  padding: 4px 9px;
  white-space: nowrap;
}

.symptom-summary {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.symptom-bar {
  display: flex;
  align-items: center;
  gap: 9px;
}

.symptom-bar__label {
  width: 108px;
  flex-shrink: 0;
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--text-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.symptom-bar__track {
  flex: 1;
  height: 8px;
  border-radius: 999px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  overflow: hidden;
}

.symptom-bar__fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--rose);
}

.symptom-bar__count {
  width: 18px;
  text-align: right;
  font-size: 0.7rem;
  font-weight: 800;
  color: var(--text-faint);
}

.flow-choice {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.flow-btn {
  border: 0;
  border-radius: 14px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  color: var(--text-soft);
  font: inherit;
  font-weight: 800;
  font-size: 0.85rem;
  padding: 12px 10px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}

.flow-btn.is-active {
  background: var(--rose);
  color: var(--tone-ink);
  box-shadow: 3px 3px 8px rgba(169, 120, 98, 0.18);
}

.symptom-toggle-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}

.symptom-toggle {
  border: 0;
  border-radius: 12px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  color: var(--text-soft);
  font: inherit;
  font-weight: 700;
  font-size: 0.76rem;
  padding: 10px 8px;
  cursor: pointer;
  text-align: left;
}

.symptom-toggle.is-active {
  background: var(--lavender);
  color: var(--tone-ink);
  box-shadow: 2px 2px 6px rgba(169, 120, 98, 0.16);
}

@media (max-width: 360px) {
  .symptom-bar__label {
    width: 88px;
  }

  .symptom-toggle-grid {
    grid-template-columns: 1fr;
  }
}
</style>
