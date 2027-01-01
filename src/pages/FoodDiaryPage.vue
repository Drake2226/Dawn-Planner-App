<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Food Diary" subtitle="What you actually ate, recorded simply.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Log food" @click="openEntryForm(null, { category: 'breakfast' })">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div v-if="loading" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Loading your food diary…</p>
    </div>

    <div v-else class="stack">
      <SegmentedControl v-model="tab" :options="tabOptions" aria-label="Food diary view" />

      <!-- DIARY -->
      <template v-if="tab === 'diary'">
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
          <div class="row-between" style="margin-bottom: 8px">
            <h2 class="section-title">Daily totals</h2>
            <button type="button" class="text-link tiny" @click="openTargets">Set targets</button>
          </div>
          <div class="calorie-row">
            <div>
              <p class="stat-value">{{ calorieDisplay }}</p>
              <p class="tiny">Calories consumed<template v-if="targets.calories"> · target {{ targets.calories }} kcal</template></p>
            </div>
            <span v-if="diary.entries.length && diary.totals.unknown.calories" class="badge badge--butter">Partly unknown</span>
          </div>
          <div v-if="targets.calories" class="meter" :aria-label="`${caloriePercent}% of calorie target`"><span :style="{ width: `${caloriePercent}%` }"></span></div>
          <div class="macro-list">
            <div v-for="field in MACRO_ROWS" :key="field.key" class="macro-row">
              <div class="row-between">
                <span class="tiny strong">{{ field.label }}</span>
                <span class="tiny">{{ macroDisplay(field.key) }}<template v-if="targets[field.key]"> / {{ targets[field.key] }} {{ field.unit }}</template></span>
              </div>
              <div v-if="targets[field.key]" class="meter meter--sm"><span :style="{ width: `${macroPercent(field.key)}%` }"></span></div>
            </div>
          </div>
          <p v-if="!targets.calories && !targets.protein && !targets.carbohydrates && !targets.fat && !targets.fiber" class="tiny" style="margin-top: 6px">No personal targets set. Add your own in Set targets — Dawn Planner never guesses them.</p>
          <p v-if="diary.entries.length && (diary.totals.unknown.protein || diary.totals.unknown.carbohydrates || diary.totals.unknown.fat)" class="tiny" style="margin-top: 4px">Some nutrition values are missing. Unknown values are labeled, not estimated.</p>
        </ClayCard>

        <ClayCard v-if="diary.plannedMeals.length" padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">Planned meals for this day</h2>
          <div class="stack-sm">
            <div v-for="plan in diary.plannedMeals" :key="plan.id" class="plan-row">
              <div class="grow">
                <p class="strong">{{ plan.meal_name }}</p>
                <p class="tiny">{{ mealCategoryLabel(plan.meal_category) }}<template v-if="plan.planned_time"> · {{ plan.planned_time }}</template> · {{ plan.items.length }} {{ plan.items.length === 1 ? 'item' : 'items' }}</p>
              </div>
              <span v-if="plan.status === 'consumed' || diary.consumedPlanIds.has(Number(plan.id))" class="badge badge--mint">Consumed</span>
              <span v-else-if="plan.status === 'skipped'" class="badge">Skipped</span>
              <button v-else type="button" class="btn btn-primary btn-sm" @click="openConsume(plan)">Mark consumed…</button>
            </div>
          </div>
          <p class="tiny" style="margin-top: 6px">Planned meals do not count toward totals until you confirm what you ate.</p>
        </ClayCard>

        <ClayCard v-for="group in diary.groups" :key="group.value" padding="md">
          <div class="row-between" style="margin-bottom: 6px">
            <div>
              <h2 class="section-title">{{ group.label }}</h2>
              <p class="tiny">{{ group.entries.length }} {{ group.entries.length === 1 ? 'entry' : 'entries' }} · {{ group.entries.length && group.totals.unknown.calories ? 'Calories unknown' : `${group.totals.calories} kcal` }}</p>
            </div>
            <button type="button" class="icon-btn icon-btn--sm" :aria-label="`Add food to ${group.label}`" @click="openEntryForm(null, { category: group.value })"><Plus :size="16" /></button>
          </div>
          <div v-if="group.entries.length" class="stack-sm">
            <div v-for="entry in group.entries" :key="entry.id" class="entry-row">
              <img v-if="entry.photo_path" :src="entry.photo_path" alt="Food photo" class="entry-photo" />
              <div class="grow">
                <p class="strong">{{ entry.food_name }}</p>
                <p class="tiny">{{ entry.quantity }} × {{ entry.serving_size }} {{ entry.serving_unit }} · {{ entry.calories === null || entry.calories === undefined ? 'Calories unknown' : `${entry.calories} kcal` }}</p>
                <p class="tiny">P {{ entry.protein ?? '–' }} g · C {{ entry.carbohydrates ?? '–' }} g · F {{ entry.fat ?? '–' }} g · Fiber {{ entry.fiber ?? '–' }} g</p>
                <p v-if="entry.notes" class="tiny">{{ entry.notes }}</p>
              </div>
              <button type="button" class="icon-btn icon-btn--sm" :aria-label="`Edit ${entry.food_name}`" @click="openEntryForm(entry)"><Pencil :size="15" /></button>
              <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" :aria-label="`Delete ${entry.food_name}`" @click="askDeleteEntry(entry)"><Trash2 :size="15" /></button>
            </div>
          </div>
          <p v-else class="tiny">Nothing recorded.</p>
        </ClayCard>
      </template>

      <!-- FOODS -->
      <template v-else-if="tab === 'foods'">
        <div class="row">
          <input v-model.trim="foodTerm" class="field-input grow" type="search" placeholder="Search foods" aria-label="Search foods" @keydown.enter="loadFoods" />
          <button type="button" class="btn btn-soft btn-sm" @click="favoritesOnly = !favoritesOnly">{{ favoritesOnly ? 'Show all' : 'Favorites' }}</button>
          <button type="button" class="btn btn-primary btn-sm" @click="openFoodForm()"><Plus :size="15" /> New</button>
        </div>
        <ClayCard v-for="food in visibleFoods" :key="food.id" padding="md">
          <div class="row-between">
            <div class="grow">
              <p class="strong">{{ food.name }}<span v-if="food.brand" class="tiny"> · {{ food.brand }}</span></p>
              <p class="tiny">1 serving = {{ food.serving_size }} {{ food.serving_unit }} · {{ food.calories === null || food.calories === undefined ? 'Calories not entered' : `${food.calories} kcal` }}</p>
              <p class="tiny">P {{ food.protein ?? '–' }} g · C {{ food.carbohydrates ?? '–' }} g · F {{ food.fat ?? '–' }} g · Fiber {{ food.fiber ?? '–' }} g</p>
            </div>
            <button type="button" class="icon-btn icon-btn--sm" :aria-label="Number(food.is_favorite) ? 'Remove from favorites' : 'Add to favorites'" @click="toggleFavorite(food)">
              <Star :size="17" :fill="Number(food.is_favorite) ? 'currentColor' : 'none'" />
            </button>
          </div>
          <div class="row" style="margin-top: 8px">
            <button type="button" class="btn btn-primary btn-sm" @click="openEntryForm(null, { food })">Log</button>
            <button type="button" class="btn btn-soft btn-sm" @click="openFoodForm(food)">Edit</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="askDeleteFood(food)">Delete</button>
          </div>
        </ClayCard>
        <ClayCard v-if="!visibleFoods.length" padding="lg">
          <EmptyState :icon="Apple" title="No foods saved" text="Create a custom food with its label values, or turn on Show all. You can also log food without saving it first." action-label="New food" @action="openFoodForm()" />
        </ClayCard>
      </template>

      <!-- PROGRESS -->
      <template v-else>
        <div class="chip-row" role="group" aria-label="Analytics period">
          <button type="button" class="chip" :class="{ 'chip--active': rangeDays === 7 }" :aria-pressed="rangeDays === 7" @click="setRange(7)">Last 7 days</button>
          <button type="button" class="chip" :class="{ 'chip--active': rangeDays === 30 }" :aria-pressed="rangeDays === 30" @click="setRange(30)">Last 30 days</button>
        </div>
        <template v-if="analytics && analytics.hasData">
          <div class="stat-grid">
            <ClayCard padding="md">
              <p class="tiny">Average daily calories</p>
              <p class="stat-value">{{ analytics.avgCalories === null ? '–' : analytics.avgCalories }}</p>
              <p class="tiny">{{ analytics.avgCalories === null ? 'No known calorie values yet' : 'Days with full calorie data only' }}</p>
            </ClayCard>
            <ClayCard padding="md">
              <p class="tiny">Entries logged</p>
              <p class="stat-value">{{ analytics.totals.count }}</p>
              <p class="tiny">{{ rangeDays }} day window</p>
            </ClayCard>
          </div>
          <ClayCard padding="md">
            <h2 class="section-title" style="margin-bottom: 8px">Daily calories</h2>
            <ClayChart v-if="hasCalorieChart" type="bar" :data="calorieChart" :height="180" aria-label="Daily calories over the selected period" />
            <p v-else class="tiny">No days with known calorie values in this period.</p>
            <p class="tiny" style="margin-top: 6px">Days with missing calorie data are left blank.</p>
          </ClayCard>
          <ClayCard padding="md">
            <h2 class="section-title" style="margin-bottom: 8px">Meal distribution</h2>
            <div class="stack-sm">
              <div v-for="row in analytics.mealDistribution" :key="row.category">
                <div class="row-between">
                  <span class="tiny strong">{{ row.label }}</span>
                  <span class="tiny">{{ row.entries }} {{ row.entries === 1 ? 'entry' : 'entries' }}<template v-if="row.calories !== null"> · {{ row.calories }} kcal</template></span>
                </div>
                <div class="meter meter--sm"><span :style="{ width: `${distributionPercent(row)}%` }"></span></div>
              </div>
            </div>
          </ClayCard>
          <ClayCard padding="md">
            <h2 class="section-title" style="margin-bottom: 8px">Most logged foods</h2>
            <div v-if="analytics.topFoods.length" class="stack-sm">
              <div v-for="food in analytics.topFoods" :key="food.name" class="row-between">
                <span class="tiny">{{ food.name }}</span>
                <span class="tiny">{{ food.count }}×<template v-if="food.calories !== null"> · {{ food.calories }} kcal</template></span>
              </div>
            </div>
            <p v-else class="tiny">No food entries in this period.</p>
            <p v-if="analytics.favoriteFoods.length" class="tiny" style="margin-top: 8px">Favorites: {{ analytics.favoriteFoods.map(food => food.name).join(', ') }}</p>
          </ClayCard>
          <ClayCard padding="md">
            <h2 class="section-title" style="margin-bottom: 8px">Frequently consumed planned meals</h2>
            <div v-if="analytics.frequentMeals.length" class="chip-row wrap">
              <span v-for="meal in analytics.frequentMeals" :key="meal.name" class="badge badge--pastel">{{ meal.name }} · {{ meal.count }}×</span>
            </div>
            <p v-else class="tiny">No planned meals recorded as consumed in this period.</p>
          </ClayCard>
        </template>
        <ClayCard v-else padding="lg">
          <EmptyState :icon="Apple" title="Not enough food data yet" text="Log a few meals in your diary to unlock nutrition trends." />
        </ClayCard>
      </template>
    </div>

    <!-- Entry form -->
    <ClaySheet v-model="entryFormOpen" :title="entryForm.id ? 'Edit food entry' : 'Log food'" subtitle="Record what you actually ate.">
      <form id="entry-form" novalidate class="stack-sm" @submit.prevent="saveEntryForm">
        <p v-if="formError" class="form-error" role="alert"><CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" /><span>{{ formError }}</span></p>
        <div class="field">
          <span class="field-label">Pick from saved foods</span>
          <div class="row">
            <input v-model.trim="entryFoodSearch" class="field-input grow" type="search" placeholder="Search food database" aria-label="Search saved foods" />
            <button type="button" class="btn btn-soft btn-sm" :disabled="!entryFoodSearch" @click="searchFoodsForEntry">Search</button>
          </div>
          <div v-if="entryFoodResults.length" class="stack-sm" style="margin-top: 6px">
            <button v-for="food in entryFoodResults" :key="food.id" type="button" class="result-row" @click="applyFood(food)">
              <span class="grow" style="text-align: left">{{ food.name }}<span class="tiny"> · {{ food.serving_size }} {{ food.serving_unit }}</span></span>
              <Plus :size="15" />
            </button>
          </div>
          <div v-if="recentEntries.length" class="chip-row wrap" style="margin-top: 6px">
            <button v-for="recent in recentEntries" :key="recent.id" type="button" class="chip" @click="applyRecent(recent)">
              {{ recent.food_name }}
            </button>
          </div>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Meal</span>
            <select v-model="entryForm.meal_category" class="field-select">
              <option v-for="category in MEAL_CATEGORIES" :key="category.value" :value="category.value">{{ category.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="entryForm.date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Time</span>
            <input v-model="entryForm.time" class="field-input" type="time" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Food name</span>
          <input v-model.trim="entryForm.food_name" class="field-input" type="text" maxlength="120" placeholder="e.g. Greek yogurt" />
        </label>
        <div class="field-row wrap-fields">
          <label class="field"><span class="field-label">Quantity</span><input :value="entryForm.quantity" class="field-input" type="number" min="0" step="0.1" @input="setEntryQuantity($event.target.value)" /></label>
          <label class="field"><span class="field-label">Serving size</span><input v-model="entryForm.serving_size" class="field-input" type="number" min="0" step="0.1" /></label>
          <label class="field"><span class="field-label">Unit</span><input v-model.trim="entryForm.serving_unit" class="field-input" type="text" maxlength="24" /></label>
        </div>
        <div class="field-row wrap-fields">
          <label class="field"><span class="field-label">Calories</span><input :value="entryForm.calories ?? ''" class="field-input" type="number" min="0" step="1" placeholder="Unknown" @input="entryForm.calories = numberOrNull($event.target.value)" /></label>
          <label class="field"><span class="field-label">Protein (g)</span><input :value="entryForm.protein ?? ''" class="field-input" type="number" min="0" step="0.1" placeholder="Unknown" @input="entryForm.protein = numberOrNull($event.target.value)" /></label>
          <label class="field"><span class="field-label">Carbs (g)</span><input :value="entryForm.carbohydrates ?? ''" class="field-input" type="number" min="0" step="0.1" placeholder="Unknown" @input="entryForm.carbohydrates = numberOrNull($event.target.value)" /></label>
          <label class="field"><span class="field-label">Fat (g)</span><input :value="entryForm.fat ?? ''" class="field-input" type="number" min="0" step="0.1" placeholder="Unknown" @input="entryForm.fat = numberOrNull($event.target.value)" /></label>
          <label class="field"><span class="field-label">Fiber (g)</span><input :value="entryForm.fiber ?? ''" class="field-input" type="number" min="0" step="0.1" placeholder="Unknown" @input="entryForm.fiber = numberOrNull($event.target.value)" /></label>
        </div>
        <p class="tiny">Values apply to the total quantity above. Leave blank if unknown.</p>
        <label class="field">
          <span class="field-label">Notes</span>
          <textarea v-model.trim="entryForm.notes" class="field-textarea" style="min-height: 56px" maxlength="600"></textarea>
        </label>
        <div class="field">
          <span class="field-label">Photo (optional, stored locally)</span>
          <div v-if="entryForm.photo_path" class="photo-preview">
            <img :src="entryForm.photo_path" alt="Food photo" />
            <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" aria-label="Remove food photo" @click="entryForm.photo_path = ''"><X :size="15" /></button>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="pickEntryPhoto"><ImagePlus :size="15" /> {{ entryForm.photo_path ? 'Change photo' : 'Add photo' }}</button>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="entryFormOpen = false">Cancel</button>
        <button type="submit" form="entry-form" class="btn btn-primary" :disabled="saving">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          {{ saving ? 'Saving…' : entryForm.id ? 'Save changes' : 'Log food' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Food form -->
    <ClaySheet v-model="foodFormOpen" :title="foodForm.id ? 'Edit food' : 'New food'" subtitle="Use the values from the product label.">
      <form id="food-form" novalidate class="stack-sm" @submit.prevent="saveFoodForm">
        <p v-if="formError" class="form-error" role="alert"><CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" /><span>{{ formError }}</span></p>
        <label class="field"><span class="field-label">Name</span><input v-model.trim="foodForm.name" class="field-input" type="text" maxlength="120" placeholder="e.g. Rolled oats" /></label>
        <label class="field"><span class="field-label">Brand (optional)</span><input v-model.trim="foodForm.brand" class="field-input" type="text" maxlength="80" /></label>
        <div class="field-row wrap-fields">
          <label class="field"><span class="field-label">Serving size</span><input v-model="foodForm.serving_size" class="field-input" type="number" min="0.1" step="0.1" /></label>
          <label class="field"><span class="field-label">Serving unit</span><input v-model.trim="foodForm.serving_unit" class="field-input" type="text" maxlength="24" placeholder="g, ml, piece" /></label>
        </div>
        <div class="field-row wrap-fields">
          <label class="field"><span class="field-label">Calories</span><input :value="foodForm.calories ?? ''" class="field-input" type="number" min="0" step="1" placeholder="Unknown" @input="foodForm.calories = numberOrNull($event.target.value)" /></label>
          <label class="field"><span class="field-label">Protein (g)</span><input :value="foodForm.protein ?? ''" class="field-input" type="number" min="0" step="0.1" placeholder="Unknown" @input="foodForm.protein = numberOrNull($event.target.value)" /></label>
          <label class="field"><span class="field-label">Carbs (g)</span><input :value="foodForm.carbohydrates ?? ''" class="field-input" type="number" min="0" step="0.1" placeholder="Unknown" @input="foodForm.carbohydrates = numberOrNull($event.target.value)" /></label>
          <label class="field"><span class="field-label">Fat (g)</span><input :value="foodForm.fat ?? ''" class="field-input" type="number" min="0" step="0.1" placeholder="Unknown" @input="foodForm.fat = numberOrNull($event.target.value)" /></label>
          <label class="field"><span class="field-label">Fiber (g)</span><input :value="foodForm.fiber ?? ''" class="field-input" type="number" min="0" step="0.1" placeholder="Unknown" @input="foodForm.fiber = numberOrNull($event.target.value)" /></label>
        </div>
        <label class="field" style="margin-bottom: 0">
          <span class="field-label">Favorite</span>
          <select v-model="foodForm.is_favorite" class="field-select">
            <option :value="false">No</option>
            <option :value="true">Yes</option>
          </select>
        </label>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="foodFormOpen = false">Cancel</button>
        <button type="submit" form="food-form" class="btn btn-primary" :disabled="saving">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          {{ saving ? 'Saving…' : 'Save food' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Consume planned meal -->
    <ClaySheet v-model="consumeOpen" title="Mark as consumed" :subtitle="consumePlan ? `${consumePlan.meal_name} · ${consumePlan.planned_date}` : ''">
      <template v-if="consumePlan">
        <p class="tiny" style="margin-bottom: 8px">Adjust the actual quantities you ate. This saves Food Diary entries once and never duplicates them.</p>
        <div v-if="consumePlan.items.length" class="stack-sm">
          <div v-for="(item, index) in consumePlan.items" :key="index" class="item-row">
            <p class="strong">{{ item.food_name }}</p>
            <p class="tiny">Planned: {{ item.quantity }} {{ item.serving_unit }}</p>
            <label class="field" style="margin-bottom: 0">
              <span class="field-label">Actual quantity ({{ item.serving_unit }})</span>
              <input v-model="consumeQuantities[index]" class="field-input" type="number" min="0" step="0.1" />
            </label>
          </div>
          <p class="tiny">Nutrition is scaled from the planned amounts. Values missing in the plan stay unknown.</p>
        </div>
        <div v-else class="notice"><span>This meal has no items. Only the meal name will be logged, without nutrition values.</span></div>
      </template>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="consumeOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="confirmConsume">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          {{ saving ? 'Saving…' : 'Save consumption' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Targets -->
    <ClaySheet v-model="targetsOpen" title="Personal nutrition targets" subtitle="Optional daily goals you choose for yourself.">
      <div class="stack-sm">
        <label v-for="field in TARGET_FIELDS" :key="field.key" class="field">
          <span class="field-label">{{ field.label }}</span>
          <input :value="targetsForm[field.key] ?? ''" class="field-input" type="number" min="0" step="1" placeholder="No target" @input="targetsForm[field.key] = numberOrNull($event.target.value)" />
        </label>
        <p class="tiny">Dawn Planner does not set targets for you. Leave a field blank to turn that target off.</p>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="targetsOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="saveTargets">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          Save targets
        </button>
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
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import {
  Plus, Trash2, Pencil, ChevronLeft, ChevronRight, LoaderCircle, CircleAlert, Star, Apple, ImagePlus, X
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ClayChart from 'src/components/ClayChart.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { addDays, currentTimeHHMM, isValidISO, todayISO } from 'src/utils/dates'
import { MEAL_CATEGORIES, NUTRITION_FIELDS, mealCategoryLabel } from 'src/utils/wellness'
import { pickImageFile } from 'src/utils/files'
import {
  consumePlannedMeal,
  deleteDiaryEntry,
  deleteFood,
  getDayDiary,
  getNutritionAnalytics,
  getNutritionTargets,
  listFoods,
  listRecentFoodEntries,
  saveDiaryEntry,
  saveFood,
  saveNutritionTargets,
  toggleFoodFavorite
} from 'src/services/FoodDiaryService'

const route = useRoute()
const ui = useUiStore()

const tabOptions = [
  { value: 'diary', label: 'Diary' },
  { value: 'foods', label: 'Foods' },
  { value: 'progress', label: 'Progress' }
]
const MACRO_ROWS = [
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbohydrates', label: 'Carbohydrates', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
  { key: 'fiber', label: 'Fiber', unit: 'g' }
]
const TARGET_FIELDS = [
  { key: 'calories', label: 'Calories (kcal)' },
  { key: 'protein', label: 'Protein (g)' },
  { key: 'carbohydrates', label: 'Carbohydrates (g)' },
  { key: 'fat', label: 'Fat (g)' },
  { key: 'fiber', label: 'Fiber (g)' }
]

const loading = ref(true)
const saving = ref(false)
const tab = ref('diary')
const today = todayISO()
const selectedDate = ref(today)
const diary = ref({ date: today, entries: [], groups: [], totals: { calories: 0, protein: 0, carbohydrates: 0, fat: 0, fiber: 0, count: 0, unknown: {} }, plannedMeals: [], consumedPlanIds: new Set() })
const targets = reactive({ calories: null, protein: null, carbohydrates: null, fat: null, fiber: null })
const targetsOpen = ref(false)
const targetsForm = reactive({ calories: null, protein: null, carbohydrates: null, fat: null, fiber: null })
const formError = ref('')

const entryFormOpen = ref(false)
const entryForm = reactive(blankEntry())
const entryFoodSearch = ref('')
const entryFoodResults = ref([])
const recentEntries = ref([])

const foods = ref([])
const foodTerm = ref('')
const favoritesOnly = ref(false)
const foodFormOpen = ref(false)
const foodForm = reactive(blankFood())

const consumeOpen = ref(false)
const consumePlan = ref(null)
const consumeQuantities = ref([])

const rangeDays = ref(7)
const analytics = ref(null)

const confirmState = reactive({ open: false, title: '', text: '', label: 'Delete', action: null })
const confirmBusy = ref(false)

const prettyDate = computed(() => {
  const parsed = new Date(`${selectedDate.value}T12:00:00`)
  return parsed.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
})
const visibleFoods = computed(() => {
  const term = foodTerm.value.toLowerCase()
  return foods.value.filter(food => {
    if (favoritesOnly.value && Number(food.is_favorite) !== 1) return false
    if (!term) return true
    return `${food.name} ${food.brand || ''}`.toLowerCase().includes(term)
  })
})
const calorieDisplay = computed(() => {
  if (!diary.value.entries.length) return '0'
  if (diary.value.totals.unknown.calories) return 'Unknown'
  return String(Math.round(diary.value.totals.calories))
})
const caloriePercent = computed(() => {
  if (!targets.calories || diary.value.totals.unknown.calories) return 0
  return Math.min(100, Math.round((diary.value.totals.calories / targets.calories) * 100))
})
const hasCalorieChart = computed(() => Boolean(analytics.value?.days?.some(day => day.entries > 0 && !day.unknown.calories)))
const calorieChart = computed(() => ({
  labels: (analytics.value?.days || []).map(day => day.date.slice(5)),
  datasets: [{
    label: 'Calories',
    data: (analytics.value?.days || []).map(day => (day.entries > 0 && !day.unknown.calories ? day.calories : null)),
    backgroundColor: '#FFC9B5',
    borderRadius: 8
  }]
}))

function numberOrNull(value) {
  if (value === '' || value === null || value === undefined) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function macroDisplay(key) {
  if (!diary.value.entries.length) return '0 g'
  if (diary.value.totals.unknown[key]) return 'Unknown'
  return `${Math.round(Number(diary.value.totals[key] || 0) * 10) / 10} g`
}

function macroPercent(key) {
  const target = targets[key]
  if (!target || diary.value.totals.unknown[key]) return 0
  return Math.min(100, Math.round((Number(diary.value.totals[key] || 0) / target) * 100))
}

function distributionPercent(row) {
  const rows = analytics.value?.mealDistribution || []
  const max = Math.max(...rows.map(item => item.entries), 1)
  return Math.round((row.entries / max) * 100)
}

function blankEntry() {
  return {
    id: null, food_id: null, food_name: '', meal_category: 'breakfast', date: selectedDate.value, time: currentTimeHHMM(),
    quantity: 1, serving_size: 1, serving_unit: 'serving', calories: null, protein: null, carbohydrates: null, fat: null, fiber: null, notes: '', photo_path: ''
  }
}

function blankFood() {
  return { id: null, name: '', brand: '', serving_size: 100, serving_unit: 'g', calories: null, protein: null, carbohydrates: null, fat: null, fiber: null, is_favorite: false }
}

function shiftDay(days) {
  const next = addDays(selectedDate.value, days)
  selectedDate.value = isValidISO(next) ? next : today
}

async function loadTargets() {
  const saved = await getNutritionTargets()
  for (const field of NUTRITION_FIELDS) targets[field] = saved[field] ?? null
}

async function loadFoods() {
  try {
    foods.value = await listFoods(foodTerm.value)
  } catch (err) {
    ui.notify(err?.message || 'Foods could not be loaded.', 'error')
  }
}

async function loadAnalytics() {
  try {
    analytics.value = await getNutritionAnalytics(rangeDays.value, selectedDate.value)
  } catch (err) {
    ui.notify(err?.message || 'Nutrition analytics could not be loaded.', 'error')
  }
}

async function load() {
  try {
    const [day, foodsResult, recent] = await Promise.all([
      getDayDiary(selectedDate.value),
      listFoods(foodTerm.value),
      listRecentFoodEntries()
    ])
    diary.value = day
    foods.value = foodsResult
    recentEntries.value = recent
    await loadTargets()
    if (tab.value === 'progress') await loadAnalytics()
  } catch (err) {
    ui.notify(err?.message || 'Food diary could not be loaded.', 'error')
  } finally {
    loading.value = false
  }
}

async function setRange(days) {
  rangeDays.value = days
  await loadAnalytics()
}

function openEntryForm(entry = null, defaults = {}) {
  formError.value = ''
  entryFoodSearch.value = ''
  entryFoodResults.value = []
  if (entry) {
    const consumed = String(entry.consumed_at || '')
    Object.assign(entryForm, {
      id: entry.id,
      food_id: entry.food_id ?? null,
      food_name: entry.food_name || '',
      meal_category: entry.meal_category || 'custom',
      date: consumed.slice(0, 10) || selectedDate.value,
      time: consumed.slice(11, 16) || currentTimeHHMM(),
      quantity: Number(entry.quantity) || 0,
      serving_size: Number(entry.serving_size) || 1,
      serving_unit: entry.serving_unit || 'serving',
      calories: entry.calories ?? null,
      protein: entry.protein ?? null,
      carbohydrates: entry.carbohydrates ?? null,
      fat: entry.fat ?? null,
      fiber: entry.fiber ?? null,
      notes: entry.notes || '',
      photo_path: entry.photo_path || ''
    })
  } else {
    Object.assign(entryForm, blankEntry(), {
      meal_category: defaults.category || 'breakfast',
      date: selectedDate.value
    })
    if (defaults.food) applyFood(defaults.food)
  }
  entryFormOpen.value = true
}

async function searchFoodsForEntry() {
  try {
    entryFoodResults.value = (await listFoods(entryFoodSearch.value)).slice(0, 8)
    if (!entryFoodResults.value.length) ui.notify('No saved foods match that search.', 'info')
  } catch (err) {
    ui.notify(err?.message || 'Food search failed.', 'error')
  }
}

function applyFood(food) {
  entryForm.food_id = food.id
  entryForm.food_name = food.name
  entryForm.quantity = 1
  entryForm.serving_size = Number(food.serving_size) || 1
  entryForm.serving_unit = food.serving_unit || 'serving'
  entryForm.calories = food.calories ?? null
  entryForm.protein = food.protein ?? null
  entryForm.carbohydrates = food.carbohydrates ?? null
  entryForm.fat = food.fat ?? null
  entryForm.fiber = food.fiber ?? null
  entryFoodResults.value = []
  entryFoodSearch.value = ''
}

function applyRecent(entry) {
  entryForm.food_id = entry.food_id ?? null
  entryForm.food_name = entry.food_name
  entryForm.quantity = 1
  entryForm.serving_size = Number(entry.serving_size) || 1
  entryForm.serving_unit = entry.serving_unit || 'serving'
  entryForm.calories = entry.calories ?? null
  entryForm.protein = entry.protein ?? null
  entryForm.carbohydrates = entry.carbohydrates ?? null
  entryForm.fat = entry.fat ?? null
  entryForm.fiber = entry.fiber ?? null
}

function setEntryQuantity(value) {
  const oldQty = Number(entryForm.quantity) > 0 ? Number(entryForm.quantity) : 1
  const nextQty = Math.max(0, Number(value) || 0)
  const ratio = nextQty / oldQty
  for (const key of NUTRITION_FIELDS) {
    if (entryForm[key] !== null && entryForm[key] !== undefined) {
      entryForm[key] = Math.round(Number(entryForm[key]) * ratio * 100) / 100
    }
  }
  entryForm.quantity = value === '' ? 0 : nextQty
}

async function pickEntryPhoto() {
  try {
    const dataUrl = await pickImageFile(900)
    if (dataUrl) entryForm.photo_path = dataUrl
  } catch (err) {
    formError.value = err?.message || 'The photo could not be added.'
  }
}

async function saveEntryForm() {
  if (saving.value) return
  formError.value = ''
  saving.value = true
  try {
    const quantity = Number(entryForm.quantity)
    if (!Number.isFinite(quantity) || quantity < 0) throw new Error('Quantity cannot be negative.')
    await saveDiaryEntry({ ...entryForm }, { id: entryForm.id })
    entryFormOpen.value = false
    await load()
  } catch (err) {
    formError.value = err?.message || 'The food entry could not be saved.'
  } finally {
    saving.value = false
  }
}

function askDeleteEntry(entry) {
  Object.assign(confirmState, {
    open: true,
    title: 'Delete this food entry?',
    text: `“${entry.food_name}” will be removed from your diary.`,
    label: 'Delete entry',
    action: async () => {
      await deleteDiaryEntry(entry.id)
      await load()
    }
  })
}

function openFoodForm(food = null) {
  formError.value = ''
  if (food) {
    Object.assign(foodForm, {
      id: food.id, name: food.name || '', brand: food.brand || '', serving_size: Number(food.serving_size) || 1,
      serving_unit: food.serving_unit || 'serving', calories: food.calories ?? null, protein: food.protein ?? null,
      carbohydrates: food.carbohydrates ?? null, fat: food.fat ?? null, fiber: food.fiber ?? null,
      is_favorite: Boolean(Number(food.is_favorite))
    })
  } else {
    Object.assign(foodForm, blankFood())
  }
  foodFormOpen.value = true
}

async function saveFoodForm() {
  if (saving.value) return
  formError.value = ''
  saving.value = true
  try {
    await saveFood({ ...foodForm }, { id: foodForm.id })
    foodFormOpen.value = false
    await load()
  } catch (err) {
    formError.value = err?.message || 'The food could not be saved.'
  } finally {
    saving.value = false
  }
}

async function toggleFavorite(food) {
  try {
    await toggleFoodFavorite(food.id, !Number(food.is_favorite))
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The favorite could not be updated.', 'error')
  }
}

function askDeleteFood(food) {
  Object.assign(confirmState, {
    open: true,
    title: 'Delete this saved food?',
    text: `“${food.name}” will be removed from your food database. Food diary entries stay intact.`,
    label: 'Delete food',
    action: async () => {
      await deleteFood(food.id)
      await load()
    }
  })
}

function openConsume(plan) {
  consumePlan.value = plan
  consumeQuantities.value = (plan.items || []).map(item => Number(item.quantity) || 0)
  consumeOpen.value = true
}

async function confirmConsume() {
  if (saving.value || !consumePlan.value) return
  saving.value = true
  try {
    const adjustments = consumeQuantities.value.map((quantity, index) => ({ index, quantity: Math.max(0, Number(quantity) || 0) }))
    const result = await consumePlannedMeal(consumePlan.value.id, { adjustments })
    consumeOpen.value = false
    if (result.already) ui.notify('This meal was already recorded. No duplicate entries were added.', 'info')
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The meal could not be recorded.', 'error')
  } finally {
    saving.value = false
  }
}

function openTargets() {
  Object.assign(targetsForm, { calories: targets.calories ?? null, protein: targets.protein ?? null, carbohydrates: targets.carbohydrates ?? null, fat: targets.fat ?? null, fiber: targets.fiber ?? null })
  targetsOpen.value = true
}

async function saveTargets() {
  if (saving.value) return
  saving.value = true
  try {
    await saveNutritionTargets({ ...targetsForm })
    targetsOpen.value = false
    await loadTargets()
  } catch (err) {
    ui.notify(err?.message || 'Targets could not be saved.', 'error')
  } finally {
    saving.value = false
  }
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

watch(selectedDate, async () => {
  await load()
  if (tab.value === 'progress') await loadAnalytics()
})
watch(tab, async value => {
  if (value === 'progress') await loadAnalytics()
  if (value === 'foods') await loadFoods()
})
watch(foodTerm, loadFoods)
watch(() => ui.tick, load)
watch(() => route.query.date, async () => {
  applyQueryDate()
})

onMounted(async () => {
  applyQueryDate()
  await load()
})
</script>

<style scoped>
.center-copy {
  text-align: center;
}

.calorie-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.stat-value {
  font-family: 'Fredoka', 'Nunito', sans-serif;
  font-size: 34px;
  font-weight: 700;
  line-height: 1.1;
}

.meter {
  height: 10px;
  border-radius: 999px;
  background: var(--surface-muted);
  overflow: hidden;
  margin: 6px 0 10px;
}

.meter--sm {
  height: 6px;
  margin: 4px 0 6px;
}

.meter span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--lavender), var(--peach));
}

.macro-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.macro-row {
  display: flex;
  flex-direction: column;
}

.plan-row {
  display: flex;
  align-items: center;
  gap: 8px;
  border-radius: 16px;
  padding: 10px;
  background: var(--surface-muted);
}

.entry-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  border-radius: 16px;
  padding: 10px;
  background: var(--surface-muted);
}

.entry-photo {
  width: 48px;
  height: 48px;
  object-fit: cover;
  border-radius: 12px;
  flex-shrink: 0;
}

.photo-preview {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.photo-preview img {
  width: 84px;
  height: 84px;
  object-fit: cover;
  border-radius: 16px;
}

.result-row {
  display: flex;
  align-items: center;
  gap: 8px;
  border: none;
  background: var(--surface-soft);
  border-radius: 12px;
  padding: 8px 10px;
  cursor: pointer;
  font-size: 13px;
}

.item-row {
  border-radius: 16px;
  padding: 10px;
  background: var(--surface-muted);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.notice {
  border-radius: 14px;
  padding: 10px 12px;
  background: var(--surface-muted);
  font-size: 12px;
}

.stat-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.wrap-fields {
  flex-wrap: wrap;
}

.wrap-fields .field {
  min-width: 95px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
