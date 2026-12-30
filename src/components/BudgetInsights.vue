<template>
  <div class="insights">
    <!-- Initial loading -->
    <ClayCard v-if="loading && !data" padding="lg" class="state-card">
      <div class="state-center">
        <div class="boot-spinner"></div>
        <p class="tiny">Loading budget insights…</p>
      </div>
    </ClayCard>

    <!-- Error with no data yet -->
    <ClayCard v-else-if="error && !data" padding="lg" class="state-card">
      <div class="state-center">
        <CircleAlert :size="28" />
        <p class="list-title">Couldn't load insights</p>
        <p class="tiny">{{ error }}</p>
        <button type="button" class="btn btn-soft btn-sm" @click="load()">
          <RefreshCw :size="15" /> Try again
        </button>
      </div>
    </ClayCard>

    <div v-else-if="data" class="stack">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <!-- Hero -->
      <ClayCard padding="lg" tone="peach">
        <div class="row-between" style="align-items: flex-start; gap: 10px">
          <div class="grow">
            <p class="eyebrow">Budget Insights · {{ monthLabel }}</p>
            <p class="hero-title">{{ heroTitle }}</p>
            <p class="tiny hero-sub">{{ heroSubtitle }}</p>
          </div>
          <span class="icon-bubble icon-bubble--pastel">
            <Sparkles :size="20" />
          </span>
        </div>
        <div class="row wrap" style="gap: 8px; margin-top: 12px">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="busyKey === 'generate-plan' || planApplying"
            @click="openPlan()"
          >
            <LoaderCircle v-if="busyKey === 'generate-plan'" :size="15" class="spin" />
            <Sparkles v-else :size="15" />
            {{ hasPendingPlan ? 'Review budget plan' : 'Generate budget plan' }}
          </button>
          <button type="button" class="btn btn-soft btn-sm" @click="profileOpen = true">
            <Pencil :size="15" /> Edit profile
          </button>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="busyKey === 'refresh'" @click="refreshAll()">
            <LoaderCircle v-if="refreshing" :size="15" class="spin" />
            <RefreshCw v-else :size="15" />
            Refresh
          </button>
        </div>
      </ClayCard>

      <!-- Overview stats -->
      <div class="stat-grid">
        <StatTile
          label="Monthly income"
          :value="money(monthlyIncome)"
          :icon="Wallet"
          tone="mint"
          :badge="incomeBadge"
          :hint="incomeHint"
        />
        <StatTile
          label="Budgeted"
          :value="money(budgetSummary.totalBudget)"
          :icon="WalletCards"
          tone="butter"
          :badge="budgetSummary.totalBudget > 0 ? `${Math.round(budgetSummary.utilization)}% used` : 'No budget'"
          :hint="budgetSummary.totalBudget > 0 ? `Spent ${money(budgetSummary.totalSpent)}` : 'Set or generate a plan'"
        />
        <StatTile
          label="Spent this month"
          :value="money(analysis.expenses)"
          :icon="ReceiptText"
          tone="rose"
          :badge="`${analysis.transactionCount} entr${analysis.transactionCount === 1 ? 'y' : 'ies'}`"
          :hint="analysis.daysElapsed > 0 ? `${money(analysis.dailyAverage)}/day` : 'Month not started'"
        />
        <StatTile
          :label="forecast.isComplete ? 'Actual spending' : 'Projected month-end'"
          :value="money(forecast.isComplete ? forecast.actualSpending : forecast.projectedSpending)"
          :icon="TrendingUp"
          tone="sky"
          :badge="forecast.isComplete ? 'Actual' : 'Estimate'"
          :hint="forecastHint"
        />
      </div>

      <!-- Savings progress -->
      <ClayCard padding="md" class="stack-sm">
        <div class="row-between" style="align-items: flex-start">
          <div>
            <p class="eyebrow">Savings</p>
            <h2 class="section-title" style="font-size: 1.05rem">Savings progress</h2>
          </div>
          <button type="button" class="text-link" @click="profileOpen = true">Edit profile</button>
        </div>
        <template v-if="savingsProgress.target > 0">
          <div class="row-between">
            <p class="savings-value">
              {{ money(savingsProgress.saved) }}
              <span class="tiny">of {{ money(savingsProgress.target) }}</span>
            </p>
            <span class="badge badge--mint">{{ Math.round(savingsProgress.percent) }}%</span>
          </div>
          <ProgressBar :value="savingsProgress.percent" :height="8" color="var(--mint)" aria-label="Savings goal progress" />
          <p class="tiny">
            {{ money(savingsProgress.remaining) }} to go ·
            {{ savingsProgress.source === 'goals' ? 'from your savings goals' : 'from your financial profile' }}
          </p>
          <p v-if="monthlySavingsGoal > 0" class="tiny">
            Monthly savings goal: <span class="strong">{{ money(monthlySavingsGoal) }}</span>
          </p>
        </template>
        <p v-else class="tiny">
          No savings target yet. Add a monthly goal or target in your profile, or create a savings goal in the Savings
          tab, to track progress here.
        </p>
      </ClayCard>

      <!-- Categories -->
      <section class="stack-sm">
        <div class="row-between" style="align-items: flex-end">
          <div>
            <p class="eyebrow">Spending</p>
            <h2 class="section-title">Category budgets</h2>
          </div>
          <p class="tiny" style="text-align: right">
            {{ budgetSummary.totalBudget > 0 ? `${Math.round(budgetSummary.utilization)}% of ${money(budgetSummary.totalBudget)} used` : 'No budgets set yet' }}
          </p>
        </div>
        <div class="cat-grid">
          <ClayCard v-for="cat in categories" :key="cat.category" padding="sm" class="category-card">
            <div class="row-start" style="gap: 9px">
              <span class="icon-bubble icon-bubble--sm" :style="{ background: cat.color, color: 'var(--tone-ink)' }">
                <AppIcon :name="cat.icon" :size="16" />
              </span>
              <div class="grow">
                <p class="list-title category-name">{{ cat.category }}</p>
                <p class="tiny">{{ cat.essential ? 'Essential' : 'Discretionary' }}</p>
              </div>
            </div>
            <div class="row-between" style="margin-top: 8px; align-items: flex-end; gap: 6px">
              <div class="grow">
                <p class="cat-amount">{{ money(cat.spent) }}</p>
                <p class="tiny">{{ cat.budget > 0 ? `of ${money(cat.budget)}` : 'spent' }}</p>
              </div>
              <span class="badge" :class="catStatus(cat.status).cls">{{ catStatus(cat.status).label }}</span>
            </div>
            <ProgressBar
              v-if="cat.budget > 0"
              :value="cat.utilizationPercent"
              :height="7"
              :color="cat.status === 'over' ? 'var(--danger)' : cat.color"
              style="margin-top: 8px"
              :aria-label="`${cat.category} budget used`"
            />
            <p class="tiny" style="margin-top: 6px">
              <template v-if="cat.budget > 0">
                <template v-if="cat.status === 'over'">Over by {{ money(cat.spent - cat.budget) }}</template>
                <template v-else>{{ money(cat.remaining) }} left</template>
              </template>
              <template v-else-if="cat.hasPlanAllocation">Plan suggests {{ money(cat.planned) }}</template>
              <template v-else>No budget set</template>
            </p>
          </ClayCard>
        </div>
      </section>

      <!-- Forecast -->
      <ClayCard padding="md" class="stack-sm">
        <div class="row-between" style="align-items: flex-start">
          <div>
            <p class="eyebrow">Forecast</p>
            <h2 class="section-title" style="font-size: 1.05rem">
              {{ forecast.isComplete ? 'Completed month' : 'Month-end spending' }}
            </h2>
          </div>
          <span class="badge" :class="confidenceClass(forecast.confidence?.level)">
            {{ forecast.confidence?.label || (forecast.isComplete ? 'Actual' : 'Estimate') }}
          </span>
        </div>

        <template v-if="forecast.isComplete">
          <div>
            <p class="forecast-value">{{ money(forecast.actualSpending) }}</p>
            <p class="tiny">Actual recorded spending for {{ monthLabel }}.</p>
          </div>
          <p v-if="forecast.hasBudget && forecast.expectedOverspend > 0" class="forecast-alert forecast-alert--over">
            <TrendingUp :size="16" style="flex-shrink: 0; margin-top: 1px" />
            <span>This month ended over budget by <strong>{{ money(forecast.expectedOverspend) }}</strong>.</span>
          </p>
          <p v-else-if="forecast.hasBudget" class="forecast-alert forecast-alert--ok">
            <ShieldCheck :size="16" style="flex-shrink: 0; margin-top: 1px" />
            <span>This month ended within budget with <strong>{{ money(forecast.expectedRemaining) }}</strong> left.</span>
          </p>
        </template>

        <template v-else>
          <div class="forecast-compare">
            <div class="forecast-cell">
              <span class="forecast-label">Actual so far</span>
              <span class="forecast-cell__value">{{ money(forecast.actualSpending) }}</span>
            </div>
            <div class="forecast-cell forecast-cell--est">
              <span class="forecast-label">Projected month-end</span>
              <span class="forecast-cell__value">{{ money(forecast.projectedSpending) }}</span>
            </div>
            <div v-if="forecast.hasBudget" class="forecast-cell">
              <span class="forecast-label">Budget</span>
              <span class="forecast-cell__value">{{ money(forecast.budgetLimit) }}</span>
            </div>
          </div>

          <p v-if="forecast.hasBudget && forecast.expectedOverspend > 0" class="forecast-alert forecast-alert--over">
            <TrendingUp :size="16" style="flex-shrink: 0; margin-top: 1px" />
            <span>
              Projected over budget by <strong>{{ money(forecast.expectedOverspend) }}</strong> — an estimate, not a final
              amount.
            </span>
          </p>
          <p v-else-if="forecast.hasBudget" class="forecast-alert forecast-alert--ok">
            <ShieldCheck :size="16" style="flex-shrink: 0; margin-top: 1px" />
            <span>
              Projected to stay under budget with <strong>{{ money(forecast.expectedRemaining) }}</strong> left — an
              estimate.
            </span>
          </p>
          <p v-else class="form-note" style="margin-bottom: 0">
            <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
            <span>No budget is set for {{ monthLabel }}, so projected overspend is not calculated.</span>
          </p>

          <div class="forecast-breakdown">
            <div class="row-between tiny">
              <span>Day-to-day spending so far</span>
              <span class="strong">{{ money(forecast.breakdown.variableActual) }}</span>
            </div>
            <div v-if="forecast.breakdown.recurringSpent > 0" class="row-between tiny">
              <span>Recurring transactions paid</span>
              <span class="strong">{{ money(forecast.breakdown.recurringSpent) }}</span>
            </div>
            <div class="row-between tiny">
              <span>Projected day-to-day for {{ forecast.remainingDays }} day(s) left</span>
              <span class="strong">{{ money(forecast.breakdown.runRateRemaining) }}</span>
            </div>
            <div v-if="forecast.breakdown.upcomingRecurring > 0" class="row-between tiny">
              <span>Upcoming recurring payments</span>
              <span class="strong">{{ money(forecast.breakdown.upcomingRecurring) }}</span>
            </div>
          </div>

          <div v-if="forecast.breakdown.upcomingBills && forecast.breakdown.upcomingBills.length" class="upcoming-mini">
            <p class="eyebrow" style="margin-bottom: 4px">Bills included before month-end</p>
            <div v-for="bill in forecast.breakdown.upcomingBills" :key="bill.id" class="row-between tiny">
              <span class="grow">{{ bill.name }} · {{ date(bill.next_due_date) }}</span>
              <span class="strong">{{ money(bill.amount) }}</span>
            </div>
          </div>

          <div v-if="forecast.confidence?.reasons?.length" class="confidence-notes">
            <p class="eyebrow" style="margin-bottom: 4px">Why this confidence</p>
            <ul class="reason-list">
              <li v-for="(reason, index) in forecast.confidence.reasons" :key="index" class="tiny">{{ reason }}</li>
            </ul>
          </div>
        </template>

        <p class="form-note" style="margin-bottom: 0">
          <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>{{ forecast.disclaimer }}</span>
        </p>
      </ClayCard>

      <!-- Recommendations -->
      <section class="stack-sm">
        <div class="row-between" style="align-items: flex-end">
          <div>
            <p class="eyebrow">Advice</p>
            <h2 class="section-title">Recommendations</h2>
          </div>
          <span class="badge" :class="activeRecommendations.length ? 'badge--peach' : 'badge--mint'">
            {{ activeRecommendations.length }} active
          </span>
        </div>

        <div v-if="activeRecommendations.length" class="stack-sm">
          <ClayCard v-for="rec in activeRecommendations" :key="rec.id" padding="md">
            <div class="row-between" style="align-items: flex-start; gap: 8px">
              <span class="badge" :class="priorityMeta(rec.priority).cls">{{ priorityMeta(rec.priority).label }}</span>
              <span class="badge" :class="scoreClass(rec.confidence)">{{ Math.round((Number(rec.confidence) || 0) * 100) }}% confidence</span>
            </div>
            <p class="rec-title">{{ rec.title }}</p>
            <p class="rec-text">{{ rec.explanation }}</p>

            <div v-if="rec.potentialSavings > 0" class="rec-impact">
              <span class="rec-impact__label">{{ impactLabel(rec) }}</span>
              <span class="rec-impact__value">{{ money(rec.potentialSavings) }}</span>
              <span v-if="isEstimateImpact(rec)" class="badge badge--butter">Estimate</span>
            </div>

            <p class="tiny" style="margin-top: 8px">
              Based on {{ sourceLabel(rec.source) }} · {{ rec.category || 'General' }}
            </p>

            <div class="rec-actions">
              <button
                v-if="isProfileRec(rec)"
                type="button"
                class="btn btn-soft btn-sm"
                @click="profileOpen = true"
              >
                <Pencil :size="14" /> Edit profile
              </button>
              <button
                v-else-if="isBudgetRec(rec)"
                type="button"
                class="btn btn-soft btn-sm"
                :disabled="busyKey === 'generate-plan' || planApplying"
                @click="openPlan()"
              >
                <Sparkles :size="14" /> {{ hasPendingPlan ? 'Review plan' : 'Generate plan' }}
              </button>
              <template v-else-if="rec.type === 'upcoming_bill'">
                <button
                  type="button"
                  class="btn btn-soft btn-sm"
                  :disabled="busyKey === `pay-${rec.supportingData?.billId}`"
                  @click="payBill(rec.supportingData?.billId)"
                >
                  <LoaderCircle v-if="busyKey === `pay-${rec.supportingData?.billId}`" :size="14" class="spin" />
                  <Check v-else :size="14" /> Mark paid
                </button>
                <button type="button" class="btn btn-ghost btn-sm" @click="billsOpen = true">
                  <CalendarClock :size="14" /> Manage bills
                </button>
              </template>
              <button
                v-else-if="rec.type === 'subscription_review'"
                type="button"
                class="btn btn-soft btn-sm"
                @click="billsOpen = true"
              >
                <CalendarClock :size="14" /> Manage bills
              </button>
              <button
                v-else-if="rec.type === 'recurring_suggestion'"
                type="button"
                class="btn btn-soft btn-sm"
                :disabled="busyKey === `track-${rec.id}`"
                @click="trackRecurring(rec)"
              >
                <LoaderCircle v-if="busyKey === `track-${rec.id}`" :size="14" class="spin" />
                <Repeat v-else :size="14" /> Track as bill
              </button>

              <button
                v-if="!hasContext(rec)"
                type="button"
                class="btn btn-soft btn-sm"
                :disabled="busyKey === `rec-${rec.id}-accepted`"
                @click="setRecStatus(rec, 'accepted')"
              >
                <CheckCircle2 :size="14" /> Accept
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="busyKey === `rec-${rec.id}-completed`"
                @click="setRecStatus(rec, 'completed')"
              >
                <Check :size="14" /> Done
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="busyKey === `rec-${rec.id}-dismissed`"
                @click="setRecStatus(rec, 'dismissed')"
              >
                <X :size="14" /> Dismiss
              </button>
            </div>
          </ClayCard>
        </div>
        <ClayCard v-else padding="md">
          <EmptyState
            :icon="Lightbulb"
            title="No active recommendations"
            text="As you record spending, pay bills and update your profile, personalized suggestions will appear here. Tap Refresh to check again."
          />
        </ClayCard>

        <div v-if="resolvedRecommendations.length" class="resolved-section">
          <button
            type="button"
            class="resolved-toggle"
            :aria-expanded="showResolved"
            @click="showResolved = !showResolved"
          >
            <span class="resolved-toggle__label">Resolved &amp; dismissed ({{ resolvedRecommendations.length }})</span>
            <component :is="showResolved ? ChevronUp : ChevronDown" :size="18" />
          </button>
          <div v-if="showResolved" class="stack-sm" style="margin-top: 8px">
            <div v-for="rec in resolvedRecommendations" :key="rec.id" class="resolved-row">
              <div class="grow">
                <p class="list-title">{{ rec.title }}</p>
                <p class="tiny">
                  {{ recStatusMeta(rec.status).label }}<template v-if="rec.resolved_at"> · {{ dateTime(rec.resolved_at) }}</template>
                </p>
              </div>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="busyKey === `rec-${rec.id}-active`"
                @click="setRecStatus(rec, 'active')"
              >
                <LoaderCircle v-if="busyKey === `rec-${rec.id}-active`" :size="14" class="spin" />
                <RotateCcw v-else :size="14" /> Reopen
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- Recurring bills -->
      <ClayCard padding="md" class="stack-sm">
        <div class="row-between" style="align-items: flex-start">
          <div>
            <p class="eyebrow">Recurring bills</p>
            <h2 class="section-title" style="font-size: 1.05rem">Upcoming payments</h2>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="billsOpen = true">
            <CalendarClock :size="15" /> Manage bills
          </button>
        </div>
        <p class="tiny">
          {{ activeBillsCount }} active bill{{ activeBillsCount === 1 ? '' : 's' }}<template v-if="activeBillsCount > 0">
            · about {{ money(monthlyBillsTotal) }} a month</template>
        </p>

        <div v-if="upcoming.length" class="stack-sm">
          <div v-for="bill in upcoming" :key="bill.id" class="bill-row">
            <span class="icon-bubble icon-bubble--sm" :style="{ background: meta(bill.category).color, color: 'var(--tone-ink)' }">
              <AppIcon :name="meta(bill.category).icon" :size="15" />
            </span>
            <div class="grow">
              <p class="list-title">{{ bill.name }}</p>
              <p class="tiny">
                {{ money(bill.amount) }} · {{ date(bill.dueDate) }}<template v-if="bill.provider"> · {{ bill.provider }}</template>
              </p>
            </div>
            <div class="bill-row__side">
              <span class="badge" :class="billDueClass(bill)">{{ billDueLabel(bill) }}</span>
              <button
                type="button"
                class="btn btn-soft btn-sm"
                :disabled="busyKey === `pay-${bill.id}`"
                @click="payBill(bill.id)"
              >
                <LoaderCircle v-if="busyKey === `pay-${bill.id}`" :size="14" class="spin" />
                <Check v-else :size="14" /> Mark paid
              </button>
            </div>
          </div>
        </div>
        <p v-else class="tiny">No bills due in the next 14 days. Tap Manage bills to view or add repeating payments.</p>

        <div v-if="recurringCandidates.length" class="suggestions-preview">
          <p class="eyebrow" style="margin-bottom: 6px">
            Possible recurring payments ({{ recurringCandidates.length }})
          </p>
          <div class="stack-sm">
            <div v-for="candidate in recurringCandidates.slice(0, 3)" :key="candidate.key" class="suggestion-row">
              <div class="grow">
                <p class="list-title">{{ candidate.name }}</p>
                <p class="tiny">
                  {{ money(candidate.amount) }} · {{ frequencyLabel(candidate.frequency) }} ·
                  {{ candidate.occurrences }} payments · ~{{ Math.round(candidate.confidence * 100) }}%
                </p>
              </div>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="busyKey === `suggest-${candidate.key}`"
                @click="trackCandidate(candidate)"
              >
                <LoaderCircle v-if="busyKey === `suggest-${candidate.key}`" :size="14" class="spin" />
                <Repeat v-else :size="14" /> Track
              </button>
            </div>
          </div>
        </div>
      </ClayCard>

      <!-- Data sources & references -->
      <ClayCard padding="md" class="stack-sm">
        <div class="row-between" style="gap: 10px; align-items: flex-start">
          <div class="grow">
            <p class="eyebrow">Data sources</p>
            <h2 class="section-title" style="font-size: 1.05rem">Integrations &amp; references</h2>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="openImport('')">
            <Upload :size="15" /> Import CSV
          </button>
        </div>
        <p class="tiny">
          Insights come from data stored on this device. Verified connectors and CSV imports add reference data only — it
          is clearly labelled and never mixed with your actual spending. Sources without a verified connector stay pending.
        </p>
        <div class="location-row">
          <span class="icon-bubble icon-bubble--sm"><MapPin :size="15" /></span>
          <div class="grow">
            <p class="eyebrow" style="margin: 0">Reference location</p>
            <p class="list-title">{{ locationLabel }}</p>
            <p class="tiny">Used for PSA CPI and Open Prices.</p>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="locationOpen = true">
            <Pencil :size="14" /> Change
          </button>
        </div>
        <div class="row wrap" style="gap: 6px">
          <span class="badge badge--mint">{{ integrations.connectedCount }} connected</span>
          <span class="badge">{{ integrations.pendingCount }} pending</span>
          <span v-if="integrations.errorCount" class="badge badge--rose">{{ integrations.errorCount }} error</span>
        </div>
        <p v-if="integrations.lastSyncAt" class="tiny">Last sync: {{ dateTime(integrations.lastSyncAt) }}</p>

        <div class="source-list">
          <div v-for="source in integrations.sources" :key="source.key" class="source-row">
            <span class="icon-bubble icon-bubble--sm"><Link2 :size="15" /></span>
            <div class="grow">
              <div class="row-between" style="gap: 6px; align-items: flex-start">
                <p class="list-title">{{ source.name }}</p>
                <span class="badge" :class="integrationStatusMeta(source).cls">{{ integrationStatusMeta(source).label }}</span>
              </div>
              <p class="tiny">{{ source.description }}</p>
              <p v-if="source.last_sync" class="tiny">
                Last run: {{ source.last_sync.status }} · {{ source.last_sync.records }} record{{ source.last_sync.records === 1 ? '' : 's' }}
                <template v-if="source.last_sync.finished_at"> · {{ dateTime(source.last_sync.finished_at) }}</template>
              </p>
              <p v-if="source.last_error" class="tiny" style="color: var(--danger)">{{ source.last_error }}</p>
              <div class="source-actions">
                <button
                  v-if="source.key === 'psa_openstat'"
                  type="button"
                  class="btn btn-soft btn-sm"
                  :disabled="Boolean(busyKey)"
                  @click="syncSource(source)"
                >
                  <LoaderCircle v-if="busyKey === 'sync-psa_openstat'" :size="14" class="spin" />
                  <RefreshCw v-else :size="14" />
                  {{ busyKey === 'sync-psa_openstat' ? 'Syncing…' : 'Sync CPI' }}
                </button>
                <button
                  v-if="source.key === 'open_prices'"
                  type="button"
                  class="btn btn-soft btn-sm"
                  :disabled="Boolean(busyKey)"
                  @click="syncSource(source)"
                >
                  <LoaderCircle v-if="busyKey === 'sync-open_prices'" :size="14" class="spin" />
                  <RefreshCw v-else :size="14" />
                  {{ busyKey === 'sync-open_prices' ? 'Syncing…' : 'Sync prices' }}
                </button>
                <button
                  v-if="source.key === 'open_food_facts'"
                  type="button"
                  class="btn btn-soft btn-sm"
                  :disabled="Boolean(busyKey)"
                  @click="lookupOpen = true"
                >
                  <Search :size="14" /> Look up product
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  :disabled="Boolean(busyKey)"
                  @click="openImport(source.key)"
                >
                  <Upload :size="14" /> Import CSV
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="benchmark-block">
          <div class="row-between" style="gap: 8px; align-items: center">
            <p class="eyebrow" style="margin: 0">Reference benchmarks</p>
            <button type="button" class="text-link" @click="openImport('')">
              <Upload :size="14" /> Import CSV
            </button>
          </div>
          <p v-if="!benchmarks.length" class="tiny">
            No reference benchmarks imported yet. Benchmarks are optional reference figures, clearly labelled and never
            mixed with your actual spending. Sync Open Prices or import a CSV to add some.
          </p>
          <template v-else>
            <p class="tiny" style="margin: 4px 0 6px">Reference data only — never mixed with your actual spending.</p>
            <div class="stack-sm">
              <div
                v-for="(benchmark, index) in visibleBenchmarks"
                :key="benchmark.id || `${benchmark.category}-${benchmark.period}-${index}`"
                class="benchmark-row"
              >
                <div class="benchmark-head">
                  <span class="icon-bubble icon-bubble--sm" :style="{ background: meta(benchmark.category).color, color: 'var(--tone-ink)' }">
                    <AppIcon :name="meta(benchmark.category).icon" :size="15" />
                  </span>
                  <div class="grow">
                    <p class="list-title benchmark-title">{{ benchmark.item || benchmark.category }}</p>
                    <p class="tiny">
                      {{ benchmark.category }}<template v-if="benchmark.region"> · {{ benchmark.region }}</template> ·
                      {{ benchmark.period }} · {{ benchmark.source_name }}
                      <template v-if="benchmark.ageDays !== null && benchmark.ageDays !== undefined"> · {{ benchmark.ageDays }}d old</template>
                    </p>
                  </div>
                  <button
                    v-if="benchmark.id"
                    type="button"
                    class="icon-btn icon-btn--sm benchmark-remove"
                    aria-label="Remove reference benchmark"
                    :disabled="Boolean(busyKey)"
                    @click="removeBenchmark(benchmark)"
                  >
                    <LoaderCircle v-if="busyKey === `benchmark-${benchmark.id}`" :size="14" class="spin" />
                    <Trash2 v-else :size="14" />
                  </button>
                </div>
                <div class="benchmark-foot">
                  <p class="benchmark-amount">
                    <span class="strong">{{ number(benchmark.value, 2) }}</span>
                    <span v-if="benchmark.unit" class="tiny">{{ benchmark.unit }}</span>
                  </p>
                  <span class="badge" :class="freshnessMeta(benchmark).cls">{{ freshnessMeta(benchmark).label }}</span>
                </div>
              </div>
            </div>
            <button
              v-if="benchmarks.length > BENCHMARK_PREVIEW_LIMIT"
              type="button"
              class="btn btn-ghost btn-sm show-more-btn"
              @click="showAllBenchmarks = !showAllBenchmarks"
            >
              {{ showAllBenchmarks ? 'Show fewer benchmarks' : `Show all ${benchmarks.length} benchmarks` }}
            </button>
          </template>
        </div>
      </ClayCard>
    </div>

    <BudgetProfileSheet v-model="profileOpen" @saved="onProfileSaved" />
    <BudgetPlanSheet v-model="planOpen" :plan="sheetPlan" :applying="planApplying" @apply="applyPlan" />
    <RecurringBillsSheet v-model="billsOpen" />
    <BenchmarkImportSheet v-model="importOpen" :initial-source-key="importSourceKey" @imported="onBenchmarksImported" />
    <ProductLookupSheet v-model="lookupOpen" @updated="onLookupUpdated" />
    <LocationSheet v-model="locationOpen" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import {
  Sparkles, RefreshCw, LoaderCircle, CircleAlert, Check, X, Pencil, CalendarClock, Lightbulb,
  TrendingUp, Wallet, ReceiptText, WalletCards, ShieldCheck, Info, RotateCcw, CheckCircle2,
  ChevronDown, ChevronUp, Repeat, Link2, Search, Upload, Trash2, MapPin
} from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import StatTile from 'src/components/StatTile.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AppIcon from 'src/components/AppIcon.vue'
import BudgetProfileSheet from 'src/components/BudgetProfileSheet.vue'
import BudgetPlanSheet from 'src/components/BudgetPlanSheet.vue'
import RecurringBillsSheet from 'src/components/RecurringBillsSheet.vue'
import BenchmarkImportSheet from 'src/components/BenchmarkImportSheet.vue'
import ProductLookupSheet from 'src/components/ProductLookupSheet.vue'
import LocationSheet from 'src/components/LocationSheet.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useFormat } from 'src/composables/useFormat'
import { BILL_FREQUENCIES, normalizeMonthlyAmount } from 'src/utils/budgetEngine'
import { categoryMeta } from 'src/utils/budgetCategories'
import { shortPsaLocationLabel } from 'src/utils/connectors'
import {
  getInsights,
  generateBudgetPlan,
  acceptBudgetPlan,
  generateRecommendationsForMonth,
  updateRecommendationStatus
} from 'src/services/BudgetIntelligenceService'
import { deleteBenchmark, syncIntegration } from 'src/services/IntegrationService'
import { markBillPaid, createBillFromSuggestion } from 'src/services/RecurringBillService'

const props = defineProps({
  month: { type: String, required: true }
})

const ui = useUiStore()
const settings = useSettingsStore()
const { money, date, dateTime, number } = useFormat()

const data = ref(null)
const loading = ref(true)
const refreshing = ref(false)
const error = ref('')
let loadSeq = 0

const profileOpen = ref(false)
const planOpen = ref(false)
const sheetPlan = ref(null)
const planApplying = ref(false)
const billsOpen = ref(false)
const importOpen = ref(false)
const importSourceKey = ref('')
const lookupOpen = ref(false)
const locationOpen = ref(false)
const busyKey = ref('')
const showResolved = ref(false)
const showAllBenchmarks = ref(false)
const BENCHMARK_PREVIEW_LIMIT = 8

const PRIORITY_META = {
  critical: { label: 'Critical', cls: 'badge--rose' },
  high: { label: 'High priority', cls: 'badge--peach' },
  medium: { label: 'Medium priority', cls: 'badge--butter' },
  low: { label: 'Low priority', cls: 'badge--sky' }
}

const SOURCE_LABELS = {
  personal_history: 'your spending history',
  financial_profile: 'your financial profile',
  recurring_bills: 'your recurring bills',
  expense_history: 'your expense history'
}

const IMPACT_LABELS = {
  budget_deficit: 'Gap to income',
  income_over: 'Over income by',
  category_overspend: 'Over budget by',
  plan_overspend: 'Above planned by',
  forecast_overspend: 'Projected over by',
  unusual_increase: 'Above recent average by',
  savings_behind: 'Gap to savings goal'
}

const CATEGORY_STATUS = {
  over: { label: 'Over budget', cls: 'badge--rose' },
  near: { label: 'Near limit', cls: 'badge--butter' },
  on_track: { label: 'On track', cls: 'badge--mint' },
  unbudgeted: { label: 'Unbudgeted', cls: 'badge--sky' },
  unset: { label: 'No budget', cls: '' }
}

const REC_STATUS = {
  accepted: { label: 'Accepted', cls: 'badge--mint' },
  completed: { label: 'Completed', cls: 'badge--sky' },
  dismissed: { label: 'Dismissed', cls: '' }
}

const PROFILE_REC_TYPES = ['profile_incomplete', 'no_savings_goal', 'emergency_fund', 'savings_behind']
const BUDGET_REC_TYPES = ['budget_missing', 'budget_deficit']
const CONTEXT_REC_TYPES = [
  ...PROFILE_REC_TYPES,
  ...BUDGET_REC_TYPES,
  'upcoming_bill',
  'subscription_review',
  'recurring_suggestion'
]

const monthLabel = computed(() => {
  const [year, mon] = String(props.month || '').split('-').map(Number)
  if (!year || !mon) return String(props.month || '')
  return new Date(year, mon - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
})

const forecast = computed(() => data.value?.forecast || {
  isComplete: false,
  isProjection: true,
  actualSpending: 0,
  projectedSpending: 0,
  budgetLimit: 0,
  hasBudget: false,
  expectedOverspend: 0,
  expectedRemaining: 0,
  daysElapsed: 0,
  totalDays: 0,
  remainingDays: 0,
  confidence: { level: 'low', score: 0, label: 'No data', reasons: [] },
  breakdown: { variableActual: 0, recurringSpent: 0, runRateRemaining: 0, upcomingRecurring: 0, upcomingBills: [] },
  disclaimer: ''
})

const analysis = computed(() => data.value?.analysis || {
  expenses: 0,
  income: 0,
  transactionCount: 0,
  daysElapsed: 0,
  dailyAverage: 0
})

const budgetSummary = computed(() => data.value?.budgetSummary || {
  totalBudget: 0,
  totalSpent: 0,
  remaining: 0,
  utilization: 0,
  categories: []
})

const categories = computed(() => data.value?.categories || [])
const monthlyIncome = computed(() => Number(data.value?.monthlyIncome) || 0)
const incomeSource = computed(() => data.value?.incomeSource || 'none')
const profileIncomplete = computed(() => monthlyIncome.value <= 0)
const monthlySavingsGoal = computed(() => Number(data.value?.profile?.monthly_savings_goal) || 0)
const savingsProgress = computed(() => data.value?.savingsProgress || {
  target: 0, saved: 0, percent: 0, remaining: 0, source: 'none'
})

const activeRecommendations = computed(() => data.value?.activeRecommendations || [])
const resolvedRecommendations = computed(() =>
  [...(data.value?.resolvedRecommendations || [])].sort((a, b) =>
    String(b.resolved_at || b.updated_at || '').localeCompare(String(a.resolved_at || a.updated_at || ''))
  )
)

const hasPendingPlan = computed(() => Boolean(data.value?.plan && data.value.plan.status !== 'accepted'))

const allBills = computed(() => data.value?.bills || [])
const upcoming = computed(() => data.value?.upcoming || [])
const recurringCandidates = computed(() => data.value?.recurringCandidates || [])
const activeBillsCount = computed(() => allBills.value.filter(bill => Number(bill.active ?? 1) === 1).length)
const monthlyBillsTotal = computed(() => allBills.value
  .filter(bill => Number(bill.active ?? 1) === 1)
  .reduce((sum, bill) => sum + normalizeMonthlyAmount(bill.amount, bill.frequency), 0)
)

const integrations = computed(() => data.value?.integrations || {
  sources: [], connectedCount: 0, pendingCount: 0, errorCount: 0, lastSyncAt: null
})
const benchmarks = computed(() => data.value?.benchmarks || [])
const locationLabel = computed(() => {
  const location = settings.location
  const label = location && typeof location === 'object' && location.label ? location.label : 'Philippines'
  return shortPsaLocationLabel(label) || 'Philippines'
})
const visibleBenchmarks = computed(() => (
  showAllBenchmarks.value ? benchmarks.value : benchmarks.value.slice(0, BENCHMARK_PREVIEW_LIMIT)
))

const incomeBadge = computed(() => {
  if (incomeSource.value === 'profile') return 'Profile'
  if (incomeSource.value === 'transactions') return 'Recorded'
  return 'Not set'
})

const incomeHint = computed(() => {
  const recorded = Number(analysis.value.income) || 0
  return recorded > 0 ? `Recorded this month: ${money(recorded)}` : 'Used for plans & forecasts'
})

const forecastHint = computed(() => {
  if (forecast.value.isComplete) return 'Month is complete'
  return `${forecast.value.daysElapsed} of ${forecast.value.totalDays} days elapsed`
})

const heroTitle = computed(() => {
  if (profileIncomplete.value) return 'Add your income to unlock planning'
  if (hasPendingPlan.value) return 'Your budget plan is ready to review'
  if (!analysis.value.expenses) return 'A clear month starts here'
  return 'Your money at a glance'
})

const heroSubtitle = computed(() => {
  if (profileIncomplete.value) {
    return 'Budget generation, savings planning and forecasts need your monthly income. Everything stays on this device.'
  }
  if (hasPendingPlan.value) {
    return 'Generated from your income, bills and recorded spending. Nothing changes until you apply it.'
  }
  if (!analysis.value.expenses) {
    return 'Record expenses or generate a budget plan to see spending insights and recommendations.'
  }
  if (forecast.value.hasBudget && forecast.value.expectedOverspend > 0) {
    return forecast.value.isComplete
      ? `This month ended ${money(forecast.value.expectedOverspend)} over budget.`
      : `Projected to exceed your budget by ${money(forecast.value.expectedOverspend)} by month end — an estimate.`
  }
  if (forecast.value.hasBudget) {
    return forecast.value.isComplete
      ? `This month stayed within your ${money(forecast.value.budgetLimit)} budget.`
      : `On pace to stay within your ${money(forecast.value.budgetLimit)} budget — an estimate.`
  }
  return `No budget set for ${monthLabel.value} yet. Generate a plan or add category budgets.`
})

// ---------- Loading ----------

async function load({ silent = false } = {}) {
  const seq = ++loadSeq
  if (!silent) loading.value = true
  refreshing.value = true
  try {
    const result = await getInsights(props.month)
    if (seq !== loadSeq) return
    data.value = result
    error.value = ''
  } catch (err) {
    if (seq !== loadSeq) return
    error.value = err?.message || 'Could not load budget insights.'
  } finally {
    if (seq === loadSeq) {
      loading.value = false
      refreshing.value = false
    }
  }
}

async function refreshRecommendations() {
  try {
    await generateRecommendationsForMonth(props.month)
  } catch (err) {
    console.warn('[Dawn Planner] Recommendation refresh failed:', err)
  }
}

async function refreshAll() {
  if (busyKey.value) return
  busyKey.value = 'refresh'
  refreshing.value = true
  try {
    await generateRecommendationsForMonth(props.month)
    await load({ silent: true })
  } catch (err) {
    notifyError(err, 'Could not refresh insights.')
  } finally {
    busyKey.value = ''
    refreshing.value = false
  }
}

function notifyError(err, fallback) {
  ui.notify(err?.message || fallback, 'error')
}

// ---------- Plan & profile actions ----------

async function openPlan() {
  if (busyKey.value === 'generate-plan') return
  if (hasPendingPlan.value) {
    sheetPlan.value = data.value.plan
    planOpen.value = true
    return
  }
  busyKey.value = 'generate-plan'
  try {
    const result = await generateBudgetPlan(props.month)
    if (!result?.stored) {
      ui.notify(result?.warnings?.[0] || 'Add your monthly income in your financial profile first.', 'info', 3600)
      profileOpen.value = true
      return
    }
    sheetPlan.value = result
    planOpen.value = true
    // Refresh advice in the background so the missing-budget note points to
    // the plan that is now waiting for review.
    refreshRecommendations().then(() => load({ silent: true }))
  } catch (err) {
    notifyError(err, 'Could not generate a budget plan.')
  } finally {
    busyKey.value = ''
  }
}

async function applyPlan() {
  if (!sheetPlan.value?.id || planApplying.value) return
  planApplying.value = true
  try {
    await acceptBudgetPlan(sheetPlan.value.id)
    planOpen.value = false
    await refreshRecommendations()
    await load({ silent: true })
  } catch (err) {
    notifyError(err, 'Could not apply the budget plan.')
  } finally {
    planApplying.value = false
  }
}

async function onProfileSaved() {
  await refreshRecommendations()
  await load({ silent: true })
}

// ---------- Recommendation actions ----------

async function setRecStatus(rec, status) {
  if (busyKey.value) return
  busyKey.value = `rec-${rec.id}-${status}`
  try {
    await updateRecommendationStatus(rec.id, status)
    await load({ silent: true })
  } catch (err) {
    notifyError(err, 'Could not update the recommendation.')
  } finally {
    busyKey.value = ''
  }
}

async function trackRecurring(rec) {
  if (busyKey.value) return
  busyKey.value = `track-${rec.id}`
  try {
    const candidate = { ...(rec.supportingData || {}), key: rec.dedupe_key }
    await createBillFromSuggestion(candidate)
    await updateRecommendationStatus(rec.id, 'completed')
    await refreshRecommendations()
    await load({ silent: true })
  } catch (err) {
    notifyError(err, 'Could not add the recurring bill.')
  } finally {
    busyKey.value = ''
  }
}

async function trackCandidate(candidate) {
  if (busyKey.value) return
  busyKey.value = `suggest-${candidate.key}`
  try {
    await createBillFromSuggestion(candidate)
    await refreshRecommendations()
    await load({ silent: true })
  } catch (err) {
    notifyError(err, 'Could not add the bill.')
  } finally {
    busyKey.value = ''
  }
}

async function payBill(billId) {
  if (busyKey.value) return
  if (!billId) {
    ui.notify('That bill could not be found. Open Manage bills to review.', 'error')
    return
  }
  busyKey.value = `pay-${billId}`
  try {
    await markBillPaid(billId)
    await refreshRecommendations()
    await load({ silent: true })
  } catch (err) {
    notifyError(err, 'Could not mark the bill as paid.')
  } finally {
    busyKey.value = ''
  }
}

// ---------- Data sources & benchmarks ----------

async function syncSource(source) {
  if (busyKey.value) return
  busyKey.value = `sync-${source.key}`
  try {
    await syncIntegration(source.key)
    await load({ silent: true })
  } catch (err) {
    notifyError(err, 'Could not sync the data source.')
    await load({ silent: true })
  } finally {
    busyKey.value = ''
  }
}

function openImport(sourceKey = '') {
  importSourceKey.value = sourceKey || ''
  importOpen.value = true
}

async function onBenchmarksImported() {
  showAllBenchmarks.value = false
  await load({ silent: true })
}

async function onLookupUpdated() {
  await load({ silent: true })
}

async function removeBenchmark(benchmark) {
  if (!benchmark?.id || busyKey.value) return
  busyKey.value = `benchmark-${benchmark.id}`
  try {
    await deleteBenchmark(benchmark.id)
    await load({ silent: true })
  } catch (err) {
    notifyError(err, 'Could not remove the benchmark.')
  } finally {
    busyKey.value = ''
  }
}

// ---------- Display helpers ----------

function meta(category) {
  return categoryMeta(category)
}

function priorityMeta(priority) {
  return PRIORITY_META[priority] || { label: priority || 'Advice', cls: '' }
}

function sourceLabel(source) {
  return SOURCE_LABELS[source] || 'local data'
}

function impactLabel(rec) {
  return IMPACT_LABELS[rec.type] || 'Estimated impact'
}

function isEstimateImpact(rec) {
  return rec.type === 'forecast_overspend' || Boolean(rec.supportingData?.isProjection)
}

function scoreClass(confidence) {
  const value = Number(confidence) || 0
  if (value >= 0.8) return 'badge--mint'
  if (value >= 0.6) return 'badge--butter'
  return 'badge--sky'
}

function confidenceClass(level) {
  if (level === 'high') return 'badge--mint'
  if (level === 'medium') return 'badge--butter'
  return 'badge--sky'
}

function catStatus(status) {
  return CATEGORY_STATUS[status] || { label: status || 'No budget', cls: '' }
}

function recStatusMeta(status) {
  return REC_STATUS[status] || { label: status || 'Resolved', cls: '' }
}

function hasContext(rec) {
  return CONTEXT_REC_TYPES.includes(rec.type)
}

function isProfileRec(rec) {
  return PROFILE_REC_TYPES.includes(rec.type)
}

function isBudgetRec(rec) {
  return BUDGET_REC_TYPES.includes(rec.type)
}

function frequencyLabel(value) {
  return BILL_FREQUENCIES.find(item => item.value === value)?.label || value || 'Monthly'
}

function billDueLabel(bill) {
  if (bill.overdue) return `Overdue · ${date(bill.dueDate)}`
  if (bill.dueToday) return 'Due today'
  if (bill.daysUntil === 1) return 'Due tomorrow'
  return `Due in ${bill.daysUntil} days`
}

function billDueClass(bill) {
  if (bill.overdue || bill.dueToday) return 'badge--rose'
  if (bill.daysUntil <= 3) return 'badge--butter'
  return 'badge--sky'
}

function integrationStatusMeta(source) {
  if (source.status === 'connected') {
    const mode = source.mode || source.config?.mode || ''
    const suffix = mode === 'csv' ? ' · CSV' : mode === 'lookup' ? ' · Lookup' : ''
    return { label: `Connected${suffix}`, cls: 'badge--mint' }
  }
  if (source.status === 'error') return { label: 'Error', cls: 'badge--rose' }
  return { label: 'Pending connector', cls: '' }
}

function freshnessMeta(benchmark) {
  if (benchmark.freshness === 'current') return { label: 'Current', cls: 'badge--mint' }
  if (benchmark.freshness === 'outdated') return { label: 'Outdated', cls: 'badge--butter' }
  return { label: 'Age unknown', cls: 'badge--sky' }
}

// ---------- Watchers ----------

watch(
  () => props.month,
  async () => {
    data.value = null
    error.value = ''
    planOpen.value = false
    sheetPlan.value = null
    profileOpen.value = false
    billsOpen.value = false
    importOpen.value = false
    lookupOpen.value = false
    locationOpen.value = false
    showAllBenchmarks.value = false
    showResolved.value = false
    loading.value = true
    await refreshRecommendations()
    await load()
  }
)

watch(
  () => ui.tick,
  () => {
    load({ silent: true })
  }
)

watch(billsOpen, async open => {
  if (open) return
  await refreshRecommendations()
  await load({ silent: true })
})

onMounted(async () => {
  await refreshRecommendations()
  await load()
})
</script>

<style scoped>
.insights {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.state-card {
  min-height: 180px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.state-center {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
  padding: 12px 8px;
  color: var(--text-soft);
}

.strong {
  font-weight: 800;
}

.hero-title {
  font-size: 1.28rem;
  font-weight: 800;
  line-height: 1.25;
  margin: 4px 0;
}

.hero-sub {
  color: var(--tone-ink-soft);
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.savings-value {
  font-size: 1.25rem;
  font-weight: 800;
  line-height: 1.2;
}

.cat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.category-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.category-name {
  font-size: 0.9rem;
}

.cat-amount {
  font-size: 0.95rem;
  font-weight: 800;
  overflow-wrap: anywhere;
  line-height: 1.2;
}

.forecast-value {
  font-size: 1.6rem;
  font-weight: 800;
  line-height: 1.15;
}

.forecast-compare {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(104px, 1fr));
  gap: 8px;
}

.forecast-cell {
  background: var(--surface-muted);
  border-radius: 14px;
  padding: 10px 12px;
  box-shadow: var(--clay-inset);
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.forecast-cell--est {
  background: var(--sky);
  color: var(--tone-ink);
  box-shadow: none;
}

.forecast-label {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-soft);
}

.forecast-cell--est .forecast-label {
  color: var(--tone-ink-soft);
}

.forecast-cell__value {
  font-size: 0.98rem;
  font-weight: 800;
  overflow-wrap: anywhere;
}

.forecast-alert {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  border-radius: 14px;
  padding: 10px 12px;
  font-size: 0.82rem;
  line-height: 1.45;
  color: var(--tone-ink);
}

.forecast-alert--over {
  background: var(--rose);
}

.forecast-alert--ok {
  background: var(--mint);
}

.forecast-breakdown {
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: var(--surface-muted);
  border-radius: 14px;
  padding: 10px 12px;
}

.upcoming-mini {
  padding-top: 6px;
  border-top: 1px solid var(--border-soft);
}

.reason-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rec-title {
  font-size: 1rem;
  font-weight: 800;
  margin: 8px 0 4px;
  line-height: 1.3;
}

.rec-text {
  font-size: 0.84rem;
  line-height: 1.5;
  color: var(--text-soft);
}

.rec-impact {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  background: var(--surface-muted);
  border-radius: 14px;
  padding: 8px 10px;
  margin-top: 10px;
}

.rec-impact__label {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--text-soft);
}

.rec-impact__value {
  font-size: 0.95rem;
  font-weight: 800;
}

.rec-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

.resolved-section {
  padding-top: 2px;
}

.resolved-toggle {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: transparent;
  border: 0;
  padding: 8px 2px;
  color: var(--text);
  cursor: pointer;
}

.resolved-toggle__label {
  font-size: 0.88rem;
  font-weight: 800;
}

.resolved-row {
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--surface-muted);
  border-radius: 14px;
  padding: 10px 12px;
}

.bill-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  background: var(--surface-muted);
  border-radius: 16px;
  padding: 10px 12px;
}

.bill-row__side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
}

.suggestions-preview {
  margin-top: 2px;
  padding-top: 10px;
  border-top: 1px solid var(--border-soft);
}

.suggestion-row {
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--surface-muted);
  border-radius: 16px;
  padding: 10px 12px;
}

.location-row {
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--surface-muted);
  border-radius: 16px;
  padding: 10px 12px;
}

.location-row > .btn {
  flex-shrink: 0;
}

.source-list {
  display: flex;
  flex-direction: column;
}

.source-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 0;
}

.source-row + .source-row {
  border-top: 1px solid var(--border-soft);
}

.source-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 7px;
}

.show-more-btn {
  margin-top: 8px;
  width: 100%;
}

.benchmark-block {
  margin-top: 4px;
  padding-top: 10px;
  border-top: 1px solid var(--border-soft);
}

.benchmark-row {
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--surface-muted);
  border-radius: 16px;
  padding: 10px 12px;
}

.benchmark-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.benchmark-head .grow {
  min-width: 0;
}

.benchmark-title {
  overflow-wrap: anywhere;
}

.benchmark-remove {
  flex-shrink: 0;
}

.benchmark-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 8px;
  padding-left: 44px;
}

.benchmark-amount {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
