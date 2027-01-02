# Dawn AI (Batch 9)

Dawn AI adds six integrated AI-powered features to Dawn Planner without replacing or duplicating existing module logic:

| Feature | Route | Main code |
| --- | --- | --- |
| Daily Planning Assistant | `/ai/daily` | `src/services/ai/dailyPlanService.js`, `src/utils/ai/dailyPlanner.js` |
| Budget Intelligence | `/ai/budget` | `src/services/ai/budgetService.js`, `src/utils/ai/budgetAnalytics.js` |
| Habit Intelligence | `/ai/habits` | `src/services/ai/habitService.js`, `src/utils/ai/habitAnalyzer.js` |
| Journal Intelligence | `/ai/journal` | `src/services/ai/journalService.js`, `src/utils/ai/journalIntelligence.js` |
| Weekly Life Review | `/ai/weekly` | `src/services/ai/weeklyService.js`, `src/utils/ai/weeklyReview.js` |
| Natural Language Control + Hub | `/ai` | `src/services/ai/assistantService.js`, `src/services/ai/actionService.js`, `src/utils/ai/naturalLanguage.js` |
| Settings / consent / providers | `/ai/settings` | `src/pages/ai/AiSettingsPage.vue`, `src/services/ai/gatewayService.js` |

## Design principles

- **Deterministic modules stay authoritative.** Financial balances, dates, conflicts, habit rates/streaks, XP, gamification and every database write remain inside existing services (`TaskService`, `EventService`, `FinanceService`, `HabitService`, `JournalService`, `TimeBlockService`, `BudgetIntelligenceService`, etc.). The AI never recalculates or edits those values.
- **Local first / offline-first.** Every feature works with deterministic local analyzers and local fallbacks when AI is off, no gateway is configured, the provider errors, times out, or returns invalid JSON. Stored insights/plans/reviews are preserved; the UI labels local analysis, cached results, actual records, forecasts and AI suggestions separately.
- **Grounded data only.** Context builders send compact, filtered app data, never the full database. Prompt rules forbid inventing numbers, IDs, dates, streaks or quotes.
- **Validated structured output.** Provider responses are parsed as JSON and validated (`src/utils/ai/structured.js`, `journalIntelligence.js`, `weeklyReview.js`, `naturalLanguage.js`). Invalid output is rejected and the local fallback is used instead. Real IDs, day bounds (05:00–23:59), max 6-hour blocks and overlap checks are enforced for daily plans.
- **No consequential action without confirmation.** Natural Language Control only creates a pending preview in `ai_actions` with a unique idempotency key. A write happens only after an explicit `Confirm & save` in the UI, and then through the owning module service. Deletions, bulk changes, transfers, payments and credential changes are rejected.
- **Provider secrets stay server-side.** The app only talks to a server-side gateway over HTTPS. Provider API keys live only in gateway environment variables. The optional gateway access token is stored encrypted in device Preferences via `tokenVault`, or kept in memory for the session when encryption is unavailable; it is never written to SQLite or displayed again.

## Database (migration 22)

Migrations 1–21 are untouched. Migration 22 (`dawn_ai_batch9`, schema version 22) adds:

- `ai_preferences` — single row (`id = 1`) of opt-in, sharing, planning and reminder preferences. Journal analysis is **off by default**.
- `ai_providers` — non-secret gateway metadata only (URL, model label, enabled/default, timeout/retry, test status). One disabled default row is seeded.
- `ai_conversations`, `ai_messages` — optional local conversation history.
- `ai_actions` — pending/confirmed/executed/failed/cancelled action previews with unique `idempotency_key`, payload, preview text, result and error.
- `ai_insights`, `ai_insight_sources` — stored local/AI insights and record references (journal sources contain entry IDs and dates only).
- `ai_recommendations` — deduped suggestions with status (`active`, `accepted`, `dismissed`, `completed`). Accepting a suggestion never executes a change.
- `ai_daily_plans`, `ai_daily_plan_items` — latest plan per date (drafts are replaced on regenerate).
- `ai_weekly_reviews` — weekly snapshot (numbers only, no raw journal text), report and user reflection.
- `ai_journal_exclusions` — per-entry exclusions (privacy setting; preserved by "Delete all AI-generated data").
- `ai_usage` — metadata only (feature, provider/model label, tokens, latency, status); never prompt/response text.
- `ai_jobs` — small job bookkeeping table.
- `habits.goal_id` — optional link from a habit to `personal_goals(id)` (editable in `HabitEditorSheet`). Habit↔goal links appear in Habit Intelligence.

No provider secrets are stored in any table. Backup/restore/export table lists include the AI tables via `TABLE_NAMES`.

## Server-side gateway

Reference implementation: `server/ai-gateway/server.mjs` (Node 18+, no dependencies).

```powershell
cd server/ai-gateway
$env:DAWN_AI_PROVIDER = 'mock'      # development only
node server.mjs                     # http://localhost:8787
```

Live provider example (keys exist only in the server environment):

```powershell
$env:DAWN_AI_PROVIDER = 'openai'    # or 'anthropic' / 'gemini'
$env:OPENAI_API_KEY = '...'
$env:OPENAI_MODEL = 'gpt-4o-mini'
$env:DAWN_AI_GATEWAY_TOKEN = 'choose-a-long-random-token'
$env:DAWN_AI_ALLOWED_ORIGIN = 'https://your-dawn-planner-origin'
node server.mjs
```

Endpoints:

- `GET /v1/ai/health` → `{ ok, gateway, version, provider_configured, provider, model, features }`
- `POST /v1/ai/complete` with `{ model?, feature, messages, response_format, max_tokens, temperature }` → `{ ok, text, provider, model, usage }`

Environment variables are documented in `server/ai-gateway/.env.example`. The gateway:

- supports `mock`, `openai` (and OpenAI-compatible base URL), `anthropic`, `gemini`;
- optionally requires `Authorization: Bearer <DAWN_AI_GATEWAY_TOKEN>` (timing-safe comparison);
- logs metadata only (method, path, status, latency, feature) — never prompts, responses, tokens or keys;
- caps body size and message sizes, uses upstream timeouts and returns generic upstream errors;
- sends CORS headers for browser clients.

In Dawn AI Settings (`/ai/settings`), add the gateway HTTPS URL (HTTP is accepted only for localhost development), optionally save the gateway token, enable the gateway and run **Test connection** (`/v1/ai/health`).

### Live provider validation status

Automated tests use mocked transports and the reference gateway's mock mode. **Live provider integration testing requires your own provider credentials and a reachable gateway and is still pending.** Mock responses exist only for development/transport testing and are clearly labeled as mock.

## Natural Language Control

Read-only questions (`answerQuestion`) run immediately using local deterministic Q&A, optionally enhanced by a validated AI answer when AI is enabled and the relevant sharing toggle is on. Local fallback answers always remain available.

Supported mutating action types (all require a preview + explicit confirm):

1. `create_task` — via `TaskService.saveTask` (with idempotency key)
2. `create_event` — via `EventService.saveEvent`
3. `create_habit` — via `HabitService.saveHabit`
4. `update_habit_plan` — via `HabitService.saveHabit` on the existing habit
5. `log_habit` — via `HabitService.toggleHabitLog` (rejects archived/paused/future dates)
6. `create_journal_entry` — via `JournalService.saveJournalEntry`
7. `add_transaction` — via `FinanceService.saveTransaction` (with idempotency key)

Explicitly unsupported (rejected by policy and prompt): delete/remove/clear/purge, bulk changes, money transfers/payments/withdrawals, account credential changes, and any unknown action type. Confirmation is idempotent: confirming an already executed action returns the stored result and does not write again. Cancelled/failed/interrupted actions cannot be silently re-run.

Example commands: “remind me to call the dentist tomorrow at 10am”, “schedule team sync next Monday at 2pm for 45 minutes”, “add habit stretch every day at 7am”, “log habit meditate today”, “journal: grateful for a calm evening walk”, “spent 250 on groceries today”, “open budget page”, “how much did I spend on groceries this month?”.

## Feature notes

### Daily Planning Assistant
- Context merges today's tasks, overdue tasks, calendar events, planned time blocks, active habits and goals. Timed tasks and events are fixed commitments.
- AI plan requires `share_tasks` and `share_calendar`; otherwise the deterministic local plan is generated. AI output is validated against real IDs, selected day, 05:00–23:59, ≤ 6h blocks, and no overlap with fixed commitments or other proposals.
- Accepting a task item re-checks live commitments, task conflicts and writes via `TaskService.saveTask`; accepting any other item creates a Time Block via `TimeBlockService.createBlock`. Fixed items cannot be edited or accepted.
- Plan items can be edited (time/title/bucket), dismissed, or accepted. Nothing is scheduled until accepted.
- Preferences: focus window, break minutes, start/end routines.

### Budget Intelligence
- Uses `BudgetIntelligenceService` (`getOverview`, `getAnalysis`, `getForecast`, `getCategories`), recorded transactions/budgets, and `RecurringBillService` bills.
- Deterministic local anomaly detection: category spikes, unusually large expenses, possible duplicates, upcoming bills/budget pace. Findings are review prompts, not accusations.
- Forecasts are explicitly labeled as estimates in UI, prompts, and evidence.
- AI insights use only `share_finance` facts. No money movement, bill payments, or budget edits are possible.

### Habit Intelligence
- Deterministic analysis of real logs (last 28 days vs previous 28 days, weekday strengths, streak risks, goal links). Recommendations require minimum scheduled history (7 scheduled days in the last 28 days).
- AI only rephrases validated facts when `share_habits` is on (and strips goal fields if `share_goals` is off). Habit rates, streaks and XP stay authoritative in `HabitService`.

### Journal Intelligence
- Consent model:
  - `journal_analysis_enabled` — explicit main opt-in (off by default). Enabling it also sets `share_journal = true`.
  - `journal_emotion_analysis_enabled` — separate consent for keyword themes and mood summaries; requires journal analysis.
  - `share_journal = false` forces both off. Disabling analysis clears emotion consent. Turning journal analysis or emotion/theme consent off deletes generated journal insights (and journal recommendations).
- Per-entry exclusions (`ai_journal_exclusions`) are applied **before** any counting, local analysis, mood aggregation, or AI context build. Changing exclusions deletes previously generated journal insights so stale content cannot linger. Exclusions are preserved when deleting all AI-generated data.
- Local analysis counts real included entries only. Emotion/theme analysis (keyword lexicon matches, mood check-ins with ≥5 scored days for an average) appears only with separate consent and is labeled non-clinical.
- AI context limits: max 14 entries, 700 chars/entry, 7,000 total chars; compact facts only. Excluded entries are never included or referenced; prompts instruct the model never to guess about missing entries.
- Output validator rejects diagnostic claims and strips themes when emotion consent is off. No diagnosis/clinical language is allowed.
- Journal text is never logged, sent to analytics, or stored in weekly snapshots. Generated journal insights can be deleted individually or all at once from `/ai/journal`.

### Weekly Life Review
- Deterministic snapshot built from real tasks, events, habits, goals, recorded transactions, focus sessions and (only with consent) journal counts/themes/mood summary for the selected week and previous week. Stored snapshots contain no raw journal text.
- Local deterministic report is always available. AI review is used only when AI is enabled, at least one major module is shared, and output passes validation. Unshared modules are explicitly marked `{ omitted: true }` before sending so the model cannot mistake absence for zero.
- Suggestions create `ai_recommendations` rows (acknowledge/dismiss only). User reflection text is saved locally.

## Settings, consent and data controls

`/ai/settings` provides:

- master AI switch and optional local conversation storage;
- module sharing switches (`share_tasks`, `share_calendar`, `share_finance`, `share_habits`, `share_goals`, `share_wellness`, `share_journal`);
- journal opt-in and separate emotion/theme consent with clear consequences;
- daily plan preferences and local reminder times (`notify_morning_plan`, `notify_evening_review`, synced through `NotificationService` under module `ai`; `settings.notifications.ai` defaults to `true`);
- gateway provider CRUD, enable/disable, default selection, test connection (`/v1/ai/health`);
- encrypted gateway token management (or memory-only session fallback);
- usage summary (metadata only), clear usage, and **Delete all AI-generated data** (two-step confirmation). This deletes AI conversations/messages, actions, insights, recommendations, daily plans, weekly reviews, usage and jobs — but **not** normal app records, AI preferences, providers, or journal exclusions.

## Offline and failure behavior

- Provider failures/timeouts/rate limits are retried with bounded retries; transient failures fall back to the next enabled gateway, then to deterministic local output.
- Fallback results are stored with `evidence.source = 'local'` (or `report.source = 'local'`) and a fallback reason; previous insights/reviews remain available.
- All normal Dawn Planner modules continue to work independently of Dawn AI.
- Usage records mark `success`, `error`, `blocked` or `fallback`; usage never includes prompt content.

## Tests

- `npm test` runs unit tests under `tests/unit/*.test.mjs`, including new pure-engine tests for structure validation, daily planning, budget analytics, habit analysis, journal consent/exclusions/privacy limits, weekly snapshot/report validation, NL parsing/policy/preview/idempotency, provider fallback and gateway transport/retry, plus migration 22 schema checks.
- `npm run build` verifies the production bundle.

## Known limitations / pending items

- Live provider calls are not validated in this environment (no credentials/gateway endpoint available). Use the gateway `Test connection` button and a real provider with your own keys to validate live behavior.
- Weekly reviews are generated on demand; reminder notifications only nudge the user to open Dawn AI and never generate content in the background.
- The reference gateway is a single-process Node server intended as a secure deployment reference behind HTTPS, not a multi-tenant hosting solution.
