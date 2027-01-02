# Dawn Planner – AI Shopping Intelligence (Batch 10)

Integrated shopping, grocery price comparison and budget optimization under **Finance → AI Shopping Intelligence** (`/finance/shopping`) plus the Finance tab/link and More/Command Center shortcuts.

## Architecture reused

Dawn Planner is an offline-first Vue 3 + Quasar + Pinia + Capacitor app where authoritative data lives in local SQLite via repositories → services → pages. There is no application REST backend; the only server component is the optional Dawn AI gateway. This batch follows the existing architecture:

- **Local SQLite/services remain authoritative** for products, stores, observations, lists, carts, totals, history and alerts.
- **Money** uses integer minor units (`src/utils/money.js`: `parseMoney`, `fromMajor`, `toMajor`, `formatMoney`). All optimizer and list/cart calculations use integer minor units.
- **Finance writes** happen only through `FinanceService.saveTransaction` after explicit purchase confirmation.
- **AI** reuses the existing Dawn AI gateway/orchestrator (`runStructuredAi`), structured JSON validation and deterministic local fallbacks.
- **Mapping/location** reuses Leaflet 1.9.4, `LocationSearchService` (OSM tiles, Capacitor Geolocation, Nominatim), and `LocationMapPicker` patterns.
- **Notifications** reuse `NotificationService` with a new `shopping` module (`settings.notifications.shopping` defaults to true).
- **Images**: optional community receipt/price-tag photos are stored locally via `saveJournalFile` under the `shopping` folder; they are never uploaded to Dawn AI.

## Database (migration 23 – additive)

Migrations 1–22 are untouched. Migration 23 (`dawn_shopping_batch10`, schema version 23) adds:

- `shopping_categories` (seeded 8 top-level + subcategories; extensible)
- `grocery_establishment_categories` (seeded exactly `puregold`, `robinsons_supermarket`, `sm_supermarket`, `other_grocery`)
- `grocery_stores`, `grocery_store_branches` (OSM IDs, address, coordinates, phone/website, hours + source, business status, price sync status, metadata; indexes on category/location/external id)
- `products`, `product_variants`, `product_identifiers` (barcode/SKU/retailer IDs, package quantity/unit, weight/volume, specifications JSON)
- `price_observations` (immutable observation history: minor-unit price, currency, unit price, unit, quantity, observation/published/retrieved/verified timestamps, verification status, availability, source key/id/url, branch nullability, `is_branch_specific`, notes, submitter)
- `community_price_submissions` (pending/verified/rejected moderation workflow; optional local receipt photo ref)
- `shopping_sessions`, `user_selected_stores` (branch-level selections per session)
- `shopping_plans`, `shopping_plan_items` (strategy totals, package price, unit price, line total, source/status)
- `shopping_lists`, `shopping_list_items`, `shopping_cart_items`, `shopping_history`
- `tracked_products`, `price_alerts`, `price_notifications`
- `shopping_ai_requests`, `shopping_ai_recommendations`, `shopping_optimization_results`

Provider credentials are not stored in SQLite. Prices require a non-negative integer price; verification status is constrained to the transparent status set.

## Services and pure logic

`src/utils/shopping/`:
- `constants.js` – establishment/source/strategy metadata.
- `units.js` – conservative unit normalization/conversion and package/unit-price calculations (only known conversions; incompatible units never compare).
- `productMatching.js` – barcode/SKU/brand/name/package/attribute matching. Different package sizes or brands are not treated as identical products.
- `priceFreshness.js` – freshness evaluation: live → recently verified → historical → expired downgrades, with unverified/reference never upgraded.
- `storeClassification.js` – exact classification rules, Overpass query builder, OSM normalization, Haversine, OSRM normalization. SM Savemore/Hypermarket/Robinsons Easymart are intentionally kept under `other_grocery`.
- `intentParser.js` – deterministic budget/category/days/people/items/brands/budget-mode extraction for local fallback and grounding hints.
- `mealPlanner.js` – deterministic meal templates, dietary filters, substitutions and aggregated grocery requirements; nutrition is not estimated.
- `shoppingPlanValidation.js` – validators for AI requirements/meal/advice outputs; price/total fields from AI are ignored.
- `budgetOptimizer.js` – deterministic integer-minor optimizer with single-store, lowest-unit/cheapest individual, multi-store trip-cost evaluation, preferred-store and budget-first strategies; strict vs flexible budget rules; optional item dropping; missing/incompatible/expired/out-of-stock/reference handling.

`src/services/shopping/`:
- `productService.js` – catalog categories, search with top-level/subcategory expansion, create product+variant, ingest catalog products without duplicates/comparable mismatches, barcode lookup (local catalog first, existing Open Food Facts lookup fallback).
- `priceProviders.js` – provider adapters:
  - `PuregoldPriceProvider`, `RobinsonsPriceProvider`, `SMPriceProvider`, `IndependentGroceryPriceProvider` – built behind the common interface; currently unavailable because no authorized live feed is configured (no scraping, no fabricated prices).
  - `OpenPricesProvider` – public Open Prices API (`PHP`, recent observations) with client-side product/location filtering; Open Prices observations are stored as unverified and never branch-specific.
  - `CommunityPriceProvider` – local manual/community observations.
  - `GovernmentReferencePriceProvider` – reference feeds only; never converted to branch selling prices.
- `groceryStoreService.js` – device location, Nominatim search, manual coordinates, Overpass nearby discovery, SQLite caching/rate limiting, OSRM route estimate with straight-line fallback, selected-branch persistence.
- `groceryPriceService.js` – aggregation orchestration, immutable observation storage, comparison rows, provider status reporting, manual price entry, community submission/moderation, price history, branch-specific offers for optimizer.
- `shoppingPlanService.js` – session lifecycle, natural-language planning, deterministic optimization, persisted plans and strategy selection.
- `shoppingAiService.js` – AI request interpretation, meal plan generation and optimization explanation with strict schema validation + local fallback; AI never supplies authoritative prices/totals.
- `shoppingListService.js` – list CRUD, authoritative list recalculation, cart, plan→cart, history, reuse, and explicit confirmed purchases that write one Finance transaction.
- `trackingService.js` – tracked products, target alerts, verified-only alert evaluation, local notifications, alert log.
- `shoppingDashboardService.js` – dashboard aggregation.

## UI

- `src/pages/ShoppingIntelligencePage.vue` – Finance → AI Shopping Intelligence workspace with modules: Dashboard, AI Budget Planner, Food & Groceries, Product Discovery, Nearby Stores & Selection, Price Comparison, Shopping Lists, Cart, History, Price Tracker, Price Alerts, Recommendations.
- `src/components/shopping/GroceryStoreMap.vue` – Leaflet map with OSM tiles, user/search center, radius circle, category-colored store pins, light grid clustering (selected stores always individually visible), popups with `Select This Store`, recenter/fit controls, cleanup on unmount.
- `src/components/shopping/GroceryStoreSelector.vue` – four category sections, search/filter/sort, select one/multiple/all-visible, selected counter, map/list synchronization, list pagination (30 cards initially) while map shows all clusters.
- `src/components/shopping/NearbyStoresPanel.vue` – location permission-based device positioning, Nominatim place search, manual coordinates, map-tap center, radius presets/custom, cached/offline fallback, refresh.
- `src/components/shopping/GroceryPriceComparison.vue` – product × selected-branch comparison, unit prices, source/date/freshness/availability, cheapest valid highlight, missing `Price unavailable`, filters/sorts, history/list/track/manual-price actions, separate display of unbranched crowdsourced observations.
- `src/components/shopping/StorePriceStatus.vue`, `PriceHistoryChart.vue`
- `src/components/shopping/ShoppingList.vue`, `ShoppingListItem.vue`, `ShoppingCart.vue` – list/cart totals, store grouping, quantity edits, duplicate/reuse, explicit purchase confirmation with actual-price entry for unpriced items.
- Finance page tab and tool tile, More page tile, Command Center command; route `/finance/shopping`.

## Mapping, location, geocoding, routing

- **Leaflet** is the map library (already installed); no Google Maps.
- **Location** sources: Capacitor/Browser Geolocation (permission requested only on action), Nominatim place search/reverse geocode, manual coordinates, map-tap center. Location denied/offline still allows manual selection.
- **Branch discovery**: Overpass API query around chosen center/radius for eligible grocery `shop` tags plus branded Puregold/Robinsons Supermarket/SM Supermarket. Discovery caches branches in SQLite and survives offline with timestamps. Branch open hours are shown only when present in OSM with source `OpenStreetMap opening_hours tag`.
- **Routing**: OSRM public driving route estimate with fallback straight-line Haversine; route cost is not auto-converted to money. Transport estimate per store trip is user-entered (default 0) and included in optimizer totals.
- **Production note**: public OSM tile/Nominatim/Overpass/OSRM services have usage policies; production scale should use self-hosted/commercial endpoints and a server-side proxy.

## AI responsibilities and guardrails

- **Budget planning**: interprets request, extracts requirements, meal planning and explanation; authoritative prices/totals always from deterministic optimizer.
- **Strict budget**: over-budget complete basket gets `budgetStatus: over_budget`, `confirmable: false`; UI blocks adding to cart.
- **Flexible budget**: over-budget complete basket gets `over_budget_requires_approval`; UI requires explicit approval checkbox before adding to cart.
- **Missing prices**: reported as missing, never estimated with invented numbers; partial baskets are non-confirmable.
- **Basket status**: distinguishes fully priced/verified vs partially estimated/unverified; reference-only, expired and out-of-stock offers are excluded from optimizer selection; unverified/historical are included only as clearly labeled estimated prices.
- **Meal plans**: AI/template meal plans are planning estimates; nutrition only from reliable matched product data (Open Food Facts specs stored; not invented).
- **Shopping expenses**: planned carts/lists remain separate from Finance; confirming records one actual `Shopping` expense via `FinanceService.saveTransaction` with idempotency key and preserves a history snapshot.

## Integration status (honest)

| Integration | Status | Pricing type |
|---|---|---|
| **Puregold** | Branch discovery via OSM/Overpass works; **no authorized live price feed configured** | Adapter ready; no live/chain/branch pricing source configured. Community/manual observations only if observed at branch. |
| **Robinsons Supermarket** | Branch discovery via OSM/Overpass works; **no authorized live price feed configured** | Same as above. Different Robinsons formats (e.g. Easymart) remain Other Grocery. |
| **SM Supermarket** | Branch discovery via OSM/Overpass works (only verified SM Supermarket names; Savemore/Hypermarket stay Other Grocery); **no authorized live price feed configured** | Same as above. |
| **Other grocery stores** | Dynamic OSM/Overpass discovery of supermarkets/groceries/convenience/eligible food shops; extensible | Community/manual/partner observations; no fixed business list. |
| **Open Prices (Open Food Facts)** | Adapter implemented using existing connectors; **live refresh timed out from this test environment**, handled gracefully with per-provider failure message and cached results | Crowdsourced PHP observations; unverified; never branch-specific. |
| **Open Food Facts product lookup** | Existing connector reused for barcode lookup; local catalog first | Product metadata/catalog source, not store price. |
| **Community / manual observations** | Implemented: unverified branch manual entry; community submission pending moderation; verify creates community-verified observation and can trigger alerts | Branch-specific when branch chosen; never auto-verified. |
| **PSA OpenSTAT / DA Price Monitoring / DTI e-Presyo** | Not connected as shopping price feeds; adapter reports reference-only unavailable. Existing Budget benchmark integration remains separate | Reference only; never branch selling prices. |

## Testing and verification performed

- Unit tests (`npm test`): **403 passing** including migration 23 schema/seeds/constraints and `tests/unit/shopping-utils.test.mjs` (units, matching, classification, Overpass/OSRM normalization, freshness, intent parsing, meal planner, AI validators, optimizer strategies/budgets/missing/optional/preferred/estimated behavior).
- `npm run build`: succeeded.
- Browser smoke tests (isolated profile):
  - Migration 23 booted cleanly; dashboard/categories/load.
  - AI Budget Planner parsed `"I have ₱1,500. Help me buy groceries for three days."` into budget + 11 staple requirements locally.
  - Live Overpass discovery around Manila returned 885 real eligible stores (Puregold 35, Robinsons Supermarket 3, SM Supermarket 3, Other 843), rendered clustered Leaflet map, branch cards with verified source data, and branch selection persisted.
  - Catalog product creation, branch manual price entry, comparison matrix with unit prices (`₱250 / 5kg = ₱50/kg`), cheapest highlight, and price history chart worked.
  - Meal plan generation produced local template meals and grocery requirements.
  - Budget optimization with a priced requirement produced `within_budget` plan, correct total/remaining, estimated/unverified warning, and persisted plan.
  - “Use plan in cart” → “Confirm purchase & record expense” created a Finance transaction (#1) and a history snapshot; Finance showed `Shopping ₱250.00`.
  - Community submission at a branch → moderation Verify created a `Community verified` observation and triggered a tracked-product target alert (`Target reached (verified)`); Price Alerts showed the triggered rule.
  - History → Reuse as list created a recalculated shopping list with store grouping and budget status.
- Known limitations/pending live checks:
  - Open Prices live network request timed out in this environment; partial-failure handling works, but live response normalization requires retesting with network access.
  - Live OSRM/OSRM route estimate and device geolocation permission flow were not fully exercised end-to-end in the smoke run (existing shared location helpers reused; Overpass + manual coordinates tested).
  - Barcode lookup against Open Food Facts depends on external network and existing connector; local catalog path tested/unit-tested; live remote lookup pending network verification.
  - No real authorized retailer pricing feeds exist for Puregold/Robinsons/SM; partner/catalog API credentials and commercial authorization are required.
  - No background price synchronization job; refreshes are user-triggered and cached in SQLite.
  - No REST backend endpoints were added because Dawn Planner is local-first; equivalent service APIs are implemented. External partner feeds with secrets should be proxied through a server-side gateway before integration.

## Final status

- **Fully implemented:** shopping database/migration 23; categories; product catalog/variants/identifiers; manual observations; community submissions + moderation; price freshness/source tracking; price comparison + history; deterministic budget optimizer (strict/flexible, single-store, cheapest individual, multi-store trip evaluation, preferred store, budget-first); AI requirement/meal/explanation orchestration with local fallbacks; store discovery via OSM/Overpass; Leaflet map + selector; shopping lists/cart/history; confirmed purchase → Finance expense; price tracking/alerts; dashboard/UI integration; tests/build.
- **Partially implemented:** Open Prices live refresh (implemented; network timed out here, failure handling verified); OSRM route estimate/UI; Open Food Facts barcode network path; government reference provider adapter (interface only).
- **Waiting for third-party authorization/credentials:** live pricing feeds for Puregold, Robinsons Supermarket, SM Supermarket and independent partner feeds; any commercial/self-hosted OSM tiles/Nominatim/Overpass/OSRM endpoints.
- **Not yet implemented:** background scheduled price sync, receipt OCR for community prices, storing photos for product user uploads beyond receipt ref, multi-currency shopping (PHP primary), automatic transport cost conversion from distance.
