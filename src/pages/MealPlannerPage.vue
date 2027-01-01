<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Meal Planner" subtitle="Plan your week, prepare with ease.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Plan a meal" @click="openMealForm(null, { date: selectedDate })">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div v-if="loading" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Loading your meal plan…</p>
    </div>

    <div v-else class="stack">
      <div class="row-between">
        <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous week" @click="shiftWeek(-7)"><ChevronLeft :size="18" /></button>
        <div class="center-copy">
          <p class="strong">{{ weekLabel }}</p>
          <button type="button" class="text-link tiny" @click="goToday">Go to today</button>
        </div>
        <button type="button" class="icon-btn icon-btn--sm" aria-label="Next week" @click="shiftWeek(7)"><ChevronRight :size="18" /></button>
      </div>

      <SegmentedControl v-model="tab" :options="tabOptions" aria-label="Meal planner view" />

      <!-- WEEK -->
      <template v-if="tab === 'week'">
        <div class="meal-grid" role="list">
          <div v-for="day in weekDays" :key="day.date" class="day-card" :class="{ 'day-card--today': day.date === today }" role="listitem">
            <button type="button" class="day-head" @click="selectedDate = day.date; tab = 'day'">
              <span class="strong">{{ day.short }}</span>
              <span class="tiny">{{ day.label }}</span>
            </button>
            <div v-for="slot in weekSlots" :key="slot.key" class="slot">
              <div class="row-between">
                <span class="slot-label">{{ slot.label }}</span>
                <button type="button" class="icon-btn icon-btn--xs" :aria-label="`Add ${slot.label} on ${day.label}`" @click="openMealForm(null, { date: day.date, category: slot.cats[0] })">
                  <Plus :size="13" />
                </button>
              </div>
              <button
                v-for="meal in mealsFor(day.date, slot.cats)"
                :key="meal.id"
                type="button"
                class="meal-chip"
                :class="{ 'meal-chip--consumed': meal.status === 'consumed', 'meal-chip--skipped': meal.status === 'skipped' }"
                @click="openMealDetail(meal)"
              >
                <span v-if="meal.planned_time" class="tiny">{{ meal.planned_time }}</span>
                <span>{{ meal.meal_name }}</span>
              </button>
            </div>
          </div>
        </div>
        <p class="tiny">Tap a meal to view, consume or change it. Drafts stay planned until you record them in the Food Diary.</p>
      </template>

      <!-- DAY -->
      <template v-else-if="tab === 'day'">
        <ClayCard padding="md">
          <div class="row-between">
            <label class="field grow" style="margin-bottom: 0">
              <span class="field-label">Day</span>
              <input v-model="selectedDate" class="field-input" type="date" />
            </label>
            <button type="button" class="btn btn-soft btn-sm" @click="openMealForm(null, { date: selectedDate })"><Plus :size="15" /> Meal</button>
          </div>
          <div class="row" style="margin-top: 10px">
            <input v-model="copyTargetDate" class="field-input grow" type="date" aria-label="Copy day to date" />
            <button type="button" class="btn btn-soft btn-sm" :disabled="!copyTargetDate || copyTargetDate === selectedDate" @click="copyDay">Copy day</button>
          </div>
        </ClayCard>
        <ClayCard v-for="slot in daySlots" :key="slot.key" padding="md">
          <div class="row-between" style="margin-bottom: 6px">
            <h2 class="section-title">{{ slot.label }}</h2>
            <button type="button" class="icon-btn icon-btn--sm" :aria-label="`Add ${slot.label}`" @click="openMealForm(null, { date: selectedDate, category: slot.cats[0] })"><Plus :size="16" /></button>
          </div>
          <div v-if="mealsFor(selectedDate, slot.cats).length" class="stack-sm">
            <button v-for="meal in mealsFor(selectedDate, slot.cats)" :key="meal.id" type="button" class="meal-row" @click="openMealDetail(meal)">
              <div class="grow" style="text-align: left">
                <p class="strong">{{ meal.meal_name }}</p>
                <p class="tiny">{{ meal.planned_time || 'No time set' }} · {{ meal.items.length }} {{ meal.items.length === 1 ? 'item' : 'items' }} · {{ statusLabel(meal.status) }}</p>
              </div>
              <span v-if="meal.status === 'consumed'" class="badge badge--mint">Consumed</span>
              <span v-else-if="meal.status === 'skipped'" class="badge">Skipped</span>
              <span v-else class="badge badge--pastel">Planned</span>
            </button>
          </div>
          <p v-else class="tiny">Nothing planned.</p>
        </ClayCard>
      </template>

      <!-- TEMPLATES -->
      <template v-else-if="tab === 'templates'">
        <input v-model.trim="templateTerm" class="field-input" type="search" placeholder="Search saved meals" aria-label="Search meal templates" />
        <ClayCard v-for="template in templates" :key="template.id" padding="md">
          <div class="row-between">
            <div class="grow">
              <p class="strong">{{ template.name }}</p>
              <p class="tiny">{{ mealCategoryLabel(template.meal_category) }} · {{ template.itemsArray.length }} {{ template.itemsArray.length === 1 ? 'item' : 'items' }}</p>
            </div>
            <button type="button" class="icon-btn icon-btn--sm" :aria-label="template.is_favorite ? 'Remove from favorites' : 'Add to favorites'" @click="toggleTemplateFavorite(template)">
              <Star :size="17" :fill="Number(template.is_favorite) ? 'currentColor' : 'none'" />
            </button>
          </div>
          <div class="row" style="margin-top: 8px">
            <button type="button" class="btn btn-primary btn-sm" @click="useTemplate(template)">Plan for {{ selectedDate }}</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="askDeleteTemplate(template)">Delete</button>
          </div>
        </ClayCard>
        <ClayCard v-if="!templates.length" padding="lg">
          <EmptyState :icon="Utensils" title="No saved meals yet" text="Open a planned meal and choose Save as template to reuse it later." />
        </ClayCard>
      </template>

      <!-- SHOPPING -->
      <template v-else>
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">Generate from meal plan</h2>
          <div class="field-row">
            <label class="field"><span class="field-label">From</span><input v-model="shoppingRange.start" class="field-input" type="date" /></label>
            <label class="field"><span class="field-label">To</span><input v-model="shoppingRange.end" class="field-input" type="date" /></label>
          </div>
          <button type="button" class="btn btn-primary btn-block" :disabled="generating" @click="generateList">
            <LoaderCircle v-if="generating" :size="16" class="spin" />
            <ShoppingCart v-else :size="16" />
            {{ generating ? 'Building list…' : 'Generate shopping list' }}
          </button>
          <p class="tiny" style="margin-top: 6px">Ingredients come from planned meal text (one per line). The list is saved as tasks so nothing is duplicated.</p>
        </ClayCard>
        <ClayCard padding="md">
          <div class="row">
            <input v-model.trim="newShoppingItem" class="field-input grow" type="text" maxlength="120" placeholder="Add a custom item" aria-label="Custom shopping item" @keydown.enter="addShoppingItem" />
            <button type="button" class="btn btn-soft btn-sm" :disabled="!newShoppingItem" @click="addShoppingItem">Add</button>
          </div>
        </ClayCard>
        <div v-if="shoppingTasks.length" class="stack-sm">
          <div v-for="task in shoppingTasks" :key="task.id" class="shopping-row">
            <button type="button" class="check-btn" :class="{ checked: task.status === 'completed' }" :aria-label="task.status === 'completed' ? 'Mark not purchased' : 'Mark purchased'" :aria-pressed="task.status === 'completed'" @click="toggleShopping(task)">
              <Check :size="14" />
            </button>
            <div class="grow">
              <p :class="{ 'line-through': task.status === 'completed' }">{{ task.title }}</p>
              <p class="tiny">Due {{ task.due_date }}</p>
            </div>
            <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" aria-label="Remove shopping item" @click="askRemoveShopping(task)"><Trash2 :size="15" /></button>
          </div>
        </div>
        <ClayCard v-else padding="lg">
          <EmptyState :icon="ShoppingCart" title="Shopping list is empty" text="Generate it from planned meals or add your own items." />
        </ClayCard>
      </template>
    </div>

    <!-- Meal form -->
    <ClaySheet v-model="mealFormOpen" :title="mealForm.id ? 'Edit meal' : 'Plan a meal'" subtitle="Plan it first. Record what you actually eat in the Food Diary.">
      <form id="meal-form" novalidate class="stack-sm" @submit.prevent="saveMealForm">
        <p v-if="formError" class="form-error" role="alert"><CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" /><span>{{ formError }}</span></p>
        <label class="field">
          <span class="field-label">Meal name</span>
          <input v-model.trim="mealForm.meal_name" class="field-input" type="text" maxlength="120" placeholder="e.g. Oatmeal and banana" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Category</span>
            <select v-model="mealForm.meal_category" class="field-select">
              <option v-for="category in MEAL_CATEGORIES" :key="category.value" :value="category.value">{{ category.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="mealForm.planned_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Time</span>
            <input v-model="mealForm.planned_time" class="field-input" type="time" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Reminder</span>
            <select v-model="mealForm.reminder_enabled" class="field-select">
              <option :value="false">Off</option>
              <option :value="true">On</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Minutes before</span>
            <input v-model.number="mealForm.reminder_minutes" class="field-input" type="number" min="0" max="1440" step="5" :disabled="!mealForm.reminder_enabled" />
          </label>
        </div>
        <p v-if="mealForm.reminder_enabled && !mealForm.planned_time" class="tiny">Set a planned time so the reminder can fire.</p>

        <div class="field">
          <span class="field-label">Food items</span>
          <div class="row" style="margin-bottom: 6px">
            <input v-model.trim="foodSearch" class="field-input grow" type="search" placeholder="Search your food database" aria-label="Search foods to add" />
            <button type="button" class="btn btn-soft btn-sm" :disabled="!foodSearch" @click="searchFoods">Search</button>
          </div>
          <div v-if="foodResults.length" class="stack-sm" style="margin-bottom: 6px">
            <button v-for="food in foodResults" :key="food.id" type="button" class="result-row" @click="addFoodToMeal(food)">
              <span class="grow" style="text-align: left">{{ food.name }}<span class="tiny"> · {{ food.serving_size }} {{ food.serving_unit }}<template v-if="food.calories !== null && food.calories !== undefined"> · {{ food.calories }} kcal</template></span></span>
              <Plus :size="15" />
            </button>
          </div>
          <div v-if="mealForm.items.length" class="stack-sm">
            <div v-for="(item, index) in mealForm.items" :key="index" class="item-row">
              <div class="row-between">
                <input v-model.trim="item.food_name" class="field-input grow" type="text" maxlength="120" placeholder="Item name" :aria-label="`Item ${index + 1} name`" />
                <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" aria-label="Remove item" @click="mealForm.items.splice(index, 1)"><X :size="15" /></button>
              </div>
              <div class="field-row wrap-fields">
                <label class="field"><span class="field-label">Quantity</span><input :value="item.quantity" class="field-input" type="number" min="0" step="0.1" @input="setItemQuantity(index, $event.target.value)" /></label>
                <label class="field"><span class="field-label">Unit</span><input v-model.trim="item.serving_unit" class="field-input" type="text" maxlength="24" /></label>
                <label class="field"><span class="field-label">kcal</span><input :value="item.calories ?? ''" class="field-input" type="number" min="0" step="1" @input="item.calories = numberOrNull($event.target.value)" /></label>
                <label class="field"><span class="field-label">Protein</span><input :value="item.protein ?? ''" class="field-input" type="number" min="0" step="0.1" @input="item.protein = numberOrNull($event.target.value)" /></label>
                <label class="field"><span class="field-label">Carbs</span><input :value="item.carbohydrates ?? ''" class="field-input" type="number" min="0" step="0.1" @input="item.carbohydrates = numberOrNull($event.target.value)" /></label>
                <label class="field"><span class="field-label">Fat</span><input :value="item.fat ?? ''" class="field-input" type="number" min="0" step="0.1" @input="item.fat = numberOrNull($event.target.value)" /></label>
                <label class="field"><span class="field-label">Fiber</span><input :value="item.fiber ?? ''" class="field-input" type="number" min="0" step="0.1" @input="item.fiber = numberOrNull($event.target.value)" /></label>
              </div>
            </div>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="addBlankItem"><Plus :size="15" /> Add custom item</button>
          <p class="tiny" style="margin-top: 6px">Nutrition values apply to the quantity you enter. Leave a value blank when you do not know it.</p>
        </div>

        <label class="field">
          <span class="field-label">Ingredients (one per line, used for shopping list)</span>
          <textarea v-model.trim="mealForm.ingredients" class="field-textarea" style="min-height: 70px" maxlength="1200" placeholder="Oats&#10;Banana&#10;Milk"></textarea>
        </label>
        <label class="field">
          <span class="field-label">Preparation instructions</span>
          <textarea v-model.trim="mealForm.instructions" class="field-textarea" style="min-height: 70px" maxlength="1500"></textarea>
        </label>
        <label class="field">
          <span class="field-label">Notes</span>
          <textarea v-model.trim="mealForm.notes" class="field-textarea" style="min-height: 56px" maxlength="800"></textarea>
        </label>
        <label class="field">
          <span class="field-label">Journal entry</span>
          <select v-model="mealForm.journal_entry_id" class="field-select">
            <option value="">None</option>
            <option v-for="entry in journals" :key="entry.id" :value="entry.id">{{ entry.entry_date }} · {{ entry.title || 'Untitled' }}</option>
          </select>
        </label>
        <div class="field">
          <span class="field-label">Photo (optional)</span>
          <div v-if="mealForm.photo_path" class="photo-preview">
            <img :src="mealForm.photo_path" alt="Meal photo" />
            <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" aria-label="Remove meal photo" @click="mealForm.photo_path = ''"><X :size="15" /></button>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="pickMealPhoto"><ImagePlus :size="15" /> {{ mealForm.photo_path ? 'Change photo' : 'Add photo' }}</button>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="mealFormOpen = false">Cancel</button>
        <button type="submit" form="meal-form" class="btn btn-primary" :disabled="saving">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          {{ saving ? 'Saving…' : mealForm.id ? 'Save changes' : 'Add to plan' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Meal detail -->
    <ClaySheet v-model="detailOpen" :title="detailMeal?.meal_name || 'Meal'" :subtitle="detailSubtitle">
      <template v-if="detailMeal">
        <div v-if="detailMeal.status !== 'planned'" class="notice" :class="detailMeal.status === 'consumed' ? 'notice--mint' : 'notice--butter'">
          <span>{{ detailMeal.status === 'consumed' ? 'This meal is recorded as consumed in your Food Diary.' : 'This meal is marked as skipped.' }}</span>
        </div>
        <div v-if="detailMeal.items.length" class="stack-sm" style="margin-top: 8px">
          <div v-for="(item, index) in detailMeal.items" :key="index" class="list-item">
            <div class="list-main">
              <p class="list-title">{{ item.food_name }}</p>
              <p class="list-sub">{{ item.quantity }} {{ item.serving_unit }}<template v-if="item.calories !== null && item.calories !== undefined"> · {{ item.calories }} kcal</template> · P {{ item.protein ?? '–' }} · C {{ item.carbohydrates ?? '–' }} · F {{ item.fat ?? '–' }} · Fiber {{ item.fiber ?? '–' }}</p>
            </div>
          </div>
          <p v-if="!detailMeal.items.some(item => item.calories !== null && item.calories !== undefined)" class="tiny">Calories are unknown for these items.</p>
        </div>
        <div v-else class="notice" style="margin-top: 8px"><span>No food items added. Marking consumed will log the meal name only.</span></div>
        <div v-if="detailMeal.ingredients" class="detail-block">
          <p class="field-label">Ingredients</p>
          <p class="pre-line">{{ detailMeal.ingredients }}</p>
        </div>
        <div v-if="detailMeal.instructions" class="detail-block">
          <p class="field-label">Preparation</p>
          <p class="pre-line">{{ detailMeal.instructions }}</p>
        </div>
        <div v-if="detailMeal.notes" class="detail-block">
          <p class="field-label">Notes</p>
          <p class="pre-line">{{ detailMeal.notes }}</p>
        </div>
        <img v-if="detailMeal.photo_path" :src="detailMeal.photo_path" alt="Meal photo" class="detail-photo" />
        <div v-if="detailMeal.planned_time" class="detail-block">
          <p class="field-label">Meal reminder</p>
          <p class="tiny">{{ Number(detailMeal.reminder_enabled) ? `On · ${detailMeal.reminder_minutes || 0} min before ${detailMeal.planned_time}` : 'Off' }} · Reminder #{{ detailMeal.id }}</p>
        </div>
        <div class="stack-sm" style="margin-top: 12px">
          <button type="button" class="btn btn-primary btn-block" :disabled="detailMeal.status === 'consumed'" @click="openConsumeSheet">
            <Check :size="16" /> {{ detailMeal.status === 'consumed' ? 'Already consumed' : 'Mark as consumed…' }}
          </button>
          <div class="action-grid">
            <button type="button" class="btn btn-soft btn-sm" @click="editFromDetail">Edit</button>
            <button type="button" class="btn btn-soft btn-sm" @click="duplicateFromDetail">Duplicate</button>
            <button type="button" class="btn btn-soft btn-sm" @click="copyFromDetail">Copy to date…</button>
            <button type="button" class="btn btn-soft btn-sm" @click="moveFromDetail">Move to date…</button>
            <button type="button" class="btn btn-soft btn-sm" @click="saveTemplateFromDetail">Save as template</button>
            <button type="button" class="btn btn-soft btn-sm" @click="createTaskFromDetail">Create task</button>
            <button type="button" class="btn btn-soft btn-sm" @click="toggleSkipFromDetail">{{ detailMeal.status === 'skipped' ? 'Restore to planned' : 'Skip meal' }}</button>
          </div>
          <button type="button" class="btn btn-ghost btn-block" @click="askDeleteMeal(detailMeal)">Delete planned meal</button>
        </div>
      </template>
    </ClaySheet>

    <!-- Consumed sheet -->
    <ClaySheet v-model="consumeOpen" :title="`Mark as consumed`" :subtitle="consumePlan ? `${consumePlan.meal_name} · ${consumePlan.planned_date}` : ''">
      <template v-if="consumePlan">
        <p class="tiny" style="margin-bottom: 8px">Check the actual quantities you ate. This creates Food Diary entries once. Editing the planned meal later will not change them.</p>
        <div v-if="consumePlan.items.length" class="stack-sm">
          <div v-for="(item, index) in consumePlan.items" :key="index" class="item-row">
            <p class="strong">{{ item.food_name }}</p>
            <p class="tiny">Planned: {{ item.quantity }} {{ item.serving_unit }}</p>
            <label class="field" style="margin-bottom: 0">
              <span class="field-label">Actual quantity ({{ item.serving_unit }})</span>
              <input v-model="consumeQuantities[index]" class="field-input" type="number" min="0" step="0.1" />
            </label>
          </div>
          <div class="totals-row">
            <span class="tiny">Estimated for these quantities</span>
            <span class="strong">{{ consumePreview.calories === null ? 'Calories unknown' : `${consumePreview.calories} kcal` }}</span>
          </div>
          <p v-if="consumePreview.unknown.calories" class="tiny">Some items have no calorie value, so the total is incomplete.</p>
        </div>
        <div v-else class="notice"><span>This meal has no food items. The meal name will be logged without nutrition values.</span></div>
      </template>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="consumeOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="confirmConsume">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          {{ saving ? 'Saving…' : 'Save consumption' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Date actions sheet (move / copy) -->
    <ClaySheet v-model="dateSheet.open" :title="dateSheet.title" :subtitle="dateSheet.subtitle">
      <label class="field">
        <span class="field-label">Date</span>
        <input v-model="dateSheet.date" class="field-input" type="date" />
      </label>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="dateSheet.open = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="!dateSheet.date || saving" @click="runDateAction">Continue</button>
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
  Plus, Trash2, ChevronLeft, ChevronRight, LoaderCircle, CircleAlert, X, ImagePlus, Check,
  ShoppingCart, Utensils, Star
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { addDays, isValidISO, startOfWeek, todayISO } from 'src/utils/dates'
import { MEAL_CATEGORIES, mealCategoryLabel, scaleNutrition, sumNutrition } from 'src/utils/wellness'
import { pickImageFile } from 'src/utils/files'
import { listRecentJournalEntries } from 'src/services/wellnessShared'
import { listFoods } from 'src/services/FoodDiaryService'
import { consumePlannedMeal } from 'src/services/FoodDiaryService'
import {
  addCustomShoppingItem,
  copyMealsToDate,
  createMealTask,
  deleteMealPlan,
  deleteMealTemplate,
  duplicateMealPlan,
  generateShoppingList,
  getShoppingTasks,
  listMealsInRange,
  listMealTemplates,
  moveMealPlan,
  planFromTemplate,
  removeShoppingTask,
  saveMealAsTemplate,
  saveMealPlan,
  setMealPlanStatus,
  toggleMealTemplateFavorite,
  toggleShoppingTask
} from 'src/services/MealPlanService'

const route = useRoute()
const settings = useSettingsStore()
const ui = useUiStore()

const tabOptions = [
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
  { value: 'templates', label: 'Templates' },
  { value: 'shopping', label: 'Shopping' }
]
const weekSlots = [
  { key: 'breakfast', label: 'Breakfast', cats: ['breakfast'] },
  { key: 'lunch', label: 'Lunch', cats: ['lunch'] },
  { key: 'dinner', label: 'Dinner', cats: ['dinner'] },
  { key: 'snacks', label: 'Snacks', cats: ['morning_snack', 'afternoon_snack', 'evening_snack'] }
]
const daySlots = [
  { key: 'breakfast', label: 'Breakfast', cats: ['breakfast'] },
  { key: 'morning_snack', label: 'Morning Snack', cats: ['morning_snack'] },
  { key: 'lunch', label: 'Lunch', cats: ['lunch'] },
  { key: 'afternoon_snack', label: 'Afternoon Snack', cats: ['afternoon_snack'] },
  { key: 'dinner', label: 'Dinner', cats: ['dinner'] },
  { key: 'evening_snack', label: 'Evening Snack', cats: ['evening_snack'] },
  { key: 'custom', label: 'Custom Meal', cats: ['custom'] }
]

const loading = ref(true)
const saving = ref(false)
const generating = ref(false)
const tab = ref('week')
const today = todayISO()
const selectedDate = ref(today)
const copyTargetDate = ref('')
const weekMeals = ref([])
const templates = ref([])
const templateTerm = ref('')
const shoppingTasks = ref([])
const shoppingRange = reactive({ start: '', end: '' })
const newShoppingItem = ref('')
const journals = ref([])
const formError = ref('')

const mealFormOpen = ref(false)
const mealForm = reactive(blankMeal())
const foodSearch = ref('')
const foodResults = ref([])

const detailOpen = ref(false)
const detailMeal = ref(null)

const consumeOpen = ref(false)
const consumeQuantities = ref([])

const dateSheet = reactive({ open: false, title: '', subtitle: '', date: today, action: null })

const confirmState = reactive({ open: false, title: '', text: '', label: 'Delete', action: null })
const confirmBusy = ref(false)

const weekStart = computed(() => startOfWeek(selectedDate.value, settings.weekStart))
const weekDays = computed(() => Array.from({ length: 7 }, (_, index) => {
  const date = addDays(weekStart.value, index)
  const parsed = new Date(`${date}T12:00:00`)
  return {
    date,
    short: parsed.toLocaleDateString('en-US', { weekday: 'short' }),
    label: parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }
}))
const weekLabel = computed(() => `${weekDays.value[0].label} – ${weekDays.value[6].label}`)

const detailSubtitle = computed(() => {
  if (!detailMeal.value) return ''
  const plan = detailMeal.value
  return `${mealCategoryLabel(plan.meal_category)} · ${plan.planned_date}${plan.planned_time ? ` · ${plan.planned_time}` : ''} · ${statusLabel(plan.status)}`
})

const consumePlan = computed(() => {
  if (!detailMeal.value) return null
  const fresh = weekMeals.value.find(meal => meal.id === detailMeal.value.id)
  return fresh || detailMeal.value
})
const consumePreview = computed(() => {
  if (!consumePlan.value) return { calories: null, unknown: { calories: true } }
  const items = consumePlan.value.items
  if (!items.length) return { calories: null, unknown: { calories: true } }
  const rows = items.map((item, index) => {
    const base = Number(item.quantity) > 0 ? Number(item.quantity) : 1
    const qty = numberOrNull(consumeQuantities.value[index])
    const scaled = scaleNutrition(item, qty === null ? 0 : Math.max(0, qty), base)
    return { ...scaled }
  })
  const totals = sumNutrition(rows)
  return { ...totals, calories: totals.unknown.calories ? null : Math.round(totals.calories * 10) / 10 }
})

function numberOrNull(value) {
  if (value === '' || value === null || value === undefined) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function statusLabel(status) {
  if (status === 'consumed') return 'Consumed'
  if (status === 'skipped') return 'Skipped'
  return 'Planned'
}

function blankItem() {
  return { food_id: null, food_name: '', quantity: 1, serving_unit: 'serving', calories: null, protein: null, carbohydrates: null, fat: null, fiber: null, notes: '' }
}

function blankMeal() {
  return {
    id: null, meal_name: '', meal_category: 'breakfast', planned_date: todayISO(), planned_time: '',
    notes: '', ingredients: '', instructions: '', photo_path: '', status: 'planned',
    reminder_enabled: false, reminder_minutes: 15, journal_entry_id: '', task_id: null, items: []
  }
}

function mealsFor(date, cats) {
  return weekMeals.value
    .filter(meal => meal.planned_date === date && cats.includes(meal.meal_category))
    .sort((a, b) => (a.planned_time || '99:99').localeCompare(b.planned_time || '99:99') || a.id - b.id)
}

function shiftWeek(days) {
  const next = addDays(selectedDate.value, days)
  selectedDate.value = isValidISO(next) ? next : today
}

function goToday() {
  selectedDate.value = today
}

async function load() {
  try {
    const [meals, templateRows, tasks, journalRows] = await Promise.all([
      listMealsInRange(weekStart.value, addDays(weekStart.value, 6)),
      listMealTemplates(templateTerm.value),
      getShoppingTasks(),
      listRecentJournalEntries()
    ])
    weekMeals.value = meals
    templates.value = templateRows
    shoppingTasks.value = tasks
    journals.value = journalRows
    if (detailMeal.value) {
      detailMeal.value = meals.find(meal => meal.id === detailMeal.value.id) || detailMeal.value
    }
  } catch (err) {
    ui.notify(err?.message || 'Meal plan could not be loaded.', 'error')
  } finally {
    loading.value = false
  }
}

async function refreshTemplates() {
  try {
    templates.value = await listMealTemplates(templateTerm.value)
  } catch (err) {
    ui.notify(err?.message || 'Templates could not be loaded.', 'error')
  }
}

function openMealForm(plan = null, defaults = {}) {
  formError.value = ''
  foodSearch.value = ''
  foodResults.value = []
  if (plan) {
    const fresh = weekMeals.value.find(meal => meal.id === plan.id) || plan
    Object.assign(mealForm, {
      id: fresh.id,
      meal_name: fresh.meal_name || '',
      meal_category: fresh.meal_category || 'custom',
      planned_date: fresh.planned_date || todayISO(),
      planned_time: fresh.planned_time || '',
      notes: fresh.notes || '',
      ingredients: fresh.ingredients || '',
      instructions: fresh.instructions || '',
      photo_path: fresh.photo_path || '',
      status: fresh.status || 'planned',
      reminder_enabled: Boolean(Number(fresh.reminder_enabled)),
      reminder_minutes: Number(fresh.reminder_minutes) || 0,
      journal_entry_id: fresh.journal_entry_id || '',
      task_id: fresh.task_id ?? null,
      items: (fresh.items || []).map(item => ({ ...item }))
    })
  } else {
    Object.assign(mealForm, blankMeal(), {
      planned_date: defaults.date || selectedDate.value,
      meal_category: defaults.category || 'breakfast'
    })
  }
  mealFormOpen.value = true
}

async function saveMealForm() {
  if (saving.value) return
  formError.value = ''
  saving.value = true
  try {
    await saveMealPlan({ ...mealForm, items: mealForm.items.map(item => ({ ...item })) }, { id: mealForm.id })
    mealFormOpen.value = false
    await load()
  } catch (err) {
    formError.value = err?.message || 'The meal could not be saved.'
  } finally {
    saving.value = false
  }
}

function addBlankItem() {
  mealForm.items.push(blankItem())
}

function setItemQuantity(index, value) {
  const item = mealForm.items[index]
  const oldQty = Number(item.quantity) > 0 ? Number(item.quantity) : 1
  const nextQty = Math.max(0, Number(value) || 0)
  const ratio = nextQty / oldQty
  for (const key of ['calories', 'protein', 'carbohydrates', 'fat', 'fiber']) {
    if (item[key] !== null && item[key] !== undefined) {
      item[key] = Math.round(Number(item[key]) * ratio * 100) / 100
    }
  }
  item.quantity = value === '' ? 0 : nextQty
}

async function searchFoods() {
  try {
    foodResults.value = (await listFoods(foodSearch.value)).slice(0, 8)
    if (!foodResults.value.length) ui.notify('No foods found. Add it in the Food Diary database.', 'info')
  } catch (err) {
    ui.notify(err?.message || 'Food search failed.', 'error')
  }
}

function addFoodToMeal(food) {
  mealForm.items.push({
    food_id: food.id,
    food_name: food.name,
    quantity: 1,
    serving_unit: food.serving_unit || 'serving',
    calories: food.calories ?? null,
    protein: food.protein ?? null,
    carbohydrates: food.carbohydrates ?? null,
    fat: food.fat ?? null,
    fiber: food.fiber ?? null,
    notes: ''
  })
  foodResults.value = []
  foodSearch.value = ''
}

async function pickMealPhoto() {
  try {
    const dataUrl = await pickImageFile(900)
    if (dataUrl) mealForm.photo_path = dataUrl
  } catch (err) {
    formError.value = err?.message || 'The photo could not be added.'
  }
}

function openMealDetail(plan) {
  detailMeal.value = weekMeals.value.find(meal => meal.id === plan.id) || plan
  detailOpen.value = true
}

function editFromDetail() {
  const plan = detailMeal.value
  detailOpen.value = false
  openMealForm(plan)
}

async function duplicateFromDetail() {
  try {
    await duplicateMealPlan(detailMeal.value.id)
    detailOpen.value = false
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The meal could not be duplicated.', 'error')
  }
}

function copyFromDetail() {
  dateSheet.open = true
  dateSheet.title = 'Move or copy meal'
  dateSheet.subtitle = `“${detailMeal.value.meal_name}” · choose a target date`
  dateSheet.date = detailMeal.value.planned_date
  dateSheet.action = async () => {
    await duplicateMealPlan(detailMeal.value.id, dateSheet.date)
    detailOpen.value = false
    await load()
  }
}

function moveFromDetail() {
  dateSheet.open = true
  dateSheet.title = 'Move meal'
  dateSheet.subtitle = `“${detailMeal.value.meal_name}” · choose a new date`
  dateSheet.date = detailMeal.value.planned_date
  dateSheet.action = async () => {
    await moveMealPlan(detailMeal.value.id, dateSheet.date)
    detailOpen.value = false
    await load()
  }
}

async function saveTemplateFromDetail() {
  try {
    await saveMealAsTemplate(detailMeal.value.id)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The template could not be saved.', 'error')
  }
}

async function createTaskFromDetail() {
  try {
    await createMealTask(detailMeal.value.id)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The task could not be created.', 'error')
  }
}

async function toggleSkipFromDetail() {
  try {
    const next = detailMeal.value.status === 'skipped' ? 'planned' : 'skipped'
    await setMealPlanStatus(detailMeal.value.id, next)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The meal status could not be changed.', 'error')
  }
}

function openConsumeSheet() {
  const plan = consumePlan.value
  if (!plan) return
  consumeQuantities.value = plan.items.map(item => Number(item.quantity) || 0)
  consumeOpen.value = true
}

async function confirmConsume() {
  if (saving.value || !consumePlan.value) return
  saving.value = true
  try {
    const adjustments = consumeQuantities.value.map((quantity, index) => ({
      index,
      quantity: Math.max(0, Number(quantity) || 0)
    }))
    const result = await consumePlannedMeal(consumePlan.value.id, { adjustments })
    consumeOpen.value = false
    detailOpen.value = false
    if (result.already) ui.notify('This meal was already recorded in your Food Diary.', 'info')
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The meal could not be recorded.', 'error')
  } finally {
    saving.value = false
  }
}

async function runDateAction() {
  if (!dateSheet.action || saving.value) return
  saving.value = true
  try {
    await dateSheet.action()
    dateSheet.open = false
  } catch (err) {
    ui.notify(err?.message || 'That action could not be completed.', 'error')
  } finally {
    saving.value = false
  }
}

async function copyDay() {
  try {
    await copyMealsToDate(selectedDate.value, copyTargetDate.value)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The day could not be copied.', 'error')
  }
}

async function useTemplate(template) {
  try {
    await planFromTemplate(template.id, { planned_date: selectedDate.value, meal_category: template.meal_category })
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The template could not be planned.', 'error')
  }
}

async function toggleTemplateFavorite(template) {
  try {
    await toggleMealTemplateFavorite(template.id, !Number(template.is_favorite))
    await refreshTemplates()
  } catch (err) {
    ui.notify(err?.message || 'The favorite could not be updated.', 'error')
  }
}

function askDeleteTemplate(template) {
  Object.assign(confirmState, {
    open: true,
    title: 'Delete this saved meal?',
    text: `“${template.name}” will be removed from your templates. Planned meals are not affected.`,
    label: 'Delete template',
    action: async () => {
      await deleteMealTemplate(template.id)
      await load()
    }
  })
}

function askDeleteMeal(plan) {
  Object.assign(confirmState, {
    open: true,
    title: 'Delete this planned meal?',
    text: `“${plan.meal_name}” will be removed from ${plan.planned_date}. Food Diary entries already recorded are kept.`,
    label: 'Delete meal',
    action: async () => {
      await deleteMealPlan(plan.id)
      detailOpen.value = false
      await load()
    }
  })
}

async function generateList() {
  if (generating.value) return
  generating.value = true
  try {
    await generateShoppingList({ startDate: shoppingRange.start, endDate: shoppingRange.end })
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The shopping list could not be generated.', 'error')
  } finally {
    generating.value = false
  }
}

async function addShoppingItem() {
  if (!newShoppingItem.value) return
  try {
    await addCustomShoppingItem(newShoppingItem.value, shoppingRange.start || today)
    newShoppingItem.value = ''
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The item could not be added.', 'error')
  }
}

async function toggleShopping(task) {
  try {
    await toggleShoppingTask(task)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The item could not be updated.', 'error')
  }
}

function askRemoveShopping(task) {
  Object.assign(confirmState, {
    open: true,
    title: 'Remove this shopping item?',
    text: `“${task.title}” will be deleted from your tasks.`,
    label: 'Remove item',
    action: async () => {
      await removeShoppingTask(task.id)
      await load()
    }
  })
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
  if (isValidISO(String(date || ''))) {
    selectedDate.value = String(date)
  }
  if (route.query.tab && ['week', 'day', 'templates', 'shopping'].includes(String(route.query.tab))) {
    tab.value = String(route.query.tab)
  }
}

function initRange() {
  shoppingRange.start = weekStart.value
  shoppingRange.end = addDays(weekStart.value, 6)
}

watch(selectedDate, async () => {
  initRange()
  await load()
})
watch(tab, async (value) => {
  if (value === 'shopping') {
    initRange()
    await load()
  }
})
watch(templateTerm, refreshTemplates)
watch(() => ui.tick, load)
watch(() => route.query.date, async () => {
  applyQueryDate()
  await load()
})

onMounted(async () => {
  applyQueryDate()
  initRange()
  await load()
})
</script>

<style scoped>
.center-copy {
  text-align: center;
}

.meal-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 10px;
}

.day-card {
  border-radius: 20px;
  padding: 10px;
  background: var(--surface);
  box-shadow: var(--shadow-clay);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.day-card--today {
  outline: 2px solid var(--lavender);
}

.day-head {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  text-align: left;
}

.slot {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.slot-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--muted);
}

.meal-chip {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  padding: 6px 8px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface-soft);
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  cursor: pointer;
  text-align: left;
}

.meal-chip--consumed {
  background: var(--mint);
  border-color: transparent;
}

.meal-chip--skipped {
  opacity: 0.55;
  text-decoration: line-through;
}

.meal-row {
  display: flex;
  align-items: center;
  gap: 8px;
  border: none;
  background: var(--surface-muted);
  border-radius: 16px;
  padding: 10px;
  cursor: pointer;
}

@media (min-width: 720px) {
  .meal-grid {
    grid-template-columns: repeat(7, minmax(0, 1fr));
  }
}

.item-row {
  border-radius: 16px;
  padding: 10px;
  background: var(--surface-muted);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.wrap-fields {
  flex-wrap: wrap;
}

.wrap-fields .field {
  min-width: 88px;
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

.totals-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 2px;
}

.notice {
  border-radius: 14px;
  padding: 10px 12px;
  background: var(--surface-muted);
  font-size: 12px;
}

.notice--mint {
  background: var(--mint);
}

.notice--butter {
  background: var(--butter);
}

.detail-block {
  margin-top: 10px;
}

.detail-photo {
  width: 100%;
  max-height: 220px;
  object-fit: cover;
  border-radius: 18px;
  margin-top: 10px;
}

.pre-line {
  white-space: pre-line;
  font-size: 13px;
}

.action-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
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

.shopping-row {
  display: flex;
  align-items: center;
  gap: 10px;
  border-radius: 16px;
  padding: 10px 12px;
  background: var(--surface);
  box-shadow: var(--shadow-clay);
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
  border-color: var(--mint);
  color: var(--text);
}

.line-through {
  text-decoration: line-through;
  opacity: 0.6;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
