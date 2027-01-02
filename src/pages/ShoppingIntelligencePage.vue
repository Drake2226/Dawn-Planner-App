<template>
  <q-page class="page shopping-page">
    <PageHeader
      eyebrow="Finance · Shopping Intelligence"
      title="AI Shopping Intelligence"
      subtitle="Plan around real prices, real stores and your budget."
      :back-to="shoppingBackTarget"
      :back-label="shoppingBackLabel"
    />

    <div class="stack">
      <!-- Module navigation -->
      <div ref="shoppingNavEl" class="chip-row shopping-nav" role="tablist" aria-label="Shopping intelligence sections">
        <button
          v-for="tab in moduleTabsComputed"
          :key="tab.key"
          type="button"
          role="tab"
          class="chip shopping-nav__chip"
          :class="{ 'chip--active': activeModule === tab.key }"
          :aria-selected="activeModule === tab.key"
          @click="switchModule(tab.key)"
        >
          <component :is="tab.icon" :size="14" />
          <span>{{ tab.label }}</span>
          <span v-if="tab.count" class="shopping-nav__count">{{ tab.count }}</span>
        </button>
      </div>

      <div class="shopping-session-bar">
        <div class="shopping-session-bar__meta">
          <span class="badge badge--pastel">{{ session ? categoryLabel(session.category_slug || 'food_groceries') : 'Loading…' }}</span>
          <strong v-if="session" class="shopping-session-bar__title">{{ session.title }}</strong>
          <span v-if="session" class="tiny">{{ session.budget_minor !== null && session.budget_minor !== undefined ? money(session.budget_minor, session.currency) : 'No budget' }} · {{ selectedBranches.length }} store(s)</span>
        </div>
        <button type="button" class="btn btn-soft btn-sm" @click="newSession">
          <Plus :size="14" /> New session
        </button>
      </div>

      <p v-if="globalError" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ globalError }}</span>
      </p>

      <!-- DASHBOARD -->
      <template v-if="activeModule === 'dashboard'">
        <div v-if="dashboardLoading && !dashboard" class="shopping-loading"><div class="boot-spinner"></div><p class="tiny">Loading shopping overview…</p></div>
        <template v-else-if="dashboard">
          <ClayCard tone="mint" padding="md">
            <div class="row-start" style="gap: 10px">
              <span class="icon-bubble" style="background: rgba(255,255,255,0.45); color: var(--tone-ink); flex-shrink: 0"><ShoppingBasket :size="20" /></span>
              <div class="grow">
                <p class="eyebrow">Current shopping session</p>
                <h2 class="shopping-hero__title">{{ session?.title || 'Shopping session' }}</h2>
                <p class="shopping-hero__text" style="font-size: 0.76rem; line-height: 1.45; margin-top: 3px">
                  Budget {{ session?.budget_minor !== null && session?.budget_minor !== undefined ? money(session.budget_minor, session.currency) : 'not set' }} · {{ requirements.length }} requirement(s) · {{ selectedBranches.length }} selected store(s)
                </p>
              </div>
            </div>
            <div class="row-center" style="gap: 7px; flex-wrap: wrap; margin-top: 11px">
              <button type="button" class="btn btn-primary btn-sm" @click="switchModule('budget')"><Sparkles :size="15" /> Plan with Dawn AI</button>
              <button type="button" class="btn btn-soft btn-sm" @click="switchModule('grocery')"><ShoppingBasket :size="15" /> {{ categoryLabel('food_groceries') }}</button>
              <button type="button" class="btn btn-soft btn-sm" @click="switchModule('stores')"><MapPin :size="15" /> Nearby stores</button>
            </div>
          </ClayCard>

          <div class="shopping-stat-grid">
            <ClayCard padding="sm"><p class="eyebrow">Active lists</p><p class="shopping-stat">{{ dashboard.counts.activeLists }}</p><p class="tiny">saved planning lists</p></ClayCard>
            <ClayCard padding="sm"><p class="eyebrow">Tracked products</p><p class="shopping-stat">{{ dashboard.counts.tracked }}</p><p class="tiny">{{ dashboard.priceDrops.length }} at/below target</p></ClayCard>
            <ClayCard padding="sm"><p class="eyebrow">Price alerts</p><p class="shopping-stat">{{ dashboard.counts.activeAlerts }}</p><p class="tiny">{{ dashboard.counts.unreadNotifications }} unread notification(s)</p></ClayCard>
            <ClayCard padding="sm"><p class="eyebrow">Cached branches</p><p class="shopping-stat">{{ dashboard.counts.storesCached }}</p><p class="tiny">discovered via OpenStreetMap</p></ClayCard>
          </div>

          <section>
            <div class="section-head" style="margin: 4px 2px 8px"><h2 class="section-title">Shop by category</h2></div>
            <div class="shopping-category-grid">
              <button
                v-for="cat in categories.top"
                :key="cat.slug"
                type="button"
                class="shopping-category"
                :style="{ background: cat.color || '#E3DEE2' }"
                @click="startCategory(cat.slug)"
              >
                <span class="shopping-category__name">{{ cat.name }}</span>
                <span class="shopping-category__desc">{{ categoryHint(cat.slug) }}</span>
              </button>
            </div>
          </section>

          <div class="shopping-two-col">
            <ClayCard padding="sm">
              <div class="row-between" style="gap: 6px; margin-bottom: 6px">
                <h2 class="section-title">Active lists</h2>
                <button type="button" class="text-link" @click="switchModule('lists')">All lists</button>
              </div>
              <p v-if="!dashboard.activeLists.length" class="tiny" style="line-height: 1.45">No active lists yet. Create one from a plan or in Shopping Lists.</p>
              <div v-else class="stack-sm">
                <button v-for="list in dashboard.activeLists.slice(0, 4)" :key="list.id" type="button" class="shopping-mini-row" @click="openList(list.id)">
                  <span class="grow"><strong>{{ list.name }}</strong><br><span class="tiny">{{ list.item_count }} item(s) · {{ list.budget_minor !== null ? money(list.budget_minor, list.currency) : 'no budget' }}</span></span>
                  <ChevronRight :size="15" />
                </button>
              </div>
            </ClayCard>
            <ClayCard padding="sm">
              <div class="row-between" style="gap: 6px; margin-bottom: 6px">
                <h2 class="section-title">Recent shopping</h2>
                <button type="button" class="text-link" @click="switchModule('history')">History</button>
              </div>
              <p v-if="!dashboard.history.length" class="tiny" style="line-height: 1.45">No confirmed purchases yet. Only confirmed purchases count as actual expenses.</p>
              <div v-else class="stack-sm">
                <div v-for="entry in dashboard.history.slice(0, 3)" :key="entry.id" class="row-between" style="gap: 6px">
                  <span class="tiny">{{ entry.shopping_date }} · {{ (entry.purchased_items || []).length }} item(s)</span>
                  <span class="strong" style="font-size: 0.78rem">{{ money(entry.total_minor, entry.currency) }}</span>
                </div>
              </div>
              <p class="tiny" style="margin-top: 8px">Confirmed spend: <strong>{{ money(dashboard.historyStats.totalSpentMinor) }}</strong> · {{ dashboard.historyStats.actualCount }} purchase(s).</p>
            </ClayCard>
          </div>

          <ClayCard padding="sm">
            <div class="row-between" style="gap: 6px; margin-bottom: 6px">
              <h2 class="section-title">Price sources</h2>
              <button type="button" class="text-link" @click="switchModule('tracker')">Price tracker</button>
            </div>
            <div class="stack-sm">
              <div v-for="provider in dashboard.providerStatuses" :key="provider.key" class="shopping-provider-row">
                <span class="badge" :class="providerStatus(provider).cls">{{ providerStatus(provider).label }}</span>
                <div class="grow"><strong class="tiny">{{ provider.label }}</strong><p class="tiny" style="line-height: 1.4">{{ provider.message }}</p></div>
              </div>
            </div>
          </ClayCard>
        </template>
      </template>

      <!-- BUDGET PLANNER -->
      <template v-else-if="activeModule === 'budget'">
        <ClayCard padding="md">
          <div class="row-start" style="gap: 9px; margin-bottom: 9px">
            <span class="icon-bubble icon-bubble--sm" style="background: var(--lavender); color: var(--tone-ink)"><Sparkles :size="17" /></span>
            <div class="grow">
              <h2 class="section-title">AI Budget Planner</h2>
              <p class="tiny" style="line-height: 1.45">Describe what you need. Dawn AI prepares requirements; totals use stored price observations.</p>
            </div>
          </div>
          <div class="field-row shopping-field-row">
            <label class="field">
              <span class="field-label">Shopping category</span>
              <select v-model="categorySlug" class="field-select" @change="catalogCategory = categorySlug">
                <option v-for="cat in categories.top" :key="cat.slug" :value="cat.slug">{{ cat.name }}</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Available budget (₱)</span>
              <input v-model.trim="budgetInput" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="e.g. 1500" />
            </label>
          </div>
          <div class="field-row shopping-field-row">
            <label class="field">
              <span class="field-label">Budget mode</span>
              <select v-model="budgetMode" class="field-select">
                <option value="strict">Strict — block over-budget</option>
                <option value="flexible">Flexible — allow with approval</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Transport estimate (₱, optional)</span>
              <input v-model.trim="transportInput" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0 if not estimating" />
            </label>
          </div>
          <label class="field">
            <span class="field-label">What do you want to buy?</span>
            <textarea v-model="requestText" class="field-textarea" rows="3" maxlength="1000" :placeholder="requestPlaceholder"></textarea>
          </label>
          <p v-if="planError" class="form-error" role="alert" style="margin-bottom: 8px">
            <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" /><span>{{ planError }}</span>
          </p>
          <div class="row-center" style="gap: 7px; flex-wrap: wrap">
            <button type="button" class="btn btn-primary btn-sm" :disabled="interpreting || !requestText.trim()" @click="handlePlanRequest">
              <LoaderCircle v-if="interpreting" :size="15" class="spin" /><Sparkles v-else :size="15" />
              {{ interpreting ? 'Preparing requirements…' : 'Plan with Dawn AI' }}
            </button>
            <button type="button" class="btn btn-soft btn-sm" :disabled="interpreting" @click="saveRequirementsOnly">
              <Check :size="14" /> Save budget &amp; requirements
            </button>
          </div>
          <p v-if="requirements.length" class="tiny" style="margin-top: 8px; line-height: 1.45">{{ session?.context?.summary || '' }}</p>
        </ClayCard>

        <!-- Requirements -->
        <ClayCard padding="md">
          <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 8px">
            <div>
              <h2 class="section-title">Requirements</h2>
              <p class="tiny">Edit names, quantities and units. Prices come from observations.</p>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" @click="addRequirement"><Plus :size="14" /> Add item</button>
          </div>
          <p v-if="!requirements.length" class="tiny" style="padding: 8px 2px">No requirements yet. Use “Plan with Dawn AI” or add items manually.</p>
          <div v-else class="stack-sm">
            <div v-for="(req, index) in requirements" :key="index" class="shopping-req-row">
              <input v-model.trim="req.name" class="field-input" type="text" maxlength="100" placeholder="Product or ingredient" aria-label="Requirement name" />
              <input v-model.number="req.quantity" class="field-input shopping-req-qty" type="number" inputmode="decimal" min="0.001" step="any" aria-label="Quantity" />
              <select v-model="req.unit" class="field-select shopping-req-unit" aria-label="Unit">
                <option v-for="unit in UNIT_OPTIONS" :key="unit" :value="unit">{{ unit }}</option>
              </select>
              <label class="shopping-req-essential"><input v-model="req.essential" type="checkbox" /><span class="tiny">Essential</span></label>
              <button type="button" class="icon-btn icon-btn--sm" :aria-label="`Remove ${req.name || 'requirement'}`" @click="removeRequirement(index)"><Trash2 :size="15" /></button>
            </div>
          </div>

          <div class="divider" style="margin: 10px 0 9px"></div>
          <div class="field-row shopping-field-row">
            <label class="field">
              <span class="field-label">Preferred store branch (optional)</span>
              <select v-model="preferredBranchId" class="field-select">
                <option value="">No preference</option>
                <option v-for="branch in selectedBranches" :key="branch.id" :value="String(branch.id)">{{ branch.name }}{{ branch.branch_name ? ` · ${branch.branch_name}` : '' }}</option>
              </select>
            </label>
            <div class="field" style="justify-content: flex-end">
              <span class="field-label">Budget optimization</span>
              <button type="button" class="btn btn-primary" :disabled="optimizing || !requirements.length" @click="runOptimize">
                <LoaderCircle v-if="optimizing" :size="15" class="spin" /><Scale v-else :size="15" />
                {{ optimizing ? 'Comparing prices…' : 'Optimize basket' }}
              </button>
            </div>
          </div>
          <p v-if="!selectedBranches.length" class="tiny" style="margin-top: 7px; line-height: 1.45; color: var(--text-soft)">
            Select branches in <button type="button" class="text-link" @click="switchModule('stores')">Nearby Stores</button> to compare prices. Missing prices stay missing.
          </p>
        </ClayCard>

        <!-- Meal planner for groceries -->
        <ClayCard v-if="categorySlug === 'food_groceries'" padding="md">
          <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 7px">
            <div>
              <h2 class="section-title">Grocery &amp; meal planner</h2>
              <p class="tiny" style="line-height: 1.4">Generate meals and combined ingredients. Nutrition appears only from matched product data.</p>
            </div>
          </div>
          <div class="field-row shopping-field-row shopping-field-row--3">
            <label class="field"><span class="field-label">Days</span><input v-model.number="mealParams.days" class="field-input" type="number" min="1" max="14" /></label>
            <label class="field"><span class="field-label">People</span><input v-model.number="mealParams.people" class="field-input" type="number" min="1" max="20" /></label>
            <label class="field"><span class="field-label">Meals per day</span><input v-model.number="mealParams.mealsPerDay" class="field-input" type="number" min="1" max="4" /></label>
          </div>
          <label class="field">
            <span class="field-label">Dietary preferences (optional)</span>
            <input v-model.trim="mealParams.dietaryText" class="field-input" type="text" maxlength="160" placeholder="e.g. vegetarian, no pork, no seafood" />
          </label>
          <div class="row-center" style="gap: 7px; flex-wrap: wrap">
            <button type="button" class="btn btn-soft btn-sm" :disabled="mealLoading" @click="runMealPlan">
              <LoaderCircle v-if="mealLoading" :size="14" class="spin" /><Utensils v-else :size="14" />
              {{ mealLoading ? 'Planning meals…' : 'Generate meal plan' }}
            </button>
            <button v-if="mealPlan" type="button" class="btn btn-primary btn-sm" @click="useMealRequirements">
              <Check :size="14" /> Use grocery requirements
            </button>
            <span v-if="mealPlan" class="badge" :class="mealPlan.source === 'ai' ? 'badge--mint' : 'badge--pastel'">{{ mealPlan.source === 'ai' ? 'AI-assisted' : 'Local template' }}</span>
          </div>
          <div v-if="mealPlan" class="stack-sm" style="margin-top: 10px">
            <p v-if="mealPlan.warnings?.length" class="tiny" style="line-height: 1.45"><Info :size="13" /> {{ mealPlan.warnings[0] }}</p>
            <div v-for="(meal, idx) in mealPlan.meals.slice(0, 6)" :key="idx" class="shopping-meal-card">
              <p class="strong" style="font-size: 0.8rem">Day {{ meal.day }} · {{ meal.meal_type }} · {{ meal.name }}</p>
              <p class="tiny" style="margin-top: 2px">Ingredients: {{ (meal.ingredients || []).map(i => `${i.quantity} ${i.unit} ${i.name}`).join(', ') }}</p>
              <p v-if="meal.instructions?.length" class="tiny" style="margin-top: 2px">{{ meal.instructions.join(' ') }}</p>
              <p v-if="meal.substitutions?.length" class="tiny" style="margin-top: 2px">Substitutions: {{ meal.substitutions.map(s => `${s.for || 'ingredient'} → ${(s.options || []).join('/')}`).join('; ') }}</p>
            </div>
            <p v-if="mealPlan.meals.length > 6" class="tiny">Showing 6 of {{ mealPlan.meals.length }} meals; requirements cover the full plan.</p>
            <p class="tiny" style="line-height: 1.45">{{ mealPlan.nutrition_note }}</p>
          </div>
        </ClayCard>

        <!-- Optimization result -->
        <template v-if="optimization">
          <ClayCard :tone="budgetTone" padding="md">
            <div class="row-between" style="gap: 8px; flex-wrap: wrap">
              <div class="row-center" style="gap: 6px; flex-wrap: wrap">
                <span class="badge" :class="budgetBadgeClass">{{ budgetStatusLabel }}</span>
                <span class="tiny">{{ optimization.recommended ? (STRATEGY_META[optimization.recommended.key]?.label || optimization.recommended.key) : 'No complete basket' }}</span>
              </div>
              <span class="tiny">{{ optimization.isFullyVerified ? 'All prices verified' : optimization.recommended ? 'Some prices unverified or missing' : 'Missing price data' }}</span>
            </div>
            <template v-if="optimization.recommended">
              <div class="shopping-opt-totals">
                <div><p class="eyebrow">Subtotal</p><p class="strong">{{ money(optimization.recommended.subtotalMinor, session?.currency) }}</p></div>
                <div><p class="eyebrow">Transport estimate</p><p class="strong">{{ money(optimization.recommended.transportMinor, session?.currency) }}</p></div>
                <div><p class="eyebrow">Total</p><p class="strong shopping-opt-total">{{ money(optimization.recommended.totalMinor, session?.currency) }}</p></div>
                <div v-if="optimization.budgetMinor !== null"><p class="eyebrow">{{ optimization.recommended.withinBudget ? 'Budget left' : 'Over budget' }}</p><p class="strong">{{ money(optimization.recommended.withinBudget ? optimization.recommended.remainingBudgetMinor : optimization.recommended.overageMinor, session?.currency) }}</p></div>
              </div>
              <p class="tiny" style="margin-top: 7px; line-height: 1.5">
                {{ optimization.recommended.storeCount }} store(s): {{ optimization.recommended.stores.map(s => s.store_label).join(', ') || '—' }}.
                {{ optimization.recommended.isFullyVerified ? 'Fully verified basket.' : 'Not fully verified: some prices are unverified or missing.' }}
              </p>
            </template>
            <p v-else class="tiny" style="margin-top: 7px; line-height: 1.5">No complete priced basket yet. Add manual or community prices for selected stores, or adjust requirements.</p>
            <ul class="shopping-note-list">
              <li v-for="(note, index) in optimization.notes" :key="index">{{ note }}</li>
            </ul>
            <p v-if="lastAdvice" class="shopping-advice">
              <span class="badge" :class="lastAdvice.source === 'ai' ? 'badge--mint' : 'badge--pastel'">{{ lastAdvice.source === 'ai' ? 'AI explanation' : 'Local explanation' }}</span>
              {{ lastAdvice.summary }}
            </p>
          </ClayCard>

          <!-- Strategy choices -->
          <section>
            <div class="section-head" style="margin: 4px 2px 8px"><h2 class="section-title">Shopping strategies</h2></div>
            <div class="shopping-strategy-grid">
              <button
                v-for="strat in strategyList"
                :key="strat.key"
                type="button"
                class="shopping-strategy"
                :class="{ 'shopping-strategy--active': activeStrategyKey === strat.key, 'shopping-strategy--disabled': strat.applicable === false }"
                :disabled="strat.applicable === false || !strat.complete"
                @click="chooseStrategy(strat.key)"
              >
                <div class="row-between" style="gap: 6px">
                  <span class="strong" style="font-size: 0.8rem">{{ strat.label }}</span>
                  <span v-if="activeStrategyKey === strat.key" class="badge badge--mint">Selected</span>
                </div>
                <p class="tiny" style="margin-top: 3px; line-height: 1.4">{{ strat.description }}</p>
                <template v-if="strat.applicable !== false">
                  <p class="strong" style="font-size: 0.88rem; margin-top: 6px">{{ strat.complete ? money(strat.totalMinor, session?.currency) : 'Incomplete' }}</p>
                  <p class="tiny">{{ strat.storeCount }} store(s) · {{ strat.missingPriceCount }} missing · {{ strat.isFullyVerified ? 'verified' : 'mixed/unverified' }}</p>
                  <p v-if="strat.key === 'multi_store' && strat.worthwhile === false" class="tiny" style="color: var(--clay-strong, #8f614e); margin-top: 3px">Extra trip not worthwhile.</p>
                  <p v-if="strat.missingPriceCount" class="tiny" style="margin-top: 3px">Missing: {{ strat.missing.slice(0, 3).map(m => m.requirement_name).join(', ') }}{{ strat.missing.length > 3 ? '…' : '' }}</p>
                </template>
                <p v-else class="tiny" style="margin-top: 6px">{{ strat.notes?.[0] || 'Not applicable with the current store selection.' }}</p>
              </button>
            </div>
          </section>

          <!-- Plan items / missing / actions -->
          <ClayCard v-if="optimizationRecommended" padding="md">
            <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 7px">
              <h2 class="section-title">Recommended basket</h2>
              <span class="tiny">{{ optimization.recommended.items.length }} priced item(s)</span>
            </div>
            <div class="stack-sm">
              <div v-for="item in optimization.recommended.items" :key="`${item.variant_id}-${item.branch_id}-${item.requirement_index}`" class="shopping-opt-item">
                <div class="grow" style="min-width: 0">
                  <p class="strong" style="font-size: 0.8rem; line-height: 1.3">{{ item.product_name }}</p>
                  <p class="tiny">{{ item.store_label }} · {{ item.quantity }} {{ item.unit }} ({{ item.packages }} package{{ item.packages === 1 ? '' : 's' }})</p>
                  <p class="tiny">{{ item.source_key || 'source unknown' }} · observed {{ String(item.observation_timestamp || '').slice(0, 10) }}</p>
                </div>
                <div style="text-align: right; flex-shrink: 0">
                  <p class="strong" style="font-size: 0.82rem">{{ money(item.line_total_minor, session?.currency) }}</p>
                  <StorePriceStatus :status="item.price_status" />
                  <p v-if="item.is_estimated" class="tiny" style="margin-top: 2px">Estimated / unverified</p>
                </div>
              </div>
            </div>
            <div v-if="optimization.recommended.missing.length" class="shopping-missing-box">
              <p class="strong" style="font-size: 0.78rem"><TriangleAlert :size="14" /> Missing prices are not estimated</p>
              <p v-for="m in optimization.recommended.missing" :key="m.requirement_index" class="tiny">{{ m.requirement_name }} ({{ m.quantity }} {{ m.unit }}) — {{ m.reason }}</p>
            </div>
            <p v-if="optimization.requiresApproval" class="shopping-approval">
              <label><input v-model="approvalChecked" type="checkbox" /> I approve spending {{ money(optimization.recommended.overageMinor, session?.currency) }} above my budget (flexible mode).</label>
            </p>
            <p v-if="optimization.budgetStatus === 'over_budget'" class="shopping-warning-box">
              <TriangleAlert :size="15" /> Strict budget: {{ money(optimization.recommended.overageMinor, session?.currency) }} over budget. Increase budget, switch to flexible, or pick another strategy.
            </p>
            <div class="row-center" style="gap: 7px; flex-wrap: wrap; margin-top: 10px">
              <button type="button" class="btn btn-primary btn-sm" :disabled="!canUsePlan" @click="usePlanInCart">
                <ShoppingCartIcon :size="15" /> Use plan in cart
              </button>
              <button type="button" class="btn btn-soft btn-sm" @click="createListFromOptimization">
                <ListChecks :size="15" /> Create shopping list
              </button>
              <button type="button" class="btn btn-ghost btn-sm" @click="switchModule('recommendations')">Recommendations</button>
            </div>
            <p class="tiny" style="margin-top: 7px; line-height: 1.45">
              {{ !optimization.confirmable ? 'Not confirmable yet (missing prices, incomplete basket, or over strict budget). You can still save a list and update prices later.' : optimization.requiresApproval && !approvalChecked ? 'Tick the approval box to approve the extra amount in flexible mode.' : 'Adds items to the cart only. Nothing is recorded as an expense until you confirm a purchase.' }}
            </p>
          </ClayCard>
        </template>
        <p v-else-if="!interpreting" class="tiny" style="padding: 0 3px 6px; line-height: 1.45">
          Next: select stores in Nearby Stores, then tap Optimize basket. Missing prices stay missing.
        </p>
      </template>

      <!-- FOOD & GROCERIES -->
      <template v-else-if="activeModule === 'grocery'">
        <ClayCard padding="md">
          <div class="row-start" style="gap: 9px">
            <span class="icon-bubble icon-bubble--sm" style="background: var(--mint); color: var(--tone-ink)"><ShoppingBasket :size="17" /></span>
            <div class="grow">
              <h2 class="section-title">Food &amp; Groceries workflow</h2>
              <ol class="shopping-steps">
                <li>Set budget and request in <button type="button" class="text-link" @click="switchModule('budget')">Budget Planner</button>.</li>
                <li>Choose actual branches below or in Nearby Stores ({{ selectedBranches.length }} selected).</li>
                <li>Search products and compare stored prices. Missing prices show unavailable.</li>
                <li>Optimize, then save a list or add to cart. Purchases record only after confirmation.</li>
              </ol>
              <div class="row-center" style="gap: 7px; flex-wrap: wrap; margin-top: 8px">
                <button type="button" class="btn btn-primary btn-sm" :disabled="optimizing || !requirements.length" @click="optimizeFromGrocery">
                  <LoaderCircle v-if="optimizing" :size="14" class="spin" /><Scale v-else :size="14" /> Optimize with current stores
                </button>
                <button type="button" class="btn btn-soft btn-sm" @click="switchModule('budget')"><Sparkles :size="14" /> Edit budget &amp; request</button>
              </div>
            </div>
          </div>
        </ClayCard>

        <NearbyStoresPanel v-if="session" :session-id="session.id" @selection-changed="onSelectionChanged" @location-changed="onLocationChanged" />

        <ClayCard v-if="retailers.length" padding="md">
          <RetailerSelector v-model="selectedRetailers" :retailers="retailers" />
        </ClayCard>

        <ClayCard padding="md">
          <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 7px">
            <div>
              <h2 class="section-title">Grocery product search &amp; comparison</h2>
              <p class="tiny">Search the catalog. Refresh checks Open Prices for crowdsourced PHP prices; live provider check uses the server gateway when configured.</p>
            </div>
          </div>
          <div class="shopping-search-row">
            <input v-model.trim="catalogQuery" class="field-input" type="search" placeholder="Search product, e.g. rice 5kg, eggs, cooking oil…" aria-label="Search grocery products" @keydown.enter.prevent="loadPriceData()" />
            <button type="button" class="btn btn-primary btn-sm" :disabled="priceLoading" @click="loadPriceData()"><Search :size="14" /> Search</button>
            <button type="button" class="btn btn-soft btn-sm" :disabled="priceRefreshing || !catalogQuery.trim()" @click="refreshAndSearch">
              <LoaderCircle v-if="priceRefreshing" :size="14" class="spin" /><RefreshCw v-else :size="14" /> Refresh prices
            </button>
            <button type="button" class="btn btn-soft btn-sm" :disabled="liveBusy || !catalogQuery.trim()" @click="checkLivePrices">
              <LoaderCircle v-if="liveBusy" :size="14" class="spin" /><Store v-else :size="14" /> Check live prices
            </button>
          </div>
          <p class="tiny" style="margin-top: 6px; line-height: 1.45">“Check live prices” uses AZ Labs free-tier coverage through the server gateway. Requires gateway config and AZLABS_API_KEY; prices are short-lived and are not stored in local history.</p>
          <p v-if="priceError" class="form-error" role="alert" style="margin-top: 8px"><CircleAlert :size="15" style="flex-shrink: 0; margin-top: 1px" /><span>{{ priceError }}</span></p>
          <LiveProviderResults
            v-if="liveBusy || liveResult"
            style="margin-top: 10px"
            :result="liveResult"
            :loading="liveBusy"
            :query="liveQueryUsed"
            @report="openCommunityFromLive"
          />
          <div v-if="priceLoading" class="shopping-loading"><div class="boot-spinner"></div><p class="tiny">Reading catalog and stored observations…</p></div>
          <GroceryPriceComparison
            v-else-if="priceData"
            style="margin-top: 10px"
            :rows="priceData.rows"
            :branches="visibleComparisonBranches"
            :currency="session?.currency || 'PHP'"
            @history="openHistory"
            @add-list="openQuickList"
            @manual-price="openManualPrice"
            @track="openTrack"
          />
          <p v-else class="tiny" style="margin-top: 8px">Search to see variants, branch prices, unit prices and sources. Add manual or community prices when data is missing.</p>
        </ClayCard>
      </template>

      <!-- PRODUCT DISCOVERY -->
      <template v-else-if="activeModule === 'discovery' || activeModule === 'compare'">
        <ClayCard v-if="activeModule === 'discovery'" padding="md">
          <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 8px">
            <div>
              <h2 class="section-title">Product discovery &amp; sources</h2>
              <p class="tiny" style="line-height: 1.45">Search any category. Incompatible variants are never treated as identical.</p>
            </div>
            <div class="row-center" style="gap: 6px; flex-wrap: wrap">
              <button type="button" class="btn btn-soft btn-sm" @click="openCatalogSheet"><Plus :size="14" /> Add product to catalog</button>
              <button type="button" class="btn btn-ghost btn-sm" @click="openCommunitySheet"><Camera :size="14" /> Submit community price</button>
            </div>
          </div>
          <div class="shopping-search-row">
            <input v-model.trim="barcodeInput" class="field-input" type="text" inputmode="numeric" maxlength="20" placeholder="Barcode lookup (Open Food Facts / local catalog)" aria-label="Barcode lookup" @keydown.enter.prevent="runBarcodeLookup" />
            <button type="button" class="btn btn-soft btn-sm" :disabled="barcodeBusy || !barcodeInput.trim()" @click="runBarcodeLookup">
              <LoaderCircle v-if="barcodeBusy" :size="14" class="spin" /><Barcode v-else :size="14" /> Lookup barcode
            </button>
          </div>
        </ClayCard>

        <ClayCard padding="md">
          <div class="shopping-search-row shopping-search-row--wrap">
            <input v-model.trim="catalogQuery" class="field-input grow" type="search" placeholder="Describe a product, e.g. wireless mouse, rice 5kg, shampoo…" aria-label="Search catalog products" @keydown.enter.prevent="loadPriceData()" />
            <select v-model="catalogCategory" class="field-select" style="max-width: 180px" aria-label="Category filter" @change="loadPriceData()">
              <option value="">All categories</option>
              <option v-for="cat in categories.top" :key="cat.slug" :value="cat.slug">{{ cat.name }}</option>
            </select>
            <button type="button" class="btn btn-primary btn-sm" :disabled="priceLoading" @click="loadPriceData()"><Search :size="14" /> Search</button>
            <button type="button" class="btn btn-soft btn-sm" :disabled="priceRefreshing || !catalogQuery.trim()" @click="refreshAndSearch">
              <LoaderCircle v-if="priceRefreshing" :size="14" class="spin" /><RefreshCw v-else :size="14" /> Refresh prices
            </button>
          </div>
          <p class="tiny" style="margin-top: 6px; line-height: 1.45">Refresh checks Open Prices (crowdsourced PHP). Retailer live feeds need an authorized connection.</p>
          <p v-if="priceError" class="form-error" role="alert" style="margin-top: 8px"><CircleAlert :size="15" style="flex-shrink: 0; margin-top: 1px" /><span>{{ priceError }}</span></p>

          <div v-if="providerResults.length" class="shopping-provider-results">
            <p class="eyebrow" style="margin-bottom: 5px">Last price refresh sources</p>
            <div v-for="result in providerResults" :key="result.key" class="shopping-provider-row">
              <span class="badge" :class="refreshResultStatus(result).cls">{{ refreshResultStatus(result).label }}</span>
              <div class="grow"><strong class="tiny">{{ result.label }}</strong><p class="tiny" style="line-height: 1.4">{{ result.message }}</p></div>
            </div>
          </div>
        </ClayCard>

        <div v-if="priceLoading" class="shopping-loading"><div class="boot-spinner"></div><p class="tiny">Loading product comparison…</p></div>
        <GroceryPriceComparison
          v-else-if="priceData"
          :rows="priceData.rows"
          :branches="priceData.branches"
          :currency="session?.currency || 'PHP'"
          @history="openHistory"
          @add-list="openQuickList"
          @manual-price="openManualPrice"
          @track="openTrack"
        />
        <ClayCard v-else padding="md">
          <EmptyState :icon="Search" title="Search products" text="Search the catalog or refresh sources. Missing prices are never filled with sample numbers." />
        </ClayCard>
      </template>

      <!-- NEARBY STORES & STORE SELECTION -->
      <template v-else-if="activeModule === 'stores'">
        <ClayCard padding="sm">
          <p class="tiny" style="line-height: 1.5">
            <strong>{{ selectedBranches.length }} store(s) selected.</strong> Pick actual branches from the list or map — choosing a store brand never selects every branch. Branch data uses OpenStreetMap; hours show only when available.
          </p>
        </ClayCard>
        <NearbyStoresPanel v-if="session" :session-id="session.id" @selection-changed="onSelectionChanged" @location-changed="onLocationChanged" />
        <ClayCard v-if="selectedBranches.length" padding="sm">
          <p class="eyebrow" style="margin-bottom: 5px">Selected branches</p>
          <div class="chip-row">
            <span v-for="branch in selectedBranches" :key="branch.id" class="chip chip--plain">{{ branch.name }}{{ branch.branch_name ? ` · ${branch.branch_name}` : '' }}</span>
          </div>
        </ClayCard>
      </template>

      <!-- PRICE COMPARISON -->
      <template v-else-if="activeModule === 'compare'">
        <ClayCard padding="md">
          <div class="shopping-search-row shopping-search-row--wrap">
            <input v-model.trim="catalogQuery" class="field-input grow" type="search" placeholder="Search a product to compare across selected branches…" aria-label="Search products to compare" @keydown.enter.prevent="loadPriceData()" />
            <select v-model="catalogCategory" class="field-select" style="max-width: 180px" aria-label="Category filter" @change="loadPriceData()">
              <option value="">All categories</option>
              <option v-for="cat in categories.top" :key="cat.slug" :value="cat.slug">{{ cat.name }}</option>
            </select>
            <button type="button" class="btn btn-primary btn-sm" :disabled="priceLoading" @click="loadPriceData()"><Search :size="14" /> Compare</button>
            <button type="button" class="btn btn-soft btn-sm" :disabled="priceRefreshing || !catalogQuery.trim()" @click="refreshAndSearch"><LoaderCircle v-if="priceRefreshing" :size="14" class="spin" /><RefreshCw v-else :size="14" /> Refresh prices</button>
          </div>
          <p class="tiny" style="margin-top: 6px; line-height: 1.45">Compares selected-branch observations. Location-level crowdsourced prices stay separate and are never attributed to a branch.</p>
        </ClayCard>
        <div v-if="priceLoading" class="shopping-loading"><div class="boot-spinner"></div><p class="tiny">Building comparison…</p></div>
        <GroceryPriceComparison
          v-else-if="priceData"
          :rows="priceData.rows"
          :branches="priceData.branches"
          :currency="session?.currency || 'PHP'"
          @history="openHistory"
          @add-list="openQuickList"
          @manual-price="openManualPrice"
          @track="openTrack"
        />
        <ClayCard v-else padding="md"><p class="tiny">No comparison loaded yet. Press Compare to load products for the selected branches.</p></ClayCard>
      </template>

      <!-- SHOPPING LISTS -->
      <template v-else-if="activeModule === 'lists'">
        <div class="row-between" style="gap: 8px; flex-wrap: wrap">
          <div class="chip-row" style="flex: 1">
            <button v-if="!lists.length" type="button" class="chip chip--plain">No lists yet</button>
            <button
              v-for="list in lists"
              :key="list.id"
              type="button"
              class="chip"
              :class="{ 'chip--active': Number(selectedListId) === Number(list.id) }"
              @click="selectedListId = list.id"
            >
              {{ list.name }} ({{ list.item_count }})
            </button>
          </div>
          <button type="button" class="btn btn-primary btn-sm" @click="openNewListSheet"><Plus :size="14" /> New list</button>
        </div>
        <ShoppingList
          v-if="selectedListId && lists.length"
          :list-id="selectedListId"
          @duplicated="onListDuplicated"
          @deleted="onListDeleted"
          @confirmed="onListConfirmed"
          @changed="onListChanged"
          @history="onListHistory"
        />
        <ClayCard v-else padding="md">
          <EmptyState :icon="ListChecks" title="No shopping lists yet" text="Create a list, or generate a budget plan and choose “Create shopping list”." action-label="New list" @action="openNewListSheet" />
        </ClayCard>
      </template>

      <!-- CART -->
      <template v-else-if="activeModule === 'cart'">
        <ShoppingCart
          v-if="session"
          :session-id="session.id"
          :currency="session.currency || 'PHP'"
          :category-slug="session.category_slug || 'food_groceries'"
          @confirmed="onCartConfirmed"
          @changed="onCartChanged"
          @saved-list="onCartSavedList"
          @history="openHistory"
        />
      </template>

      <!-- HISTORY -->
      <template v-else-if="activeModule === 'history'">
        <div v-if="historyLoading" class="shopping-loading"><div class="boot-spinner"></div><p class="tiny">Loading shopping history…</p></div>
        <template v-else>
          <div class="shopping-stat-grid" v-if="historyData.stats">
            <ClayCard padding="sm"><p class="eyebrow">Actual shopping spend</p><p class="shopping-stat">{{ money(historyData.stats.totalSpentMinor) }}</p><p class="tiny">{{ historyData.stats.actualCount }} confirmed purchase(s)</p></ClayCard>
            <ClayCard padding="sm"><p class="eyebrow">Average purchase</p><p class="shopping-stat">{{ money(historyData.stats.averageSpentMinor) }}</p><p class="tiny">actual expenses only</p></ClayCard>
            <ClayCard padding="sm"><p class="eyebrow">History entries</p><p class="shopping-stat">{{ historyData.stats.entries }}</p><p class="tiny">saved snapshots</p></ClayCard>
          </div>
          <ClayCard v-if="!historyData.entries.length" padding="md">
            <EmptyState :icon="History" title="No shopping history yet" text="Confirm a shopping list or cart purchase to create an actual-expense history entry." />
          </ClayCard>
          <ClayCard v-for="entry in historyData.entries" :key="entry.id" padding="sm">
            <div class="row-between" style="gap: 8px; flex-wrap: wrap">
              <div class="grow" style="min-width: 0">
                <p class="strong" style="font-size: 0.86rem">{{ entry.shopping_date }} · {{ money(entry.total_minor, entry.currency) }}</p>
                <p class="tiny">{{ entry.is_actual ? 'Actual confirmed purchase' : 'Estimated plan' }} · {{ (entry.purchased_items || []).length }} item(s) · {{ entry.selected_stores?.length || 0 }} selected store(s)<template v-if="entry.budget_minor !== null && entry.budget_minor !== undefined"> · budget {{ money(entry.budget_minor, entry.currency) }}</template></p>
                <p v-if="entry.transaction_id" class="tiny">Finance transaction #{{ entry.transaction_id }}</p>
              </div>
              <div class="row-center" style="gap: 6px; flex-wrap: wrap">
                <button type="button" class="btn btn-soft btn-sm" :disabled="!(entry.purchased_items || []).length" @click="reuseHistory(entry)"><Copy :size="13" /> Reuse as list</button>
                <button type="button" class="icon-btn icon-btn--sm" aria-label="Delete history entry" @click="removeHistory(entry)"><Trash2 :size="15" /></button>
              </div>
            </div>
            <details v-if="(entry.purchased_items || []).length" style="margin-top: 7px">
              <summary class="tiny" style="cursor: pointer">View purchased items and prices</summary>
              <div class="stack-sm" style="margin-top: 6px">
                <div v-for="(item, idx) in entry.purchased_items" :key="idx" class="row-between" style="gap: 8px">
                  <span class="tiny">{{ item.product_name }} · {{ item.quantity }} {{ item.unit }}<template v-if="item.branch_name"> · {{ item.branch_name }}</template></span>
                  <span class="tiny strong">{{ money(item.actual_price_minor, entry.currency) }}</span>
                </div>
                <p v-if="entry.notes" class="tiny">Notes: {{ entry.notes }}</p>
              </div>
            </details>
          </ClayCard>
        </template>
      </template>

      <!-- PRICE TRACKER & COMMUNITY MODERATION -->
      <template v-else-if="activeModule === 'tracker'">
        <div v-if="trackerLoading" class="shopping-loading"><div class="boot-spinner"></div><p class="tiny">Loading tracked products…</p></div>
        <template v-else>
          <ClayCard padding="md">
            <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 8px">
              <div>
                <h2 class="section-title">Tracked products</h2>
                <p class="tiny" style="line-height: 1.45">Alerts fire only from verified observations reaching your target. Unverified or expired prices never trigger alerts.</p>
              </div>
              <button type="button" class="btn btn-soft btn-sm" @click="switchModule('discovery')"><Search :size="14" /> Find products</button>
            </div>
            <p v-if="!trackerData.tracked.length" class="tiny">No tracked products yet. Search a product and choose “Track price”.</p>
            <div v-else class="stack-sm">
              <div v-for="item in trackerData.tracked" :key="item.id" class="shopping-track-card">
                <div class="row-between" style="gap: 8px; flex-wrap: wrap">
                  <div class="grow" style="min-width: 0">
                    <p class="strong" style="font-size: 0.82rem">{{ item.product_name }}{{ item.variant_label ? ` · ${item.variant_label}` : '' }}</p>
                    <p class="tiny">{{ item.brand }} · target {{ item.target_price_minor !== null ? money(item.target_price_minor, item.currency) : 'not set' }}<template v-if="item.branch_label || item.branch_name"> · {{ item.branch_name || item.branch_label }}</template></p>
                    <div class="row-center" style="gap: 5px; flex-wrap: wrap; margin-top: 4px">
                      <template v-if="item.latest_observation">
                        <span class="strong" style="font-size: 0.84rem">{{ money(item.latest_observation.price_minor, item.latest_observation.currency) }}</span>
                        <StorePriceStatus :status="item.latest_price_status" />
                        <span class="tiny">{{ String(item.latest_observation.observation_timestamp || '').slice(0, 10) }} · {{ item.latest_observation.branch_name || 'not branch-specific' }}</span>
                      </template>
                      <span v-else class="tiny">No observation yet</span>
                      <span v-if="item.target_met" class="badge badge--mint">Target reached (verified)</span>
                    </div>
                  </div>
                  <div class="row-center" style="gap: 6px; flex-wrap: wrap">
                    <button type="button" class="btn btn-soft btn-sm" @click="openTrackEdit(item)"><Pencil :size="13" /> Edit</button>
                    <button type="button" class="icon-btn icon-btn--sm" aria-label="Stop tracking product" @click="untrack(item)"><Trash2 :size="15" /></button>
                  </div>
                </div>
              </div>
            </div>
          </ClayCard>

          <ClayCard padding="md">
            <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 8px">
              <div>
                <h2 class="section-title">Community price submissions</h2>
                <p class="tiny" style="line-height: 1.45">Submissions stay pending until verified. Verified prices can trigger alerts; history is preserved.</p>
              </div>
              <button type="button" class="btn btn-soft btn-sm" @click="openCommunitySheet()"><Camera :size="14" /> Submit price</button>
            </div>
            <p v-if="!submissions.length" class="tiny">No community submissions yet.</p>
            <div v-else class="stack-sm">
              <div v-for="sub in submissions" :key="sub.id" class="shopping-track-card">
                <div class="row-between" style="gap: 8px; flex-wrap: wrap">
                  <div class="grow" style="min-width: 0">
                    <p class="strong" style="font-size: 0.82rem">{{ sub.product_name }}<template v-if="sub.variant_label"> · {{ sub.variant_label }}</template> — {{ money(sub.price_minor, sub.currency) }}</p>
                    <p class="tiny">{{ sub.store_name || sub.branch_name || 'No branch selected' }} · {{ sub.quantity }} {{ sub.unit }} · observed {{ sub.observation_date }} · submitted {{ String(sub.submitted_at || '').slice(0, 10) }}</p>
                    <p v-if="sub.promotional_price_minor" class="tiny">Promotional price: {{ money(sub.promotional_price_minor, sub.currency) }}</p>
                    <p v-if="sub.receipt_image_ref || sub.shelf_image_ref" class="tiny"><Receipt :size="12" /> Receipt / shelf-label photo attached (stored locally)</p>
                    <p v-if="sub.verification_note" class="tiny">Note: {{ sub.verification_note }}</p>
                  </div>
                  <div class="row-center" style="gap: 6px; flex-wrap: wrap">
                    <span class="badge" :class="sub.status === 'verified' ? 'badge--mint' : sub.status === 'rejected' ? 'badge--peach' : 'badge--butter'">{{ sub.status }}</span>
                    <template v-if="sub.status === 'pending'">
                      <button type="button" class="btn btn-primary btn-sm" :disabled="submissionBusyId === sub.id" @click="reviewSubmission(sub, 'verified')"><Check :size="13" /> Verify</button>
                      <button type="button" class="btn btn-soft btn-sm" :disabled="submissionBusyId === sub.id" @click="reviewSubmission(sub, 'needs_evidence')">Request evidence</button>
                      <button type="button" class="btn btn-ghost btn-sm" :disabled="submissionBusyId === sub.id" @click="reviewSubmission(sub, 'rejected')">Reject</button>
                    </template>
                  </div>
                </div>
              </div>
            </div>
          </ClayCard>

          <ClayCard padding="sm">
            <h2 class="section-title" style="margin-bottom: 6px">Price sources</h2>
            <div class="stack-sm">
              <div v-for="provider in providerStatuses" :key="provider.key" class="shopping-provider-row">
                <span class="badge" :class="providerStatus(provider).cls">{{ providerStatus(provider).label }}</span>
                <div class="grow"><strong class="tiny">{{ provider.label }}</strong><p class="tiny" style="line-height: 1.4">{{ provider.message }}</p></div>
              </div>
            </div>
            <p class="tiny" style="margin-top: 8px; line-height: 1.45">Retailer live feeds need an authorized connection. Discovery alone is not price availability; government references are never branch selling prices.</p>
          </ClayCard>
        </template>
      </template>

      <!-- PRICE ALERTS -->
      <template v-else-if="activeModule === 'alerts'">
        <div v-if="trackerLoading" class="shopping-loading"><div class="boot-spinner"></div><p class="tiny">Loading alerts…</p></div>
        <template v-else>
          <ClayCard padding="md">
            <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 7px">
              <h2 class="section-title">Price notifications</h2>
              <button type="button" class="btn btn-ghost btn-sm" @click="loadTracker"><RefreshCw :size="14" /> Refresh</button>
            </div>
            <p v-if="!trackerData.notifications.length" class="tiny">No notifications yet. Track a product with a target price to get alerted.</p>
            <div v-else class="stack-sm">
              <div v-for="note in trackerData.notifications" :key="note.id" class="shopping-track-card" :class="{ 'shopping-track-card--unread': note.status !== 'read' }">
                <div class="row-between" style="gap: 8px; flex-wrap: wrap">
                  <div class="grow" style="min-width: 0">
                    <p class="strong" style="font-size: 0.82rem">{{ note.title }}</p>
                    <p class="tiny" style="line-height: 1.45; margin-top: 2px">{{ note.body }}</p>
                    <p class="tiny" style="margin-top: 2px">{{ String(note.created_at || '').slice(0, 16).replace('T', ' ') }} · status: {{ note.status }}</p>
                  </div>
                  <button v-if="note.status !== 'read'" type="button" class="btn btn-soft btn-sm" @click="markRead(note)"><Check :size="13" /> Mark read</button>
                </div>
              </div>
            </div>
          </ClayCard>
          <ClayCard padding="sm">
            <h2 class="section-title" style="margin-bottom: 6px">Alert rules</h2>
            <p v-if="!trackerData.alerts.length" class="tiny">No price alerts configured.</p>
            <div v-else class="stack-sm">
              <div v-for="alert in trackerData.alerts" :key="alert.id" class="row-between" style="gap: 8px">
                <span class="tiny">{{ alert.product_name }} · target {{ money(alert.threshold_price_minor, alert.currency || 'PHP') }}<template v-if="alert.branch_name"> · {{ alert.branch_name }}</template></span>
                <span class="badge" :class="alert.status === 'triggered' ? 'badge--mint' : alert.status === 'active' ? 'badge--butter' : 'badge--pastel'">{{ alert.status }}</span>
              </div>
            </div>
            <p class="tiny" style="margin-top: 8px; line-height: 1.45">Alerts ignore unverified, expired or reference-only prices. In-app alerts are always kept; push notifications need device permission.</p>
          </ClayCard>
        </template>
      </template>

      <!-- RECOMMENDATIONS -->
      <template v-else-if="activeModule === 'recommendations'">
        <ClayCard padding="md">
          <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 7px">
            <div>
              <h2 class="section-title">Shopping recommendations</h2>
              <p class="tiny" style="line-height: 1.45">Explanations only — prices, totals and purchases are never changed.</p>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" @click="loadRecommendations"><RefreshCw :size="14" /> Refresh</button>
          </div>
          <p v-if="!lastAdvice && !recommendations.length" class="tiny">No recommendations yet. Optimize a basket in Budget Planner to see suggestions.</p>
          <div v-if="lastAdvice" class="shopping-advice" style="margin-top: 6px">
            <span class="badge" :class="lastAdvice.source === 'ai' ? 'badge--mint' : 'badge--pastel'">{{ lastAdvice.source === 'ai' ? 'AI explanation' : 'Local explanation' }}</span>
            <p style="font-size: 0.82rem; line-height: 1.5; margin-top: 5px">{{ lastAdvice.summary }}</p>
            <ul class="shopping-note-list">
              <li v-for="(warning, i) in lastAdvice.warnings || []" :key="i">{{ warning }}</li>
            </ul>
          </div>
          <div v-if="recommendations.length" class="stack-sm" style="margin-top: 9px">
            <div v-for="rec in recommendations" :key="rec.id" class="shopping-track-card">
              <p class="strong" style="font-size: 0.82rem">{{ rec.title }}</p>
              <p class="tiny" style="line-height: 1.45; margin-top: 2px">{{ rec.explanation }}</p>
              <p class="tiny" style="margin-top: 2px">{{ rec.kind }} · {{ rec.payload?.source || 'local' }} · {{ rec.created_at?.slice(0, 10) }}</p>
            </div>
          </div>
        </ClayCard>
      </template>

      <!-- GROCERY PROVIDER ADMIN -->
      <template v-else-if="activeModule === 'groceryAdmin'">
        <GroceryAdminPanel />
      </template>
    </div>

    <!-- Manual price sheet -->
    <ClaySheet v-model="manualSheet.open" title="Add observed store price" subtitle="Saved as an unverified branch-specific price.">
      <div class="stack-sm" v-if="manualSheet.variant">
        <p class="tiny"><strong>{{ manualSheet.variant.product_name || manualSheet.variant.name }}</strong> · {{ manualSheet.variant.variant_label || `${manualSheet.variant.package_quantity} ${manualSheet.variant.unit}` }}</p>
        <label class="field" style="margin: 0">
          <span class="field-label">Store branch</span>
          <select v-model="manualSheet.branchId" class="field-select">
            <option value="">Choose a branch</option>
            <option v-for="branch in manualBranchOptions" :key="branch.id" :value="String(branch.id)">{{ branch.name }}{{ branch.branch_name ? ` · ${branch.branch_name}` : '' }} ({{ branch.category_key.replace(/_/g, ' ') }})</option>
          </select>
          <span class="field-hint">Choose a branch only if you observed this price there.</span>
        </label>
        <div class="field-row shopping-field-row">
          <label class="field"><span class="field-label">Price paid/seen (₱ per package)</span><input v-model.trim="manualSheet.price" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="e.g. 250.00" /></label>
          <label class="field"><span class="field-label">Observation date</span><input v-model="manualSheet.date" class="field-input" type="date" /></label>
        </div>
        <label class="field" style="margin: 0">
          <span class="field-label">Availability</span>
          <select v-model="manualSheet.availability" class="field-select">
            <option value="unknown">Unknown</option>
            <option value="in_stock">In stock (observed)</option>
            <option value="out_of_stock">Out of stock (observed)</option>
          </select>
        </label>
        <label class="field" style="margin: 0"><span class="field-label">Note (optional)</span><input v-model.trim="manualSheet.notes" class="field-input" type="text" maxlength="200" placeholder="e.g. shelf tag, regular price" /></label>
        <p v-if="manualError" class="form-error" role="alert" style="margin: 0"><CircleAlert :size="15" style="flex-shrink: 0; margin-top: 1px" /><span>{{ manualError }}</span></p>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="manualSheet.open = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="manualSaving" @click="saveManualPrice">
          <LoaderCircle v-if="manualSaving" :size="15" class="spin" /><Check v-else :size="15" /> Save observation
        </button>
      </template>
    </ClaySheet>

    <!-- Track price sheet -->
    <ClaySheet v-model="trackSheet.open" title="Track product price" subtitle="Get notified when a reliable observation reaches your target.">
      <div class="stack-sm" v-if="trackSheet.variant">
        <p class="tiny"><strong>{{ trackSheet.variant.product_name || trackSheet.variant.name }}</strong> · {{ trackSheet.variant.variant_label || `${trackSheet.variant.package_quantity} ${trackSheet.variant.unit}` }}</p>
        <label class="field" style="margin: 0"><span class="field-label">Target price (₱ per package, optional)</span><input v-model.trim="trackSheet.target" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="e.g. 400" /></label>

        <label class="field" style="margin: 0">
          <span class="field-label">Preferred store branch (optional)</span>
          <select v-model="trackSheet.branchId" class="field-select">
            <option value="">Any branch</option>
            <option v-for="branch in branchOptionsForForms" :key="branch.id" :value="String(branch.id)">{{ branch.name }}{{ branch.branch_name ? ` · ${branch.branch_name}` : '' }}</option>
          </select>
        </label>
        <p class="tiny" style="line-height: 1.45">Only verified observations can trigger an alert. Unverified or expired prices never trigger alerts.</p>
        <p v-if="trackError" class="form-error" role="alert" style="margin: 0"><CircleAlert :size="15" style="flex-shrink: 0; margin-top: 1px" /><span>{{ trackError }}</span></p>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="trackSheet.open = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="trackSaving" @click="saveTrack"><LoaderCircle v-if="trackSaving" :size="15" class="spin" /><BellPlus v-else :size="15" /> Track price</button>
      </template>
    </ClaySheet>

    <!-- Price history sheet -->
    <ClaySheet v-model="historySheet.open" title="Price history" subtitle="Every observation is preserved with its source and date.">
      <div v-if="historySheet.loading" class="shopping-loading"><div class="boot-spinner"></div><p class="tiny">Loading price history…</p></div>
      <div v-else-if="historySheet.data" class="stack-sm">
        <div>
          <p class="strong" style="font-size: 0.86rem">{{ historySheet.data.variant.product_name || historySheet.data.variant.name }}</p>
          <p class="tiny">{{ historySheet.data.variant.brand }} · {{ historySheet.data.variant.package_quantity }} {{ historySheet.data.variant.unit }} · {{ historySheet.branchId ? `branch #${historySheet.branchId}` : 'all branches + unbranched observations' }}</p>
        </div>
        <PriceHistoryChart :history="historySheet.data.history" :currency="historySheet.data.variant.currency || 'PHP'" />
        <div v-if="!historySheet.data.history.length" class="tiny" style="text-align: center; padding: 12px">No observations stored for this product yet.</div>
        <div v-else class="stack-sm">
          <div v-for="obs in historySheet.data.history.slice().reverse()" :key="obs.id" class="row-between" style="gap: 8px; align-items: flex-start">
            <div class="grow" style="min-width: 0">
              <p class="strong" style="font-size: 0.78rem">{{ money(obs.price_minor, obs.currency) }} · {{ obs.source_label || obs.source_key }}</p>
              <p class="tiny">{{ String(obs.observation_timestamp || '').slice(0, 10) }} · {{ obs.branch_name || 'not branch-specific' }} · verified: {{ obs.is_branch_specific ? 'branch-specific' : 'location/community level' }}</p>
              <p class="tiny">{{ obs.availability_status === 'out_of_stock' ? 'Out of stock (as observed)' : obs.availability_status === 'in_stock' ? 'In stock (as observed)' : 'Availability unknown' }}<template v-if="obs.notes"> · {{ obs.notes }}</template></p>
            </div>
            <StorePriceStatus :status="obs.effective_status" />
          </div>
        </div>
        <p class="tiny" style="line-height: 1.45">History keeps original dates and is never overwritten. Expired or unverified prices are labeled and never shown as current branch prices.</p>
      </div>
    </ClaySheet>

    <!-- Quick add to list sheet -->
    <ClaySheet v-model="quickListSheet.open" title="Add product to shopping list" subtitle="Choose an existing list or create a new one.">
      <div class="stack-sm" v-if="quickListSheet.variant">
        <p class="tiny"><strong>{{ quickListSheet.variant.product_name || quickListSheet.variant.name }}</strong> · {{ quickListSheet.variant.package_quantity }} {{ quickListSheet.variant.unit }} package</p>
        <label class="field" style="margin: 0">
          <span class="field-label">Shopping list</span>
          <select v-model="quickListSheet.listId" class="field-select">
            <option value="">+ Create new list</option>
            <option v-for="list in lists" :key="list.id" :value="String(list.id)">{{ list.name }}</option>
          </select>
        </label>
        <label v-if="!quickListSheet.listId" class="field" style="margin: 0"><span class="field-label">New list name</span><input v-model.trim="quickListSheet.newName" class="field-input" type="text" maxlength="120" /></label>
        <div class="field-row shopping-field-row">
          <label class="field"><span class="field-label">Quantity</span><input v-model.trim="quickListSheet.quantity" class="field-input" type="number" inputmode="decimal" min="0.01" step="any" /></label>
          <label class="field"><span class="field-label">Unit</span><select v-model="quickListSheet.unit" class="field-select"><option v-for="unit in UNIT_OPTIONS" :key="unit" :value="unit">{{ unit }}</option></select></label>
        </div>
        <label class="field" style="margin: 0">
          <span class="field-label">Preferred store branch (optional)</span>
          <select v-model="quickListSheet.branchId" class="field-select">
            <option value="">Any store</option>
            <option v-for="branch in branchOptionsForForms" :key="branch.id" :value="String(branch.id)">{{ branch.name }}{{ branch.branch_name ? ` · ${branch.branch_name}` : '' }}</option>
          </select>
        </label>
        <p v-if="quickListError" class="form-error" role="alert" style="margin: 0"><CircleAlert :size="15" style="flex-shrink: 0; margin-top: 1px" /><span>{{ quickListError }}</span></p>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="quickListSheet.open = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="quickListSaving" @click="saveQuickList"><LoaderCircle v-if="quickListSaving" :size="15" class="spin" /><Plus v-else :size="15" /> Add to list</button>
      </template>
    </ClaySheet>

    <!-- Community price submission sheet -->
    <ClaySheet v-model="communitySheet.open" title="Submit community price" subtitle="Stored as pending until moderated and verified.">
      <div class="stack-sm">
        <div class="field-row shopping-field-row">
          <label class="field"><span class="field-label">Product name</span><input v-model.trim="communitySheet.product_name" class="field-input" type="text" maxlength="140" /></label>
          <label class="field"><span class="field-label">Brand (optional)</span><input v-model.trim="communitySheet.brand" class="field-input" type="text" maxlength="80" /></label>
        </div>
        <div class="field-row shopping-field-row">
          <label class="field"><span class="field-label">Variant / size (optional)</span><input v-model.trim="communitySheet.variant_label" class="field-input" type="text" maxlength="80" placeholder="e.g. 5 kg" /></label>
          <label class="field"><span class="field-label">Category</span><select v-model="communitySheet.category_slug" class="field-select"><option v-for="cat in categories.top" :key="cat.slug" :value="cat.slug">{{ cat.name }}</option></select></label>
        </div>
        <div class="field-row shopping-field-row">
          <label class="field"><span class="field-label">Package quantity</span><input v-model.trim="communitySheet.package_quantity" class="field-input" type="number" inputmode="decimal" min="0.01" step="any" /></label>
          <label class="field"><span class="field-label">Unit</span><select v-model="communitySheet.unit" class="field-select"><option v-for="unit in UNIT_OPTIONS" :key="unit" :value="unit">{{ unit }}</option></select></label>
          <label class="field"><span class="field-label">Regular price observed (₱)</span><input v-model.trim="communitySheet.price" class="field-input" type="number" inputmode="decimal" min="0.01" step="0.01" /></label>
        </div>
        <div class="field-row shopping-field-row">
          <label class="field"><span class="field-label">Store branch (optional)</span><select v-model="communitySheet.branch_id" class="field-select"><option value="">Unknown / not branch-specific</option><option v-for="branch in branchOptionsForForms" :key="branch.id" :value="String(branch.id)">{{ branch.name }}{{ branch.branch_name ? ` · ${branch.branch_name}` : '' }}</option></select></label>
          <label class="field"><span class="field-label">Promotional price (₱, optional)</span><input v-model.trim="communitySheet.promotional_price" class="field-input" type="number" inputmode="decimal" min="0.01" step="0.01" /></label>
          <label class="field"><span class="field-label">Observation date</span><input v-model="communitySheet.observation_date" class="field-input" type="date" /></label>
        </div>
        <div class="field-row shopping-field-row">
          <div class="field" style="margin: 0">
            <span class="field-label">Receipt photo (optional)</span>
            <label class="shopping-upload">
              <input type="file" accept="image/*" class="shopping-upload__input" @change="onReceiptFile" />
              <span class="btn btn-soft btn-sm"><Camera :size="14" /> {{ communitySheet.file ? communitySheet.file.name : 'Choose receipt' }}</span>
            </label>
          </div>
          <div class="field" style="margin: 0">
            <span class="field-label">Shelf-label photo (optional)</span>
            <label class="shopping-upload">
              <input type="file" accept="image/*" class="shopping-upload__input" @change="onShelfFile" />
              <span class="btn btn-soft btn-sm"><Camera :size="14" /> {{ communitySheet.shelfFile ? communitySheet.shelfFile.name : 'Choose shelf label' }}</span>
            </label>
          </div>
        </div>
        <span class="field-hint" style="padding-left: 0">Photos are stored on this device only; never uploaded to Dawn AI or exposed publicly.</span>
        <label class="field" style="margin: 0"><span class="field-label">Notes (optional)</span><input v-model.trim="communitySheet.notes" class="field-input" type="text" maxlength="240" /></label>
        <p class="tiny" style="line-height: 1.45">Submissions stay pending until verified. Verified prices can trigger alerts; history is preserved.</p>
        <p v-if="communitySheet.error" class="form-error" role="alert" style="margin: 0"><CircleAlert :size="15" style="flex-shrink: 0; margin-top: 1px" /><span>{{ communitySheet.error }}</span></p>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" :disabled="communitySheet.saving" @click="communitySheet.open = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="communitySheet.saving" @click="saveCommunitySubmission"><LoaderCircle v-if="communitySheet.saving" :size="15" class="spin" /><Camera v-else :size="15" /> Submit for moderation</button>
      </template>
    </ClaySheet>

    <!-- Add catalog product sheet -->
    <ClaySheet v-model="catalogSheet.open" title="Add product to catalog" subtitle="Create a canonical product variant for comparisons.">
      <div class="stack-sm">
        <div class="field-row shopping-field-row">
          <label class="field"><span class="field-label">Product name</span><input v-model.trim="catalogSheet.product_name" class="field-input" type="text" maxlength="160" /></label>
          <label class="field"><span class="field-label">Brand (optional)</span><input v-model.trim="catalogSheet.brand" class="field-input" type="text" maxlength="100" /></label>
        </div>
        <div class="field-row shopping-field-row">
          <label class="field"><span class="field-label">Category</span><select v-model="catalogSheet.category_slug" class="field-select"><option v-for="cat in categories.all" :key="cat.slug" :value="cat.slug">{{ cat.name }}</option></select></label>
          <label class="field"><span class="field-label">Variant / size label</span><input v-model.trim="catalogSheet.variant_label" class="field-input" type="text" maxlength="80" placeholder="e.g. 5 kg" /></label>
        </div>
        <div class="field-row shopping-field-row">
          <label class="field"><span class="field-label">Package quantity</span><input v-model.trim="catalogSheet.package_quantity" class="field-input" type="number" inputmode="decimal" min="0.001" step="any" /></label>
          <label class="field"><span class="field-label">Unit</span><select v-model="catalogSheet.unit" class="field-select"><option v-for="unit in UNIT_OPTIONS" :key="unit" :value="unit">{{ unit }}</option></select></label>
        </div>
        <div class="field-row shopping-field-row">
          <label class="field"><span class="field-label">Barcode (optional)</span><input v-model.trim="catalogSheet.barcode" class="field-input" type="text" inputmode="numeric" maxlength="20" /></label>
          <label class="field"><span class="field-label">SKU (optional)</span><input v-model.trim="catalogSheet.sku" class="field-input" type="text" maxlength="60" /></label>
        </div>
        <label class="field" style="margin: 0"><span class="field-label">Specifications JSON (optional)</span><input v-model.trim="catalogSheet.specifications" class="field-input" type="text" maxlength="500" placeholder='e.g. {"color":"black","warranty":"1 year"}' /></label>
        <p v-if="catalogSheet.error" class="form-error" role="alert" style="margin: 0"><CircleAlert :size="15" style="flex-shrink: 0; margin-top: 1px" /><span>{{ catalogSheet.error }}</span></p>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" :disabled="catalogSheet.saving" @click="catalogSheet.open = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="catalogSheet.saving" @click="saveCatalogProduct"><LoaderCircle v-if="catalogSheet.saving" :size="15" class="spin" /><Plus v-else :size="15" /> Add to catalog</button>
      </template>
    </ClaySheet>

    <!-- New list sheet -->
    <ClaySheet v-model="listSheetOpen" title="New shopping list" subtitle="Planning only — expenses record only after confirmation.">
      <div class="stack-sm">
        <label class="field" style="margin: 0"><span class="field-label">List name</span><input v-model.trim="listForm.name" class="field-input" type="text" maxlength="140" placeholder="e.g. Weekly groceries" /></label>
        <div class="field-row shopping-field-row">
          <label class="field"><span class="field-label">Category</span><select v-model="listForm.categorySlug" class="field-select"><option v-for="cat in categories.top" :key="cat.slug" :value="cat.slug">{{ cat.name }}</option></select></label>
          <label class="field"><span class="field-label">Budget (₱, optional)</span><input v-model.trim="listForm.budget" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" /></label>
        </div>
        <p v-if="listForm.error" class="form-error" role="alert" style="margin: 0"><CircleAlert :size="15" style="flex-shrink: 0; margin-top: 1px" /><span>{{ listForm.error }}</span></p>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="listSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="listForm.saving" @click="createNewList"><LoaderCircle v-if="listForm.saving" :size="15" class="spin" /><Plus v-else :size="15" /> Create list</button>
      </template>
    </ClaySheet>

    <!-- Tracked target edit sheet -->
    <ClaySheet v-model="trackedSheet.open" title="Edit tracked product target" subtitle="Alerts only fire from reliable verified observations.">
      <div class="stack-sm" v-if="trackedSheet.item">
        <p class="tiny"><strong>{{ trackedSheet.item.product_name }}{{ trackedSheet.item.variant_label ? ` · ${trackedSheet.item.variant_label}` : '' }}</strong></p>
        <label class="field" style="margin: 0"><span class="field-label">Target price (₱ per package, optional)</span><input v-model.trim="trackedSheet.target" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" /></label>
        <label class="shopping-check-row"><input v-model="trackedSheet.active" type="checkbox" /><span class="tiny">Keep tracking active</span></label>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="trackedSheet.open = false">Cancel</button>
        <button type="button" class="btn btn-primary" @click="saveTrackedTarget"><Check :size="15" /> Save target</button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Sparkles, ShoppingBasket, LayoutDashboard, Search, MapPin, Scale, ListChecks, ShoppingCart as ShoppingCartIcon, History,
  BellRing, Bell, Lightbulb, Plus, RefreshCw, LoaderCircle, CircleAlert, Info, Check, Trash2, ChevronRight, Barcode,
  Pencil, Camera, Receipt, TriangleAlert, Store, Utensils, Copy, BellPlus, ShieldCheck
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import EmptyState from 'src/components/EmptyState.vue'
import NearbyStoresPanel from 'src/components/shopping/NearbyStoresPanel.vue'
import GroceryPriceComparison from 'src/components/shopping/GroceryPriceComparison.vue'
import PriceHistoryChart from 'src/components/shopping/PriceHistoryChart.vue'
import ShoppingList from 'src/components/shopping/ShoppingList.vue'
import ShoppingCart from 'src/components/shopping/ShoppingCart.vue'
import StorePriceStatus from 'src/components/shopping/StorePriceStatus.vue'
import RetailerSelector from 'src/components/shopping/RetailerSelector.vue'
import LiveProviderResults from 'src/components/shopping/LiveProviderResults.vue'
import GroceryAdminPanel from 'src/components/shopping/GroceryAdminPanel.vue'
import { formatMoney, parseMoney, toMajor } from 'src/utils/money'
import { todayISO } from 'src/utils/dates'
import { STRATEGY_META } from 'src/utils/shopping/constants'
import { useUiStore } from 'src/stores/ui'
import { useAiStore } from 'src/stores/ai'
import { listCategories, createProductWithVariant, lookupBarcode } from 'src/services/shopping/productService'
import {
  addManualPrice, getCatalogPriceData, getPriceHistory, listCommunitySubmissions, listProviderStatuses,
  listSupportedRetailers, refreshPrices, reviewCommunitySubmission, submitCommunityPrice
} from 'src/services/shopping/groceryPriceService'
import { fetchAzLabsComparison } from 'src/services/shopping/groceryProviderService'
import { getSelectedBranches, listCachedStores } from 'src/services/shopping/groceryStoreService'
import {
  applySelectedStrategy, createSession, getSession, listSessions, optimizeSession, planFromRequest,
  saveOptimizationChoice, saveSessionRequirements
} from 'src/services/shopping/shoppingPlanService'
import { generateMealPlanAi } from 'src/services/shopping/shoppingAiService'
import {
  addPlanToCart, createList, createListFromPlan, deleteHistory, getHistoryStats, listHistory, listLists,
  reuseHistoryAsList
} from 'src/services/shopping/shoppingListService'
import { addListItem } from 'src/services/shopping/shoppingListService'
import {
  listAlertsWithNotifications, listTrackedProductsWithPrices, markNotificationRead, removeTrackedProduct,
  trackProduct, updateTrackedProductTarget
} from 'src/services/shopping/trackingService'
import { getSessionRecommendations, getShoppingDashboard } from 'src/services/shopping/shoppingDashboardService'
import { saveJournalFile } from 'src/services/JournalStorage'

const router = useRouter()
const route = useRoute()
const ui = useUiStore()
const ai = useAiStore()

const UNIT_OPTIONS = ['pc', 'kg', 'g', 'l', 'ml', 'pack', 'can', 'bottle', 'sachet', 'pouch', 'box', 'bag', 'dozen']

const moduleTabs = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'budget', label: 'AI Budget Planner', icon: Sparkles },
  { key: 'grocery', label: 'Food & Groceries', icon: ShoppingBasket },
  { key: 'discovery', label: 'Product Discovery', icon: Search },
  { key: 'stores', label: 'Nearby Stores & Selection', icon: MapPin },
  { key: 'compare', label: 'Price Comparison', icon: Scale },
  { key: 'lists', label: 'Shopping Lists', icon: ListChecks, countKey: 'activeLists' },
  { key: 'cart', label: 'Cart', icon: ShoppingCartIcon },
  { key: 'history', label: 'History', icon: History },
  { key: 'tracker', label: 'Price Tracker', icon: BellRing },
  { key: 'alerts', label: 'Price Alerts', icon: Bell, countKey: 'unreadNotifications' },
  { key: 'recommendations', label: 'Recommendations', icon: Lightbulb },
  { key: 'groceryAdmin', label: 'Provider Admin', icon: ShieldCheck }
]

const activeModule = ref('dashboard')
const shoppingNavEl = ref(null)
const shoppingBackTarget = computed(() => route.query.from === 'finance' ? '/finance' : '/more')
const shoppingBackLabel = computed(() => route.query.from === 'finance' ? 'Finance' : 'More')
const globalError = ref('')
const categories = reactive({ top: [], children: [], all: [] })
const session = ref(null)
const sessions = ref([])
const selectedBranches = ref([])
const currentLocation = ref(null)
const requirements = ref([])
const requestText = ref('')
const budgetInput = ref('')
const budgetMode = ref('strict')
const categorySlug = ref('food_groceries')
const transportInput = ref('')
const preferredBranchId = ref('')
const approvalChecked = ref(false)
const interpreting = ref(false)
const optimizing = ref(false)
const optimization = ref(null)
const activeStrategyKey = ref('')
const lastPlan = ref(null)
const lastAdvice = ref(null)
const planError = ref('')
const mealPlan = ref(null)
const mealLoading = ref(false)
const mealParams = reactive({ days: 3, people: 1, mealsPerDay: 3, dietaryText: '' })

const lists = ref([])
const selectedListId = ref(null)
const listSheetOpen = ref(false)
const listForm = reactive({ name: '', categorySlug: 'food_groceries', budget: '', saving: false, error: '' })

const dashboard = ref(null)
const dashboardLoading = ref(false)

const catalogQuery = ref('')
const catalogCategory = ref('food_groceries')
const priceData = ref(null)
const priceLoading = ref(false)
const priceRefreshing = ref(false)
const providerResults = ref([])
const priceError = ref('')
const retailers = ref([])
const selectedRetailers = ref([])
const liveBusy = ref(false)
const liveResult = ref(null)
const liveQueryUsed = ref('')
const cachedBranches = ref([])
const barcodeInput = ref('')
const barcodeBusy = ref(false)

const manualSheet = reactive({ open: false, variant: null, branchId: '', price: '', date: todayISO(), availability: 'unknown', notes: '' })
const manualError = ref('')
const manualSaving = ref(false)
const trackSheet = reactive({ open: false, variant: null, target: '', branchId: '' })
const trackError = ref('')
const trackSaving = ref(false)
const historySheet = reactive({ open: false, loading: false, variant: null, branchId: null, data: null })
const quickListSheet = reactive({ open: false, variant: null, listId: '', newName: 'Shopping list', quantity: '1', unit: 'pc', branchId: '' })
const quickListError = ref('')
const quickListSaving = ref(false)
const communitySheet = reactive({ open: false, saving: false, product_name: '', brand: '', variant_label: '', category_slug: 'food_groceries', package_quantity: '1', unit: 'pc', branch_id: '', price: '', promotional_price: '', observation_date: todayISO(), notes: '', file: null, shelfFile: null, error: '' })
const catalogSheet = reactive({ open: false, saving: false, product_name: '', brand: '', category_slug: 'food_groceries', variant_label: '', package_quantity: '1', unit: 'pc', barcode: '', sku: '', specifications: '', error: '' })

const trackerData = ref({ tracked: [], alerts: [], notifications: [] })
const trackerLoading = ref(false)
const trackedSheet = reactive({ open: false, item: null, target: '', active: true })
const submissions = ref([])
const submissionBusyId = ref(null)
const providerStatuses = ref([])
const recommendations = ref([])
const recommendationsLoading = ref(false)
const historyData = ref({ entries: [], stats: null })
const historyLoading = ref(false)

const moduleTabsComputed = computed(() => moduleTabs.map(tab => ({ ...tab, count: tab.countKey ? dashboard.value?.counts?.[tab.countKey] || 0 : 0 })))

const visibleComparisonBranches = computed(() => {
  const branches = priceData.value?.branches || []
  if (!selectedRetailers.value.length) return branches
  const ids = new Set(retailers.value.filter(item => selectedRetailers.value.includes(item.slug)).map(item => Number(item.id)))
  return branches.filter(branch => ids.has(Number(branch.retailer_id)))
})

function revealActiveModule(smooth = true) {
  const root = shoppingNavEl.value
  if (!root) return
  const active = root.querySelector('.chip--active')
  if (!active) return
  const rootRect = root.getBoundingClientRect()
  const activeRect = active.getBoundingClientRect()
  const fullyVisible = activeRect.left >= rootRect.left + 8 && activeRect.right <= rootRect.right - 8
  if (fullyVisible) return
  const activeCenter = activeRect.left - rootRect.left + root.scrollLeft + activeRect.width / 2
  const target = Math.max(0, activeCenter - root.clientWidth / 2)
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  root.scrollTo({ left: target, behavior: smooth && !reduceMotion ? 'smooth' : 'auto' })
}

watch(activeModule, () => {
  nextTick(() => revealActiveModule(true))
})

function categoryLabel(slug) {
  const match = [...categories.all, ...categories.top].find(cat => cat.slug === slug)
  if (match?.name) return match.name
  const text = String(slug || 'food_groceries').replace(/_/g, ' ').trim()
  return text.replace(/\b\w/g, char => char.toUpperCase())
}

function providerStatus(provider) {
  if (provider?.key === 'government_reference') return { label: 'Reference only', cls: 'badge--butter' }
  if (provider?.key === 'community') return { label: 'On-device', cls: 'badge--sky' }
  if (provider?.available || provider?.configured) return { label: 'Configured', cls: 'badge--mint' }
  return { label: 'Not configured', cls: 'badge--pastel' }
}

function refreshResultStatus(result) {
  if (result?.available && result.observations?.length) return { label: `${result.observations.length} obs`, cls: 'badge--mint' }
  if (result?.available) return { label: 'No matches', cls: 'badge--sky' }
  if (result?.key === 'government_reference') return { label: 'Reference only', cls: 'badge--butter' }
  return { label: 'Unavailable', cls: 'badge--pastel' }
}

function money(minor, currency = 'PHP') {
  return formatMoney(Number(minor) || 0, currency || 'PHP')
}

function categoryHint(slug) {
  return {
    food_groceries: 'Groceries, ingredients, meals and store price comparison',
    clothing_fashion: 'Clothes, shoes, bags and workwear',
    electronics_gadgets: 'Phones, laptops, accessories and gadgets',
    household_home: 'Cleaning, kitchen, appliances and home',
    personal_care: 'Skincare, haircare, hygiene and grooming',
    school_office: 'Notebooks, pens, paper and office supplies',
    health_wellness: 'General wellness and household health essentials',
    other: 'Anything outside predefined categories'
  }[slug] || 'Extensible shopping category'
}

const requestPlaceholder = computed(() => ({
  food_groceries: 'e.g. I have ₱1,500. Help me buy groceries for three days.',
  clothing_fashion: 'e.g. I need affordable clothes for work with a ₱3,000 budget.',
  electronics_gadgets: 'e.g. I have ₱5,000 and need a new keyboard, mouse and headphones.',
  household_home: 'e.g. I want to buy cleaning supplies for my apartment with ₱1,000.',
  personal_care: 'e.g. I need skincare essentials under ₱800.',
  school_office: 'e.g. I need notebooks, pens and bond paper for school with ₱500.',
  health_wellness: 'e.g. I need basic wellness essentials under ₱1,000.',
  other: 'Describe what you need and your budget…'
}[categorySlug.value] || 'Describe what you need and your budget…'))

const budgetTone = computed(() => {
  const status = optimization.value?.budgetStatus
  if (status === 'within_budget' || status === 'no_budget') return 'mint'
  if (status === 'over_budget' || status === 'incomplete') return 'peach'
  return 'lavender'
})
const budgetStatusLabel = computed(() => ({
  within_budget: 'Within budget',
  over_budget: 'Over strict budget — not confirmable',
  over_budget_requires_approval: 'Above budget — approval required',
  no_budget: 'No budget entered',
  incomplete: 'Incomplete — missing prices',
  no_requirements: 'No requirements'
}[optimization.value?.budgetStatus] || 'Optimization'))
const budgetBadgeClass = computed(() => {
  const status = optimization.value?.budgetStatus
  if (status === 'within_budget' || status === 'no_budget') return 'badge--mint'
  if (status === 'over_budget' || status === 'incomplete') return 'badge--peach'
  return 'badge--butter'
})
const strategyList = computed(() => {
  if (!optimization.value) return []
  const keys = ['single_store', 'cheapest_individual', 'multi_store', 'preferred_store', 'budget_constrained']
  return keys.map(key => optimization.value.strategies[key]).filter(Boolean)
})
const optimizationRecommended = computed(() => Boolean(optimization.value?.recommended))
const canUsePlan = computed(() => {
  const opt = optimization.value
  if (!opt || !opt.recommended || !lastPlan.value) return false
  if (opt.recommended.applicable === false || !opt.recommended.complete) return false
  if (opt.budgetStatus === 'incomplete' || opt.budgetStatus === 'over_budget' || opt.budgetStatus === 'no_requirements') return false
  if (opt.requiresApproval && !approvalChecked.value) return false
  return true
})
const manualBranchOptions = computed(() => selectedBranches.value.length ? selectedBranches.value : cachedBranches.value)
const branchOptionsForForms = manualBranchOptions

function parseBudgetInput() {
  const text = String(budgetInput.value ?? '').trim()
  if (!text) return null
  const minor = parseMoney(text, 'PHP')
  if (!Number.isFinite(minor) || minor < 0) throw new Error('Enter a valid budget in pesos (for example 1500 or 1500.50).')
  return minor
}

function parseTransportInput() {
  const text = String(transportInput.value ?? '').trim()
  if (!text) return 0
  const minor = parseMoney(text, 'PHP')
  if (!Number.isFinite(minor) || minor < 0) throw new Error('Enter a valid transport estimate in pesos.')
  return minor
}

function applySession(s) {
  session.value = s
  if (!s) return
  requestText.value = s.request_text || ''
  budgetInput.value = s.budget_minor !== null && s.budget_minor !== undefined ? String(toMajor(s.budget_minor, s.currency || 'PHP')) : ''
  budgetMode.value = s.budget_mode === 'flexible' ? 'flexible' : 'strict'
  categorySlug.value = s.category_slug || 'food_groceries'
  catalogCategory.value = s.category_slug || 'food_groceries'
  requirements.value = (s.requirements || []).map(item => ({
    name: item.name || '', quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
    unit: item.unit || 'pc', essential: item.essential !== false, notes: item.notes || '', brands: Array.isArray(item.brands) ? item.brands : []
  }))
  const loc = s.location || {}
  currentLocation.value = Number.isFinite(Number(loc.latitude)) && Number.isFinite(Number(loc.longitude)) && loc.latitude !== null && loc.longitude !== null && loc.latitude !== undefined && loc.longitude !== undefined
    ? { latitude: Number(loc.latitude), longitude: Number(loc.longitude), label: loc.label || 'Selected location', source: loc.source || 'saved', radiusMeters: loc.radiusMeters }
    : null
  const ctx = s.context || {}
  mealParams.days = ctx.days || 3
  mealParams.people = ctx.people || 1
  mealParams.mealsPerDay = ctx.mealsPerDay || 3
  mealParams.dietaryText = (ctx.dietaryPreferences || []).join(', ')
  optimization.value = null
  lastPlan.value = null
  lastAdvice.value = null
  activeStrategyKey.value = ''
  approvalChecked.value = false
  planError.value = ''
  mealPlan.value = null
}

async function loadCategories() {
  try {
    const result = await listCategories()
    categories.top = result.top
    categories.children = result.children
    categories.all = result.all
  } catch (error) {
    globalError.value = String(error?.message || 'Could not load shopping categories.')
  }
}

async function loadSessions() {
  sessions.value = await listSessions(25).catch(() => [])
}

async function initSession() {
  try {
    await loadSessions()
    const preferred = sessions.value.find(item => ['draft', 'planned', 'saved'].includes(item.status)) || sessions.value[0]
    if (preferred) {
      const full = await getSession(preferred.id)
      applySession(full)
    } else {
      const created = await createSession({ title: 'Shopping session', categorySlug: 'food_groceries', budgetMode: 'strict' })
      applySession(created)
    }
    selectedBranches.value = await loadSelectedBranchesSafe()
    await loadCachedBranches()
  } catch (error) {
    globalError.value = String(error?.message || 'Could not start a shopping session.')
  }
}

async function loadSelectedBranchesSafe() {
  if (!session.value) return []
  try {
    return await getSelectedBranches(session.value.id)
  } catch {
    return []
  }
}

async function loadCachedBranches() {
  try {
    cachedBranches.value = await listCachedStores()
  } catch {
    cachedBranches.value = []
  }
}

async function newSession() {
  try {
    const created = await createSession({ title: 'Shopping session', categorySlug: categorySlug.value || 'food_groceries', budgetMode: 'strict' })
    applySession(created)
    selectedBranches.value = []
    await loadSessions()
    await loadDashboard()
    activeModule.value = 'budget'
    ui.notify('New shopping session started', 'success')
  } catch (error) {
    globalError.value = String(error?.message || 'Could not start a new session.')
  }
}

async function switchModule(key) {
  activeModule.value = key
  if (key === 'dashboard') await loadDashboard()
  if (key === 'lists') await loadLists()
  if (key === 'history') await loadHistoryData()
  if (key === 'tracker' || key === 'alerts') await loadTracker()
  if (key === 'recommendations') await loadRecommendations()
  if (['grocery', 'discovery', 'compare'].includes(key) && !priceData.value) {
    await loadPriceData()
  }
  if (key === 'grocery' && selectedBranches.value.length === 0 && session.value) {
    selectedBranches.value = await loadSelectedBranchesSafe()
  }
}

async function loadDashboard() {
  dashboardLoading.value = true
  try {
    dashboard.value = await getShoppingDashboard()
    providerStatuses.value = dashboard.value.providerStatuses || listProviderStatuses()
  } catch (error) {
    globalError.value = String(error?.message || 'Could not load shopping dashboard.')
  } finally {
    dashboardLoading.value = false
  }
}

function startCategory(slug) {
  categorySlug.value = slug
  catalogCategory.value = slug
  activeModule.value = 'budget'
}

async function onSelectionChanged(branches) {
  selectedBranches.value = branches || []
  if (preferredBranchId.value && !selectedBranches.value.some(branch => String(branch.id) === String(preferredBranchId.value))) preferredBranchId.value = ''
  if (activeModule.value === 'grocery' || activeModule.value === 'compare') {
    if (priceData.value) await loadPriceData()
  }
}

async function onLocationChanged(loc) {
  if (!loc) return
  currentLocation.value = { ...loc }
  if (session.value) session.value = { ...session.value, location: { ...loc } }
}

function addRequirement() {
  requirements.value.push({ name: '', quantity: 1, unit: 'pc', essential: true, notes: '', brands: [] })
}
function removeRequirement(index) {
  requirements.value.splice(index, 1)
}

async function persistRequirementEdits() {
  if (!session.value) throw new Error('No shopping session loaded.')
  const budgetMinor = parseBudgetInput()
  const cleaned = requirements.value
    .map(item => ({ ...item, name: String(item.name || '').trim(), quantity: Math.max(0.0001, Number(item.quantity) || 1), unit: item.unit || 'pc' }))
    .filter(item => item.name)
  if (!cleaned.length) throw new Error('Add at least one product or ingredient requirement.')
  const updated = await saveSessionRequirements(session.value.id, {
    requirements: cleaned,
    budgetMinor,
    budgetMode: budgetMode.value,
    categorySlug: categorySlug.value,
    title: requestText.value.trim().slice(0, 80) || session.value.title
  })
  session.value = updated
  requirements.value = (updated.requirements || []).map(item => ({ ...item }))
  budgetInput.value = updated.budget_minor !== null && updated.budget_minor !== undefined ? String(toMajor(updated.budget_minor, updated.currency || 'PHP')) : ''
  return updated
}

async function saveRequirementsOnly() {
  planError.value = ''
  try {
    await persistRequirementEdits()
    await loadSessions()
    ui.notify('Budget and requirements saved', 'success')
  } catch (error) {
    planError.value = String(error?.message || 'Could not save requirements.')
  }
}

async function handlePlanRequest() {
  if (interpreting.value) return
  if (!requestText.value.trim()) {
    planError.value = 'Describe what you want to buy first.'
    return
  }
  interpreting.value = true
  planError.value = ''
  try {
    const budget = parseBudgetInput()
    await saveSessionRequirements(session.value.id, {
      budgetMinor: budget,
      budgetMode: budgetMode.value,
      categorySlug: categorySlug.value,
      title: requestText.value.trim().slice(0, 80) || session.value.title
    })
    const result = await planFromRequest({
      sessionId: session.value.id,
      text: requestText.value.trim(),
      budgetMinor: budget === null ? undefined : budget,
      budgetMode: budgetMode.value,
      categorySlug: categorySlug.value,
      location: currentLocation.value ? { ...currentLocation.value } : null
    })
    applySession(result.session)
    await loadSessions()
    await loadDashboard()
    ui.notify(`Requirements prepared (${result.interpreted.source === 'ai' ? 'AI-assisted' : 'local deterministic'})`, 'success')
  } catch (error) {
    planError.value = String(error?.message || 'Could not prepare the shopping plan.')
  } finally {
    interpreting.value = false
  }
}

async function runMealPlan() {
  if (mealLoading.value) return
  mealLoading.value = true
  planError.value = ''
  try {
    const prefs = ai.preferences || null
    const result = await generateMealPlanAi({
      request: requestText.value || 'meal plan',
      days: Number(mealParams.days) || 3,
      people: Number(mealParams.people) || 1,
      mealsPerDay: Number(mealParams.mealsPerDay) || 3,
      dietaryPreferences: String(mealParams.dietaryText || '').split(/[,;]+/).map(item => item.trim()).filter(Boolean),
      prefs,
      sessionId: session.value?.id || null
    })
    mealPlan.value = result
    ui.notify(`Meal plan ready (${result.source === 'ai' ? 'AI-assisted' : 'local template'})`, 'success')
  } catch (error) {
    planError.value = String(error?.message || 'Could not generate a meal plan.')
  } finally {
    mealLoading.value = false
  }
}

async function useMealRequirements() {
  if (!mealPlan.value?.groceryRequirements) return
  const reqs = mealPlan.value.groceryRequirements || []
  requirements.value = reqs.map(item => ({
    name: item.name, quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1, unit: item.unit || 'pc', essential: item.essential !== false, notes: item.notes || '', brands: []
  }))
  categorySlug.value = 'food_groceries'
  try {
    await persistRequirementEdits()
    ui.notify('Grocery requirements loaded from the meal plan. Review quantities, then optimize.', 'success')
  } catch (error) {
    planError.value = String(error?.message || 'Could not save meal requirements.')
  }
}

async function runOptimize() {
  if (optimizing.value) return
  optimizing.value = true
  planError.value = ''
  try {
    await persistRequirementEdits()
    const transportMinor = parseTransportInput()
    const result = await optimizeSession(session.value.id, {
      transportEstimateMinor: transportMinor,
      preferredBranchId: preferredBranchId.value ? Number(preferredBranchId.value) : null,
      withAdvice: true,
      requestText: requestText.value
    })
    optimization.value = result.optimization
    activeStrategyKey.value = result.optimization.recommendedStrategy || ''
    lastAdvice.value = result.advice || null
    lastPlan.value = result.plan || null
    approvalChecked.value = false
    if (result.session) {
      session.value = result.session
      selectedBranches.value = await loadSelectedBranchesSafe()
    }
    await loadSessions()
    await loadDashboard()
    await loadRecommendations()
    if (!result.optimization.recommended) ui.notify('No complete priced basket yet — missing prices are listed, not guessed.', 'info')
    else ui.notify('Shopping plan optimized', 'success')
  } catch (error) {
    planError.value = String(error?.message || 'Could not optimize the shopping basket.')
  } finally {
    optimizing.value = false
  }
}

async function optimizeFromGrocery() {
  await runOptimize()
  if (optimization.value) activeModule.value = 'budget'
}

async function chooseStrategy(key) {
  if (!optimization.value || !session.value) return
  optimization.value = applySelectedStrategy(optimization.value, key)
  activeStrategyKey.value = key
  approvalChecked.value = false
  try {
    lastPlan.value = await saveOptimizationChoice(session.value.id, optimization.value, lastAdvice.value)
  } catch (error) {
    planError.value = String(error?.message || 'Could not save this strategy choice.')
  }
}

async function usePlanInCart() {
  if (!canUsePlan.value || !lastPlan.value) return
  try {
    await addPlanToCart(session.value.id, lastPlan.value.id)
    await loadDashboard()
    activeModule.value = 'cart'
    ui.notify('Plan added to the shopping cart', 'success')
  } catch (error) {
    planError.value = String(error?.message || 'Could not add the plan to the cart.')
  }
}

async function createListFromOptimization() {
  if (!lastPlan.value) return
  try {
    const list = await createListFromPlan(lastPlan.value.id)
    await loadLists()
    selectedListId.value = list.id
    await loadDashboard()
    activeModule.value = 'lists'
    ui.notify('Shopping list created', 'success')
  } catch (error) {
    planError.value = String(error?.message || 'Could not create a shopping list from this plan.')
  }
}

// ---------- Catalog / prices ----------

async function loadPriceData({ refresh = false } = {}) {
  if (!session.value) return
  priceLoading.value = true
  priceError.value = ''
  try {
    if (refresh) {
      priceRefreshing.value = true
      const result = await refreshPrices({
        query: String(catalogQuery.value || '').trim(),
        categorySlug: catalogCategory.value || '',
        currency: 'PHP',
        location: currentLocation.value ? { label: currentLocation.value.label, name: currentLocation.value.label } : null
      })
      providerResults.value = result.providerResults || []
      if (result.storedObservations || result.duplicateObservations) {
        ui.notify(`Prices refreshed: ${result.storedObservations} new observation(s), ${result.duplicateObservations} already stored`, 'info')
      } else if (result.offline) {
        ui.notify('Offline — showing cached catalog observations with original timestamps.', 'info')
      }
    }
    priceData.value = await getCatalogPriceData({
      query: String(catalogQuery.value || '').trim(),
      categorySlug: catalogCategory.value || '',
      selectedBranchIds: selectedBranches.value.map(branch => branch.id),
      center: currentLocation.value ? { latitude: currentLocation.value.latitude, longitude: currentLocation.value.longitude } : null
    })
  } catch (error) {
    priceError.value = String(error?.message || 'Could not load product prices.')
  } finally {
    priceRefreshing.value = false
    priceLoading.value = false
  }
}

async function refreshAndSearch() {
  if (!catalogQuery.value.trim()) {
    priceError.value = 'Enter a product search term first (for example rice, eggs or cooking oil).'
    return
  }
  await loadPriceData({ refresh: true })
}

async function checkLivePrices() {
  const query = String(catalogQuery.value || '').trim()
  if (!query) {
    priceError.value = 'Enter a product search term first (for example rice 5kg, eggs or cooking oil).'
    return
  }
  if (liveBusy.value) return
  liveBusy.value = true
  liveQueryUsed.value = query
  try {
    liveResult.value = await fetchAzLabsComparison({ query })
  } finally {
    liveBusy.value = false
  }
}

async function openCommunityFromLive(match) {
  const firstOffer = match?.offers?.[0] || null
  openCommunitySheet()
  communitySheet.product_name = String(match?.name || firstOffer?.product_name || '').slice(0, 140)
  communitySheet.variant_label = String(match?.size || firstOffer?.size || '').slice(0, 80)
  communitySheet.notes = 'Reported after checking a live provider listing. Confirm the price at the store.'
}

async function runBarcodeLookup() {
  if (!barcodeInput.value.trim() || barcodeBusy.value) return
  barcodeBusy.value = true
  priceError.value = ''
  try {
    const result = await lookupBarcode(barcodeInput.value.trim())
    catalogQuery.value = result.variant.product_name || result.variant.name
    catalogCategory.value = result.variant.category_slug || ''
    barcodeInput.value = ''
    await loadPriceData()
    ui.notify(result.cached ? 'Product found in local catalog' : `Product loaded from Open Food Facts: ${result.variant.product_name || result.variant.name}`, 'success')
  } catch (error) {
    priceError.value = String(error?.message || 'Barcode lookup failed.')
  } finally {
    barcodeBusy.value = false
  }
}

function openCatalogSheet() {
  Object.assign(catalogSheet, {
    open: true, saving: false, product_name: '', brand: '', category_slug: categorySlug.value || 'food_groceries',
    variant_label: '', package_quantity: '1', unit: 'pc', barcode: '', sku: '', specifications: '', error: ''
  })
}

async function saveCatalogProduct() {
  if (catalogSheet.saving) return
  catalogSheet.saving = true
  catalogSheet.error = ''
  try {
    if (!catalogSheet.product_name.trim()) throw new Error('Product name is required.')
    let specifications = {}
    if (catalogSheet.specifications.trim()) {
      try {
        const parsed = JSON.parse(catalogSheet.specifications)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not object')
        specifications = parsed
      } catch {
        throw new Error('Specifications must be a valid JSON object, for example {"color":"black"}.')
      }
    }
    const result = await createProductWithVariant({
      product_name: catalogSheet.product_name.trim(),
      brand: catalogSheet.brand.trim(),
      category_slug: catalogSheet.category_slug,
      variant_label: catalogSheet.variant_label.trim(),
      package_quantity: Number(catalogSheet.package_quantity) || 1,
      unit: catalogSheet.unit,
      barcode: catalogSheet.barcode.trim(),
      sku: catalogSheet.sku.trim(),
      specifications
    })
    catalogSheet.open = false
    catalogQuery.value = catalogSheet.product_name.trim()
    catalogCategory.value = catalogSheet.category_slug
    await loadPriceData()
    ui.notify(result.duplicate ? 'A comparable variant already exists in the catalog.' : 'Product added to catalog', result.duplicate ? 'info' : 'success')
  } catch (error) {
    catalogSheet.error = String(error?.message || 'Could not add product.')
  } finally {
    catalogSheet.saving = false
  }
}

function openManualPrice(variant) {
  manualError.value = ''
  manualSheet.variant = variant
  manualSheet.branchId = selectedBranches.value[0] ? String(selectedBranches.value[0].id) : ''
  manualSheet.price = ''
  manualSheet.date = todayISO()
  manualSheet.availability = 'unknown'
  manualSheet.notes = ''
  manualSheet.open = true
  loadCachedBranches()
}

async function saveManualPrice() {
  if (manualSaving.value) return
  manualSaving.value = true
  manualError.value = ''
  try {
    if (!manualSheet.branchId) throw new Error('Choose the store branch where you observed this price.')
    await addManualPrice({
      variant_id: manualSheet.variant.id,
      branch_id: Number(manualSheet.branchId),
      price: manualSheet.price,
      observation_date: manualSheet.date,
      availability_status: manualSheet.availability,
      notes: manualSheet.notes
    })
    manualSheet.open = false
    await loadPriceData()
    await loadDashboard()
    ui.notify('Unverified branch price observation saved', 'success')
  } catch (error) {
    manualError.value = String(error?.message || 'Could not save price observation.')
  } finally {
    manualSaving.value = false
  }
}

function openTrack(variant) {
  trackError.value = ''
  trackSheet.variant = variant
  trackSheet.target = ''
  trackSheet.branchId = selectedBranches.value[0] ? String(selectedBranches.value[0].id) : ''
  trackSheet.open = true
  loadCachedBranches()
}

async function saveTrack() {
  if (trackSaving.value) return
  trackSaving.value = true
  trackError.value = ''
  try {
    await trackProduct({
      variant_id: trackSheet.variant.id,
      target_price: trackSheet.target ? trackSheet.target : null,
      preferred_branch_id: trackSheet.branchId ? Number(trackSheet.branchId) : null
    })
    trackSheet.open = false
    await loadDashboard()
    ui.notify('Product tracked for price alerts', 'success')
  } catch (error) {
    trackError.value = String(error?.message || 'Could not track this product.')
  } finally {
    trackSaving.value = false
  }
}

async function openHistory(payload) {
  const variantId = payload?.variant?.id ?? payload?.variantId
  const branchId = payload?.branchId ?? null
  if (!variantId) return
  historySheet.open = true
  historySheet.loading = true
  historySheet.variant = payload.variant || null
  historySheet.branchId = branchId
  historySheet.data = null
  try {
    historySheet.data = await getPriceHistory(variantId, { branchId })
    if (!historySheet.variant) historySheet.variant = historySheet.data.variant
  } catch (error) {
    priceError.value = String(error?.message || 'Could not load price history.')
    historySheet.open = false
  } finally {
    historySheet.loading = false
  }
}

async function openQuickList(variant) {
  await loadLists()
  quickListError.value = ''
  quickListSheet.variant = variant
  quickListSheet.listId = selectedListId.value ? String(selectedListId.value) : (lists.value[0] ? String(lists.value[0].id) : '')
  quickListSheet.newName = 'Shopping list'
  quickListSheet.quantity = String(variant.package_quantity || 1)
  quickListSheet.unit = variant.unit || 'pc'
  quickListSheet.branchId = selectedBranches.value[0] ? String(selectedBranches.value[0].id) : ''
  quickListSheet.open = true
  loadCachedBranches()
}

async function saveQuickList() {
  if (quickListSaving.value) return
  quickListSaving.value = true
  quickListError.value = ''
  try {
    const variant = quickListSheet.variant
    const quantity = Number(quickListSheet.quantity)
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Enter a quantity greater than zero.')
    const item = {
      variant_id: variant.id,
      product_name: variant.product_name || variant.name,
      brand: variant.brand || '',
      quantity,
      unit: quickListSheet.unit || variant.unit || 'pc',
      preferred_branch_id: quickListSheet.branchId ? Number(quickListSheet.branchId) : null
    }
    let targetListId = quickListSheet.listId ? Number(quickListSheet.listId) : null
    if (targetListId) {
      await addListItem(targetListId, item)
    } else {
      const name = quickListSheet.newName.trim() || 'Shopping list'
      const created = await createList({ name, categorySlug: variant.category_slug || categorySlug.value || 'food_groceries', items: [item] })
      targetListId = created.id
    }
    quickListSheet.open = false
    await loadLists()
    selectedListId.value = targetListId
    await loadDashboard()
    ui.notify('Added to shopping list', 'success')
  } catch (error) {
    quickListError.value = String(error?.message || 'Could not add to the list.')
  } finally {
    quickListSaving.value = false
  }
}

function openCommunitySheet() {
  Object.assign(communitySheet, {
    open: true, saving: false, product_name: catalogQuery.value || '', brand: '', variant_label: '',
    category_slug: categorySlug.value || 'food_groceries', package_quantity: '1', unit: 'pc', branch_id: '',
    price: '', promotional_price: '', observation_date: todayISO(), notes: '', file: null, shelfFile: null, error: ''
  })
  loadCachedBranches()
}

function onReceiptFile(event) {
  communitySheet.file = event?.target?.files?.[0] || null
}
function onShelfFile(event) {
  communitySheet.shelfFile = event?.target?.files?.[0] || null
}

async function storeUploadedImage(file) {
  if (!file) return ''
  try {
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '')
      reader.onerror = () => reject(new Error('Could not read image'))
      reader.readAsDataURL(file)
    })
    if (!base64) return ''
    const extension = String(file.name || '').split('.').pop() || 'jpg'
    return await saveJournalFile({ base64, mimeType: file.type || 'image/jpeg', fileName: file.name, folder: 'shopping', extension })
  } catch {
    return ''
  }
}

async function saveCommunitySubmission() {
  if (communitySheet.saving) return
  communitySheet.saving = true
  communitySheet.error = ''
  try {
    if (!communitySheet.product_name.trim()) throw new Error('Product name is required.')
    const receiptRef = await storeUploadedImage(communitySheet.file)
    const shelfRef = await storeUploadedImage(communitySheet.shelfFile)
    await submitCommunityPrice({
      product_name: communitySheet.product_name.trim(),
      brand: communitySheet.brand.trim(),
      variant_label: communitySheet.variant_label.trim(),
      category_slug: communitySheet.category_slug,
      package_quantity: Number(communitySheet.package_quantity) || 1,
      unit: communitySheet.unit,
      branch_id: communitySheet.branch_id ? Number(communitySheet.branch_id) : null,
      price: communitySheet.price,
      promotional_price: communitySheet.promotional_price,
      observation_date: communitySheet.observation_date,
      notes: communitySheet.notes.trim(),
      receipt_image_ref: receiptRef,
      shelf_image_ref: shelfRef
    })
    communitySheet.open = false
    ui.notify('Community price submitted — pending moderation/verification', 'success')
    await loadTracker()
  } catch (error) {
    communitySheet.error = String(error?.message || 'Could not submit the price.')
  } finally {
    communitySheet.saving = false
  }
}

// ---------- Lists / cart / history ----------

async function loadLists() {
  try {
    lists.value = await listLists({ limit: 50 })
    if (selectedListId.value && !lists.value.some(list => Number(list.id) === Number(selectedListId.value))) selectedListId.value = lists.value[0]?.id || null
    if (!selectedListId.value && lists.value.length) selectedListId.value = lists.value[0].id
  } catch (error) {
    globalError.value = String(error?.message || 'Could not load shopping lists.')
  }
}

function openList(id) {
  selectedListId.value = id
  activeModule.value = 'lists'
  loadLists()
}

function openNewListSheet() {
  Object.assign(listForm, { name: '', categorySlug: categorySlug.value || 'food_groceries', budget: '', saving: false, error: '' })
  listSheetOpen.value = true
}

async function createNewList() {
  if (listForm.saving) return
  listForm.saving = true
  listForm.error = ''
  try {
    const name = listForm.name.trim() || 'Shopping list'
    let budgetMinor = null
    if (String(listForm.budget || '').trim()) {
      const parsed = parseMoney(String(listForm.budget), 'PHP')
      if (!Number.isFinite(parsed) || parsed < 0) throw new Error('Enter a valid budget.')
      budgetMinor = parsed
    }
    const list = await createList({ name, categorySlug: listForm.categorySlug, budgetMinor, sessionId: session.value?.id || null })
    listSheetOpen.value = false
    await loadLists()
    selectedListId.value = list.id
    await loadDashboard()
    ui.notify('Shopping list created', 'success')
  } catch (error) {
    listForm.error = String(error?.message || 'Could not create list.')
  } finally {
    listForm.saving = false
  }
}

async function onListDuplicated(list) {
  await loadLists()
  if (list?.id) selectedListId.value = list.id
  ui.notify('List duplicated', 'success')
}
async function onListDeleted() {
  selectedListId.value = null
  await loadLists()
  await loadDashboard()
  ui.notify('List deleted', 'info')
}
async function onListConfirmed(result) {
  await loadLists()
  await loadHistoryData()
  await loadDashboard()
  ui.notify(`Purchase confirmed and recorded in Finance: ${money(result.totalMinor, session.value?.currency)}`, 'success')
  activeModule.value = 'history'
}
async function onListChanged() {
  await loadLists()
  await loadDashboard()
}
async function onListHistory(item) {
  if (!item?.variant_id) return
  await openHistory({ variantId: item.variant_id, branchId: item.preferred_branch_id || null })
}
async function onCartConfirmed(result) {
  await loadHistoryData()
  await loadDashboard()
  await loadLists()
  ui.notify(`Purchase confirmed and recorded in Finance: ${money(result.totalMinor, session.value?.currency)}`, 'success')
  activeModule.value = 'history'
}
async function onCartChanged() {
  await loadDashboard()
}
async function onCartSavedList(list) {
  await loadLists()
  if (list?.id) selectedListId.value = list.id
  await loadDashboard()
  activeModule.value = 'lists'
  ui.notify('Cart saved as shopping list', 'success')
}

async function loadHistoryData() {
  historyLoading.value = true
  try {
    const [entries, stats] = await Promise.all([listHistory(60), getHistoryStats(150)])
    historyData.value = { entries, stats }
  } catch (error) {
    globalError.value = String(error?.message || 'Could not load shopping history.')
  } finally {
    historyLoading.value = false
  }
}

async function reuseHistory(entry) {
  try {
    const list = await reuseHistoryAsList(entry.id)
    await loadLists()
    selectedListId.value = list.id
    activeModule.value = 'lists'
    ui.notify('History reused as a new shopping list', 'success')
  } catch (error) {
    globalError.value = String(error?.message || 'Could not reuse history.')
  }
}

async function removeHistory(entry) {
  try {
    await deleteHistory(entry.id)
    await loadHistoryData()
    await loadDashboard()
    ui.notify('History entry deleted', 'info')
  } catch (error) {
    globalError.value = String(error?.message || 'Could not delete history entry.')
  }
}

// ---------- Tracker / alerts / recommendations ----------

async function loadTracker() {
  trackerLoading.value = true
  try {
    const [tracked, alertData, subs] = await Promise.all([
      listTrackedProductsWithPrices(),
      listAlertsWithNotifications(),
      listCommunitySubmissions({ limit: 80 })
    ])
    trackerData.value = { tracked, alerts: alertData.alerts, notifications: alertData.notifications }
    submissions.value = subs
    providerStatuses.value = listProviderStatuses()
  } catch (error) {
    globalError.value = String(error?.message || 'Could not load price tracking data.')
  } finally {
    trackerLoading.value = false
  }
}

function openTrackEdit(item) {
  trackedSheet.item = item
  trackedSheet.target = item.target_price_minor !== null && item.target_price_minor !== undefined ? String(item.target_price_minor / 100) : ''
  trackedSheet.active = Boolean(item.active)
  trackedSheet.open = true
}

async function saveTrackedTarget() {
  if (!trackedSheet.item) return
  try {
    let targetPrice = null
    if (String(trackedSheet.target || '').trim()) {
      const minor = parseMoney(String(trackedSheet.target), trackedSheet.item.currency || 'PHP')
      if (!Number.isFinite(minor) || minor < 0) throw new Error('Enter a valid target price.')
      targetPrice = trackedSheet.target
    }
    await updateTrackedProductTarget(trackedSheet.item.id, { target_price: targetPrice, active: trackedSheet.active })
    trackedSheet.open = false
    await loadTracker()
    await loadDashboard()
    ui.notify('Tracked product updated', 'success')
  } catch (error) {
    ui.notify(String(error?.message || 'Could not update tracked product.'), 'error')
  }
}

async function untrack(item) {
  try {
    await removeTrackedProduct(item.id)
    await loadTracker()
    await loadDashboard()
    ui.notify('Product removed from tracking', 'info')
  } catch (error) {
    ui.notify(String(error?.message || 'Could not remove tracked product.'), 'error')
  }
}

async function reviewSubmission(sub, decision) {
  if (submissionBusyId.value) return
  submissionBusyId.value = sub.id
  try {
    const result = await reviewCommunitySubmission(sub.id, {
      decision,
      note: decision === 'verified'
        ? 'Verified in Dawn Planner moderation'
        : decision === 'needs_evidence'
          ? 'Additional receipt or shelf-label evidence requested'
          : 'Rejected in Dawn Planner moderation',
      reviewedBy: 'local-admin'
    })
    await loadTracker()
    await loadDashboard()
    if (decision === 'verified') {
      ui.notify(`Submission verified${result.triggered?.length ? ` · ${result.triggered.length} price alert(s) triggered` : ''}`, 'success')
      if (priceData.value) await loadPriceData()
    } else if (decision === 'needs_evidence') {
      ui.notify('Evidence requested — report stays pending', 'info')
    } else {
      ui.notify('Submission rejected — no observation created', 'info')
    }
  } catch (error) {
    ui.notify(String(error?.message || 'Could not review submission.'), 'error')
  } finally {
    submissionBusyId.value = null
  }
}

async function markRead(note) {
  try {
    await markNotificationRead(note.id)
    await loadTracker()
    await loadDashboard()
  } catch (error) {
    ui.notify(String(error?.message || 'Could not mark notification read.'), 'error')
  }
}

async function loadRecommendations() {
  if (!session.value) return
  recommendationsLoading.value = true
  try {
    recommendations.value = await getSessionRecommendations(session.value.id, 30)
  } catch {
    recommendations.value = []
  } finally {
    recommendationsLoading.value = false
  }
}

onMounted(async () => {
  ai.refresh(true).catch(() => {})
  await Promise.all([loadCategories(), initSession()])
  await loadDashboard()
  try { retailers.value = await listSupportedRetailers() } catch { retailers.value = [] }
  providerStatuses.value = listProviderStatuses()
  if (categorySlug.value) catalogCategory.value = categorySlug.value
  nextTick(() => revealActiveModule(false))
})
</script>

<style scoped>
/* Shopping intelligence workspace */
.shopping-nav {
  gap: 7px;
  padding: 2px 2px 4px;
  margin: 0 0 2px;
}
.shopping-nav__chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.76rem;
  padding: 7px 12px;
  flex-shrink: 0;
  white-space: nowrap;
}
.shopping-session-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: 15px;
  background: var(--surface-muted);
}
.shopping-session-bar__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
  flex: 1 1 220px;
}
.shopping-session-bar__title {
  font-size: 0.8rem;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.shopping-upload {
  position: relative;
  display: inline-flex;
  cursor: pointer;
}
.shopping-upload__input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  overflow: hidden;
}
.shopping-field-row--3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.shopping-nav__count {
  min-width: 17px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--clay-strong, #8f614e);
  color: #fffdf9;
  font-size: 0.6rem;
  font-weight: 800;
  line-height: 1.5;
}
.shopping-loading {
  display: grid;
  justify-items: center;
  gap: 9px;
  padding: 24px 0;
}
.shopping-hero__title {
  font-size: 1rem;
  font-weight: 800;
  line-height: 1.3;
  color: var(--tone-ink, var(--text));
}
.shopping-stat-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
  gap: 9px;
}
.shopping-stat-grid > .clay-card {
  border-radius: 18px;
}
.shopping-stat {
  font-size: 1.12rem;
  font-weight: 800;
  line-height: 1.2;
  margin: 2px 0;
}
.shopping-category-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(142px, 1fr));
  gap: 9px;
}
.shopping-category {
  border: 0;
  border-radius: 18px;
  padding: 11px;
  text-align: left;
  font: inherit;
  color: var(--tone-ink, #45434a);
  cursor: pointer;
  box-shadow: var(--clay-shadow-sm);
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 78px;
}
.shopping-category__name {
  font-size: 0.8rem;
  font-weight: 800;
  line-height: 1.25;
}
.shopping-category__desc {
  font-size: 0.65rem;
  font-weight: 600;
  line-height: 1.35;
  opacity: 0.82;
}
.shopping-two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.shopping-two-col > .clay-card {
  border-radius: 18px;
}
.shopping-mini-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  border: 0;
  border-radius: 12px;
  padding: 7px 8px;
  background: var(--surface-muted);
  font: inherit;
  color: var(--text);
  text-align: left;
  cursor: pointer;
}
.shopping-mini-row strong {
  font-size: 0.78rem;
}
.shopping-provider-row {
  display: grid;
  grid-template-columns: 108px minmax(0, 1fr);
  align-items: start;
  column-gap: 10px;
  padding: 4px 0;
}
.shopping-provider-row .badge {
  justify-self: start;
  white-space: nowrap;
}
.shopping-provider-results {
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid var(--surface-muted);
}
.shopping-provider-results > div + div {
  margin-top: 2px;
}
.shopping-req-row {
  display: grid;
  grid-template-columns: minmax(100px, 1fr) 74px 72px auto 32px;
  gap: 6px;
  align-items: center;
}
.shopping-req-row .field-input,
.shopping-req-row .field-select {
  padding: 7px 8px;
  min-height: 36px;
  font-size: 0.78rem;
}
.shopping-req-essential {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}
.shopping-req-essential input {
  accent-color: var(--mint-strong, #2f7a59);
}
.shopping-meal-card {
  padding: 9px 10px;
  border-radius: 14px;
  background: var(--surface-muted);
}
.shopping-opt-totals {
  display: flex;
  flex-wrap: wrap;
  gap: 14px 20px;
  margin-top: 9px;
  justify-content: space-between;
}
.shopping-opt-total {
  font-size: 1rem;
}
.shopping-note-list {
  margin: 7px 0 0;
  padding-left: 17px;
  display: grid;
  gap: 3px;
  font-size: 0.72rem;
  line-height: 1.45;
  color: var(--tone-ink-soft, var(--text-soft));
}
.shopping-advice {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.35);
  font-size: 0.78rem;
  line-height: 1.5;
}
.shopping-strategy-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(158px, 1fr));
  gap: 9px;
}
.shopping-strategy {
  text-align: left;
  border: 0;
  border-radius: 18px;
  padding: 10px;
  background: var(--surface);
  box-shadow: var(--clay-shadow-sm);
  font: inherit;
  color: var(--text);
  cursor: pointer;
}
.shopping-strategy--active {
  box-shadow: var(--clay-shadow-sm), 0 0 0 2px var(--mint-strong, #2f7a59);
}
.shopping-strategy--disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.shopping-opt-item {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  padding: 8px 0;
  border-bottom: 1px solid var(--surface-muted);
}
.shopping-opt-item:last-child {
  border-bottom: 0;
}
.shopping-missing-box {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 13px;
  background: var(--surface-muted);
}
.shopping-missing-box p + p {
  margin-top: 2px;
}
.shopping-approval {
  margin-top: 8px;
  font-size: 0.76rem;
  line-height: 1.45;
}
.shopping-approval label {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  cursor: pointer;
}
.shopping-approval input {
  accent-color: var(--mint-strong, #2f7a59);
  margin-top: 2px;
}
.shopping-warning-box {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 13px;
  background: var(--peach);
  color: var(--tone-ink, #45434a);
  font-size: 0.74rem;
  font-weight: 700;
  line-height: 1.45;
}
.shopping-steps {
  margin: 5px 0 0;
  padding-left: 18px;
  display: grid;
  gap: 3px;
  font-size: 0.75rem;
  line-height: 1.45;
  color: var(--text-soft);
}
.shopping-search-row {
  display: flex;
  gap: 7px;
  align-items: center;
  flex-wrap: wrap;
}
.shopping-search-row .field-input {
  flex: 1;
  min-width: 150px;
}
.shopping-search-row--wrap .field-input.grow {
  flex: 1 1 220px;
}
.shopping-track-card {
  padding: 9px 10px;
  border-radius: 15px;
  background: var(--surface-muted);
}
.shopping-track-card--unread {
  box-shadow: inset 3px 0 0 var(--clay-strong, #8f614e);
}
.shopping-check-row {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
@media (max-width: 560px) {
  .shopping-field-row,
  .shopping-field-row--3 {
    grid-template-columns: 1fr;
    gap: 9px;
  }
  .shopping-session-bar {
    align-items: flex-start;
  }
  .shopping-session-bar > .btn {
    width: 100%;
  }
  .shopping-search-row > .field-input,
  .shopping-search-row > .field-select {
    flex: 1 1 100%;
    max-width: none !important;
  }
}
@media (max-width: 640px) {
  .shopping-two-col {
    grid-template-columns: 1fr;
  }
  .shopping-req-row {
    grid-template-columns: minmax(0, 1fr) 86px auto 32px;
  }
  .shopping-req-row > :first-child {
    grid-column: 1 / -1;
  }
  .shopping-req-qty {
    grid-column: 1;
    grid-row: 2;
  }
  .shopping-req-unit {
    grid-column: 2;
    grid-row: 2;
  }
  .shopping-req-essential {
    grid-column: 3;
    grid-row: 2;
  }
  .shopping-req-row .icon-btn {
    grid-column: 4;
    grid-row: 2;
    justify-self: end;
  }
}
</style>
