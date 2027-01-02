# Dawn Planner – Philippine Grocery Price Intelligence (Batch 11)

Extends the existing Finance → AI Shopping Intelligence workspace (`/finance/shopping`) and the existing server gateway (`server/ai-gateway`). No second app, database, or backend was introduced.

## Architecture

- **Local SQLite remains authoritative** for catalog products, permitted durable observations, user price reports, lists, cart, budget, optimizer results, provider status metadata, and sync logs.
- **Existing Node gateway extended** with `/v1/grocery/*` routes. Provider API keys stay in the gateway environment (`AZLABS_API_KEY`, `APIHUBPH_API_KEY`); they are never sent to or stored in the app.
- **Migration 24** (`dawn_grocery_retailers_batch11`, schema version 24) is additive and preserves migration 23 data.
- **Dawn AI** continues to use the existing deterministic optimizer and structured AI orchestration; AI never supplies prices or totals.

## Migration 24 summary

New tables:
- `grocery_retailers` — 12 canonical Philippine retailers seeded with honest integration status.
- `retailer_product_mappings` — external retailer product ID to canonical variant mappings, unique per retailer + external ID.
- `provider_integrations` — non-secret provider metadata, quota counters, status, and server credential location.
- `provider_sync_logs` — metadata-only request logs.

Extended existing tables:
- `grocery_stores`, `grocery_store_branches` — canonical `retailer_id`; existing stores/branches are backfilled from legacy brand/category keys without inventing branches.
- `price_observations` — `retailer_id`, separate `regular_price_minor`, `promotional_price_minor`, `member_price_minor`, `pricing_scope`, `price_location`, `price_channel`, `valid_until`, `cache_expires_at`, `source_attribution`, `retailer_url`, `verification_state`, `retention_policy`.
- `community_price_submissions` — promotional price, shelf-label photo reference, reviewer metadata, evidence-request note.

Timestamps added by new code use UTC ISO strings. Monetary values use integer minor units (centavos).

## Seed retailers and honest integration status

| Retailer | Status | Live source |
|---|---|---|
| SM Supermarket | Provider ready — key required | AZ Labs free-tier SM Markets pending key; API Hub PH documented but disabled |
| Puregold | Community / manual only | None verified |
| Robinsons Supermarket | Community / manual only | None verified |
| S&R | Community / manual only | None verified |
| Landers | Provider ready — key required | AZ Labs free tier, pending key |
| WalterMart | Provider ready — key required | AZ Labs free tier, pending key |
| SM Hypermarket | Community / manual only | Format-specific coverage unverified |
| Savemore | Community / manual only | Format-specific coverage unverified |
| Other Grocery Stores | Community / manual only | None |
| Metro Supermarket | Community / manual only | None verified |
| Marketplace by Rustan's | Community / manual only | None verified |
| Shopwise | Community / manual only | None verified |

All 12 are selectable in the UI. No retailer is marked live until a real provider request succeeds with a configured key.

## Verified provider findings

### AZ Labs Grocery API
- Official endpoints used: `GET /stores?country=PH` (0 credits), `GET /compare`, `GET /search`, `GET /price-history`, `GET /usage`, `POST /optimize-basket`.
- Auth: `Authorization: Bearer <key>`.
- Free tier: **250 requests/month, 50/day, 3 flagship PH stores (SM Markets, WalterMart, Landers)**. Paid coverage is never assumed.
- Barcodes are not part of the free tier.
- **Anti-archiving requirement:** AZ Labs results are short-lived shopper-session data. They are displayed live and never written into durable local price history. `/price-history` is read live from AZ Labs. Community/manual/admin-verified prices remain durable local history.

### API Hub PH
- Documented SM Markets routes: `/api/smmarkets/categories`, `/products`, `/barcode`.
- Advertised free plan: 5,000 requests/day.
- Adapter routes exist under `/v1/grocery/apihub/smmarkets/*` but are **disabled by default** until an API key, live verification, and commercial-use terms confirmation are complete.

### Government sources
- DTI e-Presyo, PSA OpenSTAT, and DA price monitoring are reference-only. They are never shown as branch retail prices. No government feed is activated.

## Server gateway setup

Copy values into the server environment or secret manager (see `server/ai-gateway/.env.example`):

```powershell
cd server/ai-gateway
$env:DAWN_AI_PROVIDER = 'mock'          # or openai / anthropic / gemini for AI
$env:DAWN_AI_GATEWAY_TOKEN = 'long-random-token'
$env:AZLABS_API_KEY = 'your-az-labs-key' # server only
$env:DAWN_GROCERY_AZLABS_ENABLED = 'true'
node server.mjs
```

In Dawn Planner, configure the gateway URL and token in Dawn AI Settings. The same gateway now serves grocery routes.
API Hub PH remains off unless `DAWN_GROCERY_APIHUBPH_ENABLED=true` and `APIHUBPH_API_KEY` are set after verification.

### Grocery gateway routes
- `GET /v1/grocery/providers/status`
- `GET /v1/grocery/providers/logs`
- `GET /v1/grocery/azlabs/stores`
- `GET /v1/grocery/azlabs/compare?q=...`
- `GET /v1/grocery/azlabs/search?q=...`
- `GET /v1/grocery/azlabs/price-history?...`
- `GET /v1/grocery/azlabs/usage`
- `POST /v1/grocery/azlabs/basket`
- `GET /v1/grocery/apihub/smmarkets/categories|products|barcode` (disabled unless explicitly enabled)

Quota handling enforces the configured daily/monthly limits before upstream calls, caches short-lived results, deduplicates in-flight identical requests, handles HTTP 429/401/403/5xx/timeouts, retries transient failures with backoff, and logs metadata only. Keys are never returned in responses or logs.

## Frontend additions

Inside the existing shopping page:
- **Food & Groceries**: 12-retailer selector, branch filtering by selected retailers, “Check live prices” with short-lived live provider results, promotional/member/regular price display, source/verification badges, stock/scope/channel labels, provenance and retailer links, and “Report a price” from a live match.
- **Report a Grocery Price**: regular price, optional promotional price, receipt and shelf-label photos stored locally only, pending moderation workflow; reviewers can verify, request evidence, or reject.
- **Provider Admin**: provider status, configured/enabled state, quota counters, supports AZ Labs store-directory coverage sync, 12-retailer management, pending reports moderation, product mappings view, and recent sync logs.
- Existing price comparison, history chart, shopping lists, cart, optimizer, alerts, and Dawn AI shopping planner are preserved.

## Security and limitations

- Provider credentials live only in server environment variables/secret manager; SQLite stores only `credential_location = 'server_env'`.
- Receipt/shelf photos stay on-device and are not uploaded or publicly exposed.
- Local moderation is device-administrator only (protected by the app's existing device lock/settings). True role-based multi-user administration, shared community uploads, and encrypted multi-user credential storage require a central backend with real accounts, which the current Dawn Planner architecture does not have.
- Live AZ Labs verification is **pending a user-provided API key**. Without a key the UI truthfully reports provider not configured and keeps live prices unavailable. All gateway behavior is covered by mocked-transport tests.
- No automated background price sync is enabled for AZ Labs; their terms prohibit running your own cron-style refreshes.
- No retailer pages are scraped and no CAPTCHA/anti-bot protection is bypassed.

## Tests

- `tests/unit/grocery-gateway.test.mjs` — status honesty, no-key behavior, key redaction, caching/dedupe, quota guard, auth/429/timeout/invalid response handling, retries, validation, API Hub disabled gating, normalization.
- `tests/unit/grocery-intelligence.test.mjs` — 12-retailer registry, classification, pack sizes/unit prices, 24-hour freshness/canonical statuses, AZ Labs normalization and anti-archiving metadata.
- `tests/unit/finance-migrations.test.mjs` — migration 24 tables/seeds/constraints and schema version.
- Existing shopping optimizer/matching/freshness/AI tests remain passing.
