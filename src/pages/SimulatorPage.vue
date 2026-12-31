<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Financial Simulator" subtitle="Test decisions before you make them. Nothing here changes your records." :back="true" @back="goBack">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Fill with my numbers" @click="useMyNumbers">
          <RotateCcw :size="19" />
        </button>
      </template>
    </PageHeader>

    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Preparing the simulator…</p>
    </div>

    <div v-else class="stack">
      <!-- Type picker -->
      <div class="type-grid" :class="{ 'type-grid--single': lockedType }">
        <button
          v-for="item in typeOptions"
          :key="item.value"
          type="button"
          class="type-btn"
          :class="{ 'type-btn--active': type === item.value }"
          @click="selectType(item.value)"
        >
          {{ item.label }}
        </button>
      </div>
      <p class="tiny" style="margin: -2px 2px 0">{{ activeType.description }}</p>

      <div class="row-between" style="gap: 8px; margin: 0 2px">
        <p class="tiny" style="margin: 0">Defaults are based on your real records where available (last 3 months).</p>
        <button type="button" class="text-link" style="flex-shrink: 0" @click="useMyNumbers">Use my numbers</button>
      </div>

      <!-- Inputs -->
      <ClayCard padding="md">
        <div class="stack-sm">
          <!-- Savings -->
          <template v-if="type === 'savings'">
            <div class="field-row">
              <label class="field">
                <span class="field-label">Current savings ({{ currency }})</span>
                <input v-model="form.current" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Target amount ({{ currency }})</span>
                <input v-model="form.target" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="e.g. 50000" />
              </label>
            </div>
            <div class="field-row">
              <label class="field">
                <span class="field-label">Monthly contribution ({{ currency }})</span>
                <input v-model="form.monthly_contribution" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Annual return (%)</span>
                <input v-model="form.annual_return" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="e.g. 4" />
              </label>
            </div>
          </template>

          <!-- Debt payoff -->
          <template v-if="type === 'debt_payoff'">
            <div v-if="form.debts.length" class="stack-sm">
              <div v-for="(debt, index) in form.debts" :key="index" class="debt-row">
                <div class="row-between" style="gap: 6px">
                  <input v-model.trim="debt.name" class="field-input" type="text" maxlength="80" placeholder="Debt name" />
                  <button type="button" class="icon-btn icon-btn--sm" aria-label="Remove debt" @click="form.debts.splice(index, 1)"><X :size="15" /></button>
                </div>
                <div class="debt-grid">
                  <label class="field">
                    <span class="field-label">Balance</span>
                    <input v-model="debt.balance" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
                  </label>
                  <label class="field">
                    <span class="field-label">Rate %</span>
                    <input v-model="debt.rate" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
                  </label>
                  <label class="field">
                    <span class="field-label">Minimum</span>
                    <input v-model="debt.minimum" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
                  </label>
                </div>
              </div>
            </div>
            <p v-else class="tiny">Add at least one debt with an outstanding balance to compare payoff plans.</p>
            <button type="button" class="btn btn-soft btn-sm" @click="addDebtRow"><Plus :size="15" /> Add debt</button>
            <div class="field-row">
              <label class="field">
                <span class="field-label">Extra monthly payment ({{ currency }})</span>
                <input v-model="form.extra_monthly" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Strategy to highlight</span>
                <select v-model="form.strategy" class="field-select">
                  <option value="avalanche">Avalanche (highest rate first)</option>
                  <option value="snowball">Snowball (smallest balance first)</option>
                </select>
              </label>
            </div>
          </template>

          <!-- Monthly budget -->
          <template v-if="type === 'monthly_budget'">
            <div class="field-row">
              <label class="field">
                <span class="field-label">Monthly income ({{ currency }})</span>
                <input v-model="form.income" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Essential expenses</span>
                <input v-model="form.essential" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
            </div>
            <div class="field-row">
              <label class="field">
                <span class="field-label">Discretionary spending</span>
                <input v-model="form.discretionary" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Savings goal</span>
                <input v-model="form.savings_goal" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
            </div>
            <label class="field">
              <span class="field-label">Extra debt payment</span>
              <input v-model="form.extra_debt" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
            </label>
          </template>

          <!-- Affordability -->
          <template v-if="type === 'affordability'">
            <div class="field-row">
              <label class="field">
                <span class="field-label">Monthly income ({{ currency }})</span>
                <input v-model="form.income" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Essential expenses</span>
                <input v-model="form.essential" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
            </div>
            <div class="field-row">
              <label class="field">
                <span class="field-label">Other monthly obligations</span>
                <input v-model="form.other_obligations" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Purchase price</span>
                <input v-model="form.purchase_price" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
            </div>
            <div class="field-row">
              <label class="field">
                <span class="field-label">Down payment</span>
                <input v-model="form.down_payment" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Monthly payment (if financed)</span>
                <input v-model="form.monthly_payment" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
            </div>
            <div class="field-row">
              <label class="field">
                <span class="field-label">Available cash</span>
                <input v-model="form.available_cash" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Emergency buffer to keep</span>
                <input v-model="form.emergency_buffer" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
            </div>
          </template>

          <!-- Emergency fund -->
          <template v-if="type === 'emergency_fund'">
            <div class="field-row">
              <label class="field">
                <span class="field-label">Monthly essential expenses ({{ currency }})</span>
                <input v-model="form.essential_monthly" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Target months of cover</span>
                <input v-model="form.target_months" class="field-input" type="number" inputmode="numeric" min="1" max="60" step="1" placeholder="6" />
              </label>
            </div>
            <div class="field-row">
              <label class="field">
                <span class="field-label">Current savings</span>
                <input v-model="form.current_savings" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Monthly contribution</span>
                <input v-model="form.monthly_contribution" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
            </div>
            <label class="field">
              <span class="field-label">Annual return (%)</span>
              <input v-model="form.annual_return" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="e.g. 4" />
            </label>
          </template>

          <!-- What-if -->
          <template v-if="type === 'what_if'">
            <div class="field-row">
              <label class="field">
                <span class="field-label">Starting balance ({{ currency }})</span>
                <input v-model="form.starting_balance" class="field-input" type="number" inputmode="decimal" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Months to project</span>
                <input v-model="form.months" class="field-input" type="number" inputmode="numeric" min="1" max="120" step="1" placeholder="12" />
              </label>
            </div>
            <div class="field-row">
              <label class="field">
                <span class="field-label">Base monthly income</span>
                <input v-model="form.base_income" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Base monthly expenses</span>
                <input v-model="form.base_expenses" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
            </div>
            <div class="field-row">
              <label class="field">
                <span class="field-label">Income change per month (+/-)</span>
                <input v-model="form.income_change" class="field-input" type="number" inputmode="decimal" step="0.01" placeholder="e.g. 3000 or -2000" />
              </label>
              <label class="field">
                <span class="field-label">Recurring expense change (+/-)</span>
                <input v-model="form.recurring_expense_change" class="field-input" type="number" inputmode="decimal" step="0.01" placeholder="e.g. -1500 or 2500" />
              </label>
            </div>
            <div class="field-row">
              <label class="field">
                <span class="field-label">One-time expense</span>
                <input v-model="form.one_time_expense" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
              </label>
              <label class="field">
                <span class="field-label">Annual return (%)</span>
                <input v-model="form.annual_return" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="e.g. 2" />
              </label>
            </div>
          </template>
        </div>
      </ClayCard>

      <!-- Results -->
      <ClayCard padding="md" class="result-card">
        <template v-if="!preview.ok">
          <div class="row-start" style="gap: 8px">
            <Info :size="18" style="flex-shrink: 0; margin-top: 2px" />
            <div>
              <p class="list-title">Your projection will appear here</p>
              <p class="tiny">{{ preview.error || 'Fill in the fields above to run the simulation.' }}</p>
            </div>
          </div>
        </template>

        <!-- Savings result -->
        <template v-else-if="type === 'savings'">
          <div class="row-between" style="gap: 8px; margin-bottom: 10px">
            <p class="eyebrow" style="margin: 0">Projection</p>
            <span class="badge" :class="result.reached ? 'badge--mint' : 'badge--butter'">{{ result.reached ? 'On track' : 'Needs a boost' }}</span>
          </div>
          <p class="result-headline">{{ savingsHeadline }}</p>
          <p v-if="result.neverReaches && result.shortfallMinor > 0" class="tiny">Short by {{ money(result.shortfallMinor, currency) }} with this contribution and return.</p>
          <div class="fig-grid">
            <div><p class="tiny">Final balance</p><p class="strong">{{ money(result.finalMinor, currency) }}</p></div>
            <div><p class="tiny">You contribute</p><p class="strong">{{ money(result.totalContributionsMinor, currency) }}</p></div>
            <div><p class="tiny">Interest earned</p><p class="strong">{{ money(result.totalInterestMinor, currency) }}</p></div>
          </div>
        </template>

        <!-- Debt payoff result -->
        <template v-else-if="type === 'debt_payoff'">
          <div class="row-between" style="gap: 8px; margin-bottom: 10px">
            <p class="eyebrow" style="margin: 0">Plan comparison</p>
            <span class="badge" :class="chosenPlan && !chosenPlan.neverPaysOff ? 'badge--mint' : 'badge--rose'">
              {{ chosenPlan && !chosenPlan.neverPaysOff ? `Debt-free in ${durationLabel(chosenPlan.months)}` : 'Does not pay off' }}
            </span>
          </div>
          <p class="result-headline">
            {{ chosenPlan && !chosenPlan.neverPaysOff ? `${chosenPlan.label} clears everything in ${durationLabel(chosenPlan.months)}` : 'These payments do not cover the interest' }}
          </p>
          <div class="plan-list">
            <div v-for="plan in debtPlans" :key="plan.key" class="plan-card" :class="{ 'plan-card--chosen': plan.key === result.chosenStrategy }">
              <div class="row-between">
                <p class="list-title">{{ plan.label }}<template v-if="plan.key === result.chosenStrategy"> · chosen</template></p>
                <span class="strong">{{ plan.neverPaysOff ? 'Never' : durationLabel(plan.months) }}</span>
              </div>
              <p class="tiny">Interest {{ money(plan.totalInterestMinor, currency) }} · Total paid {{ money(plan.totalPaidMinor, currency) }}</p>
            </div>
          </div>
          <p class="tiny" style="margin-top: 8px">Both strategies keep your total monthly payment the same and roll freed-up minimums into the next debt. Estimate only.</p>
        </template>

        <!-- Monthly budget result -->
        <template v-else-if="type === 'monthly_budget'">
          <div class="row-between" style="gap: 8px; margin-bottom: 10px">
            <p class="eyebrow" style="margin: 0">Monthly plan</p>
            <span class="badge" :class="result.feasible ? 'badge--mint' : 'badge--rose'">{{ result.feasible ? 'Balanced' : 'Short' }}</span>
          </div>
          <p class="result-headline">
            {{ result.feasible ? `You have ${money(result.surplusMinor, currency)} left over each month` : `This plan is short by ${money(Math.abs(result.surplusMinor), currency)} each month` }}
          </p>
          <div class="fig-grid">
            <div><p class="tiny">Total outflow</p><p class="strong">{{ money(result.totalOutflowMinor, currency) }}</p></div>
            <div><p class="tiny">Savings rate</p><p class="strong">{{ result.savingsRatePercent.toFixed(1) }}%</p></div>
            <div><p class="tiny">Essentials share</p><p class="strong">{{ result.essentialsPercent.toFixed(1) }}%</p></div>
          </div>
          <ul v-if="result.warnings.length" class="warn-list">
            <li v-for="warning in result.warnings" :key="warning">{{ warning }}</li>
          </ul>
        </template>

        <!-- Affordability result -->
        <template v-else-if="type === 'affordability'">
          <div class="row-between" style="gap: 8px; margin-bottom: 10px">
            <p class="eyebrow" style="margin: 0">Affordability check</p>
            <span class="badge" :class="result.affordable ? 'badge--mint' : 'badge--rose'">{{ result.affordable ? 'Looks affordable' : 'Stretched' }}</span>
          </div>
          <p class="result-headline">
            {{ result.affordable ? 'Your budget can absorb this purchase' : 'This purchase strains your budget' }}
          </p>
          <div class="fig-grid">
            <div><p class="tiny">Disposable before</p><p class="strong">{{ money(result.disposableBeforeMinor, currency) }}</p></div>
            <div><p class="tiny">Monthly surplus after</p><p class="strong" :class="result.monthlySurplusAfterMinor < 0 ? 'negative' : ''">{{ money(result.monthlySurplusAfterMinor, currency) }}</p></div>
            <div><p class="tiny">Upfront needed</p><p class="strong">{{ money(result.upfrontNeededMinor, currency) }}</p></div>
            <div><p class="tiny">Months to save upfront</p><p class="strong">{{ monthsToSaveLabel(result.monthsToSave) }}</p></div>
            <div><p class="tiny">Buffer left after</p><p class="strong" :class="result.emergencyBufferAfterMinor < 0 ? 'negative' : ''">{{ money(result.emergencyBufferAfterMinor, currency) }}</p></div>
            <div><p class="tiny">Debt-to-income (with payment)</p><p class="strong">{{ result.dtiPercent.toFixed(1) }}%</p></div>
          </div>
          <p v-if="result.emergencyBufferShortfallMinor > 0" class="tiny" style="margin-top: 8px">This dips into your emergency buffer by {{ money(result.emergencyBufferShortfallMinor, currency) }}.</p>
          <ul v-if="result.warnings.length || result.gaps.length" class="warn-list">
            <li v-for="warning in [...result.warnings, ...result.gaps]" :key="warning">{{ warning }}</li>
          </ul>
        </template>

        <!-- Emergency fund result -->
        <template v-else-if="type === 'emergency_fund'">
          <div class="row-between" style="gap: 8px; margin-bottom: 10px">
            <p class="eyebrow" style="margin: 0">Emergency fund</p>
            <span class="badge" :class="result.reached ? 'badge--mint' : 'badge--butter'">{{ result.reached ? 'Funded' : 'Building' }}</span>
          </div>
          <p class="result-headline">{{ emergencyHeadline }}</p>
          <ProgressBar :value="result.coveragePercent" :height="8" color="var(--mint)" style="margin: 10px 0 6px" />
          <p class="tiny">{{ result.currentCoverageMonths.toFixed(1) }} of {{ result.targetMonths }} months covered · target {{ money(result.targetMinor, currency) }}</p>
          <div class="fig-grid">
            <div><p class="tiny">Current fund</p><p class="strong">{{ money(result.finalMinor, currency) }}</p></div>
            <div><p class="tiny">You contribute</p><p class="strong">{{ money(result.totalContributionsMinor, currency) }}</p></div>
            <div><p class="tiny">Interest earned</p><p class="strong">{{ money(result.totalInterestMinor, currency) }}</p></div>
          </div>
          <p v-if="result.neverReaches && result.shortfallMinor > 0" class="tiny" style="margin-top: 8px">Short by {{ money(result.shortfallMinor, currency) }} at this contribution rate.</p>
        </template>

        <!-- What-if result -->
        <template v-else-if="type === 'what_if'">
          <div class="row-between" style="gap: 8px; margin-bottom: 10px">
            <p class="eyebrow" style="margin: 0">What-if projection</p>
            <span class="badge" :class="result.firstNegativeMonth || result.lowestBalanceMinor < 0 ? 'badge--rose' : 'badge--mint'">
              {{ result.firstNegativeMonth ? `Negative in month ${result.firstNegativeMonth}` : 'Stays positive' }}
            </span>
          </div>
          <p class="result-headline">
            {{ result.firstNegativeMonth ? `Cash runs out in month ${result.firstNegativeMonth}` : `Ends with ${money(result.endingBalanceMinor, currency)} after ${result.months} months` }}
          </p>
          <div class="fig-grid">
            <div><p class="tiny">Monthly net</p><p class="strong" :class="result.monthlyNetMinor < 0 ? 'negative' : 'positive'">{{ money(result.monthlyNetMinor, currency) }}</p></div>
            <div><p class="tiny">Lowest balance</p><p class="strong" :class="result.lowestBalanceMinor < 0 ? 'negative' : ''">{{ money(result.lowestBalanceMinor, currency) }}</p></div>
            <div><p class="tiny">Total income</p><p class="strong">{{ money(result.totalIncomeMinor, currency) }}</p></div>
            <div><p class="tiny">Total expenses</p><p class="strong">{{ money(result.totalExpensesMinor, currency) }}</p></div>
          </div>
          <ul v-if="result.warnings.length" class="warn-list">
            <li v-for="warning in result.warnings" :key="warning">{{ warning }}</li>
          </ul>
          <div v-if="result.schedule.length" class="schedule-box">
            <p class="eyebrow" style="margin-bottom: 6px">First {{ Math.min(12, result.schedule.length) }} months</p>
            <div v-for="row in result.schedule.slice(0, 12)" :key="row.month" class="schedule-row">
              <span class="tiny">Month {{ row.month }}</span>
              <span class="tiny" :class="row.balanceMinor < 0 ? 'negative' : ''">{{ money(row.balanceMinor, currency) }}</span>
            </div>
          </div>
        </template>
        <p class="tiny" style="margin-top: 10px">Estimates only — real returns and expenses vary. Your saved records are not modified.</p>
      </ClayCard>

      <!-- Save scenario -->
      <ClayCard padding="md">
        <h2 class="section-title" style="margin-bottom: 8px">Save this scenario</h2>
        <div class="stack-sm">
          <label class="field">
            <span class="field-label">Scenario name</span>
            <input v-model.trim="scenarioName" class="field-input" type="text" maxlength="80" placeholder="e.g. Pay off credit card faster" />
          </label>
          <label class="field">
            <span class="field-label">Notes (optional)</span>
            <input v-model.trim="scenarioNotes" class="field-input" type="text" maxlength="300" placeholder="Assumptions or what you want to try" />
          </label>
          <div class="row-between">
            <label class="row" style="gap: 6px; align-items: center">
              <input v-model="saveFavorite" type="checkbox" />
              <span class="tiny">Mark as favorite</span>
            </label>
            <button type="button" class="btn btn-primary btn-sm" :disabled="saving || !preview.ok" @click="saveCurrent">
              <Save :size="15" /> {{ saving ? 'Saving…' : 'Save scenario' }}
            </button>
          </div>
          <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
        </div>
      </ClayCard>

      <!-- Saved scenarios -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Saved scenarios</h2>
        <span class="tiny">{{ visibleScenarios.length }} saved</span>
      </div>
      <div v-if="visibleScenarios.length" class="stack-sm">
        <ClayCard v-for="scenario in visibleScenarios" :key="scenario.id" padding="md">
          <div class="row-between" style="gap: 8px">
            <div class="grow">
              <p class="list-title">{{ scenario.name }}</p>
              <p class="tiny">{{ typeLabel(scenario.type) }} · saved {{ date(scenario.updated_at) }}</p>
              <p v-if="scenario.notes" class="tiny">{{ scenario.notes }}</p>
            </div>
            <button
              type="button"
              class="icon-btn icon-btn--sm"
              :aria-label="scenario.is_favorite ? 'Remove from favorites' : 'Add to favorites'"
              @click="toggleFavorite(scenario)"
            >
              <Star :size="16" :fill="scenario.is_favorite ? 'currentColor' : 'none'" />
            </button>
          </div>
          <div class="chip-row" style="margin-top: 8px">
            <button type="button" class="chip" @click="loadScenario(scenario)"><Play :size="13" /> Open</button>
            <button type="button" class="chip chip--plain danger-link" @click="removeScenario(scenario)"><Trash2 :size="13" /> Delete</button>
          </div>
        </ClayCard>
      </div>
      <ClayCard v-else padding="md">
        <p class="tiny">No saved scenarios yet. Run a simulation above and save it to compare later.</p>
      </ClayCard>
    </div>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import {
  RotateCcw, X, Plus, Info, Save, Star, Play, Trash2
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import { useUiStore } from 'src/stores/ui'
import { useFinanceFormat } from 'src/composables/useFinanceFormat'
import { toMajor } from 'src/utils/money'
import { reportingCurrency } from 'src/services/AccountService'
import {
  SIMULATION_TYPES, previewSimulation, listScenarios, saveScenario, deleteScenario,
  toggleScenarioFavorite, getSimulationDefaults
} from 'src/services/SimulatorService'

const router = useRouter()
const route = useRoute()
const ui = useUiStore()
const { money, date } = useFinanceFormat()
const currency = reportingCurrency()

const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const formError = ref('')
const type = ref(resolveLockedType(route.query) || 'savings')
const defaults = ref(null)
const scenarios = ref([])
const scenarioName = ref('')
const scenarioNotes = ref('')
const saveFavorite = ref(false)
const prefilled = new Set()

const forms = reactive({
  savings: { current: '', target: '', monthly_contribution: '', annual_return: '' },
  debt_payoff: { debts: [], extra_monthly: '', strategy: 'avalanche' },
  monthly_budget: { income: '', essential: '', discretionary: '', savings_goal: '', extra_debt: '' },
  affordability: {
    income: '', essential: '', other_obligations: '', purchase_price: '', down_payment: '',
    monthly_payment: '', available_cash: '', emergency_buffer: ''
  },
  emergency_fund: { essential_monthly: '', target_months: '6', current_savings: '', monthly_contribution: '', annual_return: '' },
  what_if: {
    starting_balance: '', base_income: '', base_expenses: '', income_change: '',
    recurring_expense_change: '', one_time_expense: '', months: '12', annual_return: ''
  }
})

const form = computed(() => forms[type.value])
const activeType = computed(() => SIMULATION_TYPES.find(item => item.value === type.value) || SIMULATION_TYPES[0])

function resolveLockedType(query) {
  const raw = query?.type
  const value = Array.isArray(raw) ? raw[0] : raw
  return SIMULATION_TYPES.some(item => item.value === value) ? value : null
}

const lockedType = computed(() => resolveLockedType(route.query))
const typeOptions = computed(() => {
  if (!lockedType.value) return SIMULATION_TYPES
  return SIMULATION_TYPES.filter(item => item.value === lockedType.value)
})
const visibleScenarios = computed(() => {
  if (!lockedType.value) return scenarios.value
  return scenarios.value.filter(item => item.type === lockedType.value)
})

function str(value) {
  return value === undefined || value === null ? '' : String(value)
}
function bpsToPercent(bps) {
  return str(Number(bps || 0) / 100)
}

function serializeInputs(t) {
  const source = forms[t]
  if (t === 'debt_payoff') {
    return {
      debts: source.debts.map(debt => ({
        name: debt.name, balance: debt.balance, rate: debt.rate, minimum: debt.minimum
      })),
      extra_monthly: source.extra_monthly,
      strategy: source.strategy
    }
  }
  return { ...source }
}

const preview = computed(() => {
  try {
    return { ok: true, value: previewSimulation(type.value, serializeInputs(type.value), { currency }) }
  } catch (error) {
    return { ok: false, error: error?.message || 'Enter valid values to run this simulation.' }
  }
})
const result = computed(() => (preview.value.ok ? preview.value.value.results : {}))

const chosenPlan = computed(() => {
  if (type.value !== 'debt_payoff' || !preview.value.ok) return null
  const r = preview.value.value.results
  const key = r.chosenStrategy
  return { key, label: key === 'snowball' ? 'Snowball' : 'Avalanche', ...(r[key] || {}) }
})
const debtPlans = computed(() => {
  if (type.value !== 'debt_payoff' || !preview.value.ok) return []
  const r = preview.value.value.results
  return [
    { key: 'avalanche', label: 'Avalanche', ...r.avalanche },
    { key: 'snowball', label: 'Snowball', ...r.snowball },
    { key: 'baseline', label: 'Minimums only', ...r.baseline }
  ]
})
const savingsHeadline = computed(() => {
  if (!preview.value.ok || type.value !== 'savings') return ''
  const r = preview.value.value.results
  if (r.reached && r.months === 0) return 'Target already reached'
  if (r.reached) return `Reached in ${durationLabel(r.months)}`
  return 'This plan does not reach the target'
})
const emergencyHeadline = computed(() => {
  if (!preview.value.ok || type.value !== 'emergency_fund') return ''
  const r = preview.value.value.results
  if (r.reached && r.months === 0) return 'You already have a full emergency fund'
  if (r.reached) return `Fully funded in ${durationLabel(r.months)}`
  if (r.neverReaches) return 'This contribution never reaches the target'
  return `On track in ${durationLabel(r.months)}`
})

function goBack() { router.push('/finance') }
function typeLabel(value) { return SIMULATION_TYPES.find(item => item.value === value)?.label || 'Scenario' }
function durationLabel(months) {
  const total = Math.max(0, Math.round(Number(months) || 0))
  if (total === 0) return 'now'
  const years = Math.floor(total / 12)
  const rest = total % 12
  if (years && rest) return `${years} yr ${rest} mo`
  if (years) return `${years} yr`
  return `${total} mo`
}
function monthsToSaveLabel(value) {
  if (value === null || value === undefined) return 'Not reachable'
  if (Number(value) <= 0) return 'Ready now'
  return durationLabel(value)
}

function applyDefaults(t) {
  const d = defaults.value
  if (!d) return
  if (t === 'savings') {
    Object.assign(forms.savings, {
      current: str(d.liquidAssets), target: '', monthly_contribution: '', annual_return: ''
    })
  } else if (t === 'debt_payoff') {
    forms.debt_payoff.debts = (d.debts || []).map(item => ({
      name: item.name || 'Debt', balance: str(item.balance), rate: str(item.rate), minimum: str(item.minimum)
    }))
    forms.debt_payoff.extra_monthly = ''
    forms.debt_payoff.strategy = 'avalanche'
  } else if (t === 'monthly_budget') {
    Object.assign(forms.monthly_budget, {
      income: str(d.income), essential: str(d.essential), discretionary: str(d.discretionary),
      savings_goal: '', extra_debt: str(d.debtMinimum)
    })
  } else if (t === 'affordability') {
    Object.assign(forms.affordability, {
      income: str(d.income), essential: str(d.essential), other_obligations: str(d.debtMinimum),
      purchase_price: '', down_payment: '', monthly_payment: '', available_cash: str(d.liquidAssets),
      emergency_buffer: str(d.essential)
    })
  } else if (t === 'emergency_fund') {
    Object.assign(forms.emergency_fund, {
      essential_monthly: str(d.essential), target_months: str(d.emergencyTargetMonths || 6),
      current_savings: str(d.liquidAssets), monthly_contribution: '', annual_return: ''
    })
  } else if (t === 'what_if') {
    Object.assign(forms.what_if, {
      starting_balance: str(d.liquidAssets), base_income: str(d.income), base_expenses: str(d.expenses),
      income_change: '', recurring_expense_change: '', one_time_expense: '', months: '12', annual_return: ''
    })
  }
  prefilled.add(t)
}

function formFromCanonical(t, raw) {
  const inputs = raw || {}
  if (t === 'savings') {
    return {
      current: str(toMajor(inputs.currentMinor, currency)),
      target: str(toMajor(inputs.targetMinor, currency)),
      monthly_contribution: str(toMajor(inputs.monthlyContributionMinor, currency)),
      annual_return: bpsToPercent(inputs.annualReturnBps)
    }
  }
  if (t === 'debt_payoff') {
    return {
      debts: (inputs.debts || []).map(debt => ({
        name: debt.name || 'Debt',
        balance: str(toMajor(debt.balanceMinor, currency)),
        rate: bpsToPercent(debt.annualRateBps),
        minimum: str(toMajor(debt.minimumPaymentMinor, currency))
      })),
      extra_monthly: str(toMajor(inputs.extraMonthlyMinor, currency)),
      strategy: inputs.strategy === 'snowball' ? 'snowball' : 'avalanche'
    }
  }
  if (t === 'monthly_budget') {
    return {
      income: str(toMajor(inputs.incomeMinor, currency)),
      essential: str(toMajor(inputs.essentialMinor, currency)),
      discretionary: str(toMajor(inputs.discretionaryMinor, currency)),
      savings_goal: str(toMajor(inputs.savingsGoalMinor, currency)),
      extra_debt: str(toMajor(inputs.extraDebtMinor, currency))
    }
  }
  if (t === 'affordability') {
    return {
      income: str(toMajor(inputs.monthlyIncomeMinor, currency)),
      essential: str(toMajor(inputs.essentialExpensesMinor, currency)),
      other_obligations: str(toMajor(inputs.otherObligationsMinor, currency)),
      purchase_price: str(toMajor(inputs.purchasePriceMinor, currency)),
      down_payment: str(toMajor(inputs.downPaymentMinor, currency)),
      monthly_payment: str(toMajor(inputs.monthlyPaymentMinor, currency)),
      available_cash: str(toMajor(inputs.availableCashMinor, currency)),
      emergency_buffer: str(toMajor(inputs.emergencyBufferMinor, currency))
    }
  }
  if (t === 'emergency_fund') {
    return {
      essential_monthly: str(toMajor(inputs.essentialMonthlyMinor, currency)),
      target_months: str(inputs.targetMonths ?? 6),
      current_savings: str(toMajor(inputs.currentSavingsMinor, currency)),
      monthly_contribution: str(toMajor(inputs.monthlyContributionMinor, currency)),
      annual_return: bpsToPercent(inputs.annualReturnBps)
    }
  }
  if (t === 'what_if') {
    return {
      starting_balance: str(toMajor(inputs.startingBalanceMinor, currency)),
      base_income: str(toMajor(inputs.baseIncomeMinor, currency)),
      base_expenses: str(toMajor(inputs.baseExpensesMinor, currency)),
      income_change: str(toMajor(inputs.incomeChangeMinor, currency)),
      recurring_expense_change: str(toMajor(inputs.recurringExpenseChangeMinor, currency)),
      one_time_expense: str(toMajor(inputs.oneTimeExpenseMinor, currency)),
      months: str(inputs.months ?? 12),
      annual_return: bpsToPercent(inputs.annualReturnBps)
    }
  }
  return {}
}

function selectType(value) {
  if (!SIMULATION_TYPES.some(item => item.value === value)) return
  if (lockedType.value && value !== lockedType.value) return
  type.value = value
  formError.value = ''
  if (!prefilled.has(value)) applyDefaults(value)
}

function useMyNumbers() {
  if (!defaults.value) return
  applyDefaults(type.value)
  ui.notify('Form filled with your latest numbers', 'info')
}

function addDebtRow() {
  forms.debt_payoff.debts.push({ name: '', balance: '', rate: '', minimum: '' })
}

async function loadScenarios({ silent = false } = {}) {
  try {
    scenarios.value = await listScenarios({ limit: 60 })
  } catch (error) {
    if (!silent) ui.notify(error?.message || 'Saved scenarios could not be loaded.', 'error')
  }
}

async function load() {
  loading.value = true
  try {
    const [defaultsRow] = await Promise.all([getSimulationDefaults(), loadScenarios()])
    defaults.value = defaultsRow
    applyDefaults(type.value)
    loaded.value = true
  } catch (error) {
    console.error('[Dawn Planner] Simulator load failed:', error)
    ui.notify(error?.message || 'The simulator could not be initialized.', 'error')
  } finally {
    loading.value = false
  }
}

async function saveCurrent() {
  formError.value = ''
  if (!preview.value.ok) {
    formError.value = preview.value.error || 'Fix the inputs before saving.'
    return
  }
  if (!scenarioName.value) {
    formError.value = 'Give this scenario a name.'
    return
  }
  saving.value = true
  try {
    await saveScenario({
      name: scenarioName.value,
      type: type.value,
      inputs: serializeInputs(type.value),
      notes: scenarioNotes.value,
      is_favorite: saveFavorite.value
    })
    scenarioName.value = ''
    scenarioNotes.value = ''
    saveFavorite.value = false
    await loadScenarios({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not save the scenario.'
  } finally {
    saving.value = false
  }
}

function loadScenario(scenario) {
  if (!SIMULATION_TYPES.some(item => item.value === scenario.type)) return
  if (lockedType.value && scenario.type !== lockedType.value) return
  type.value = scenario.type
  const restored = formFromCanonical(scenario.type, scenario.inputs)
  if (scenario.type === 'debt_payoff') {
    forms.debt_payoff.debts = restored.debts
    forms.debt_payoff.extra_monthly = restored.extra_monthly
    forms.debt_payoff.strategy = restored.strategy
  } else {
    Object.assign(forms[scenario.type], restored)
  }
  prefilled.add(scenario.type)
  formError.value = ''
  ui.notify(`Opened ${scenario.name}`, 'info')
  if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
}

async function toggleFavorite(scenario) {
  try {
    await toggleScenarioFavorite(scenario.id)
    await loadScenarios({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not update the scenario.', 'error')
  }
}

async function removeScenario(scenario) {
  try {
    await deleteScenario(scenario.id)
    await loadScenarios({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not delete the scenario.', 'error')
  }
}

watch(() => route.query.type, () => {
  const locked = lockedType.value
  if (!locked || type.value === locked) return
  type.value = locked
  formError.value = ''
  if (!prefilled.has(locked)) applyDefaults(locked)
})
watch(() => ui.tick, () => loadScenarios({ silent: true }))
onMounted(() => load())
</script>

<style scoped>
.page-loading { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 36px 16px; }
.type-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
.type-grid--single { grid-template-columns: 1fr; }
.type-btn { padding: 11px 12px; border-radius: 18px; background: var(--surface); box-shadow: var(--clay-out); font-weight: 700; font-size: 0.84rem; color: var(--text); }
.type-btn--active { background: var(--mint); box-shadow: var(--clay-inset); }
.debt-row { display: grid; gap: 6px; padding: 10px; border-radius: 16px; background: var(--surface-muted); box-shadow: var(--clay-inset); }
.debt-grid { display: grid; grid-template-columns: 1.2fr 0.8fr 1fr; gap: 6px; }
.debt-grid .field-input { padding-left: 8px; padding-right: 8px; }
.result-card { background: var(--surface); }
.result-headline { font-size: 1.08rem; font-weight: 800; line-height: 1.3; margin: 2px 0 10px; }
.fig-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.fig-grid > div { padding: 8px 10px; border-radius: 14px; background: var(--surface-muted); }
.warn-list { margin: 10px 0 0; padding-left: 18px; display: grid; gap: 4px; font-size: 0.78rem; color: var(--text-soft); }
.plan-list { display: grid; gap: 8px; }
.plan-card { padding: 10px 12px; border-radius: 16px; background: var(--surface-muted); box-shadow: var(--clay-inset); }
.plan-card--chosen { outline: 2px solid var(--mint-strong); }
.schedule-box { margin-top: 10px; padding: 10px 12px; border-radius: 16px; background: var(--surface-muted); box-shadow: var(--clay-inset); }
.schedule-row { display: flex; justify-content: space-between; padding: 3px 0; }
.chip { display: inline-flex; align-items: center; gap: 4px; }
.danger-link { color: var(--negative); }
</style>
