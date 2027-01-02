import { insert, query, run } from 'src/database/connection'
import { nowISO, placeholders, updateById } from './helpers'

function parseJson(value, fallback = {}) {
  if (value && typeof value === 'object') return value
  try {
    const parsed = JSON.parse(value || '')
    return parsed && typeof parsed === 'object' ? parsed : fallback
  } catch {
    return fallback
  }
}

function bool(value) {
  return Boolean(Number(value))
}

const PREFERENCE_BOOL_KEYS = [
  'ai_enabled', 'journal_analysis_enabled', 'journal_emotion_analysis_enabled',
  'share_tasks', 'share_calendar', 'share_finance', 'share_habits', 'share_journal',
  'share_wellness', 'share_goals', 'share_gamification', 'save_conversations',
  'notify_morning_plan', 'notify_priority_tasks', 'notify_schedule_adjustments', 'notify_evening_review'
]
const PREFERENCE_COLUMNS = [
  ...PREFERENCE_BOOL_KEYS,
  'morning_plan_time', 'evening_review_time', 'focus_window', 'start_routine', 'end_routine', 'break_minutes'
]

function hydratePreferences(row) {
  if (!row) return null
  const result = { ...row }
  for (const key of PREFERENCE_BOOL_KEYS) result[key] = bool(row[key])
  result.break_minutes = Number(row.break_minutes) || 10
  return result
}

export async function getPreferences() {
  const rows = await query('SELECT * FROM ai_preferences WHERE id = 1')
  return hydratePreferences(rows[0] || null)
}

export async function ensurePreferences() {
  const existing = await getPreferences()
  if (existing) return existing
  await run('INSERT OR IGNORE INTO ai_preferences (id, updated_at) VALUES (1, ?)', [nowISO()])
  return getPreferences()
}

export async function updatePreferences(patch = {}) {
  const clean = {}
  for (const key of PREFERENCE_COLUMNS) {
    if (patch[key] === undefined) continue
    if (PREFERENCE_BOOL_KEYS.includes(key)) clean[key] = patch[key] ? 1 : 0
    else if (key === 'break_minutes') clean[key] = Math.min(60, Math.max(0, Math.round(Number(patch[key]) || 0)))
    else clean[key] = String(patch[key] ?? '')
  }
  if (Object.keys(clean).length) {
    const sets = Object.keys(clean).map(key => `${key} = ?`)
    sets.push('updated_at = ?')
    await run(
      `UPDATE ai_preferences SET ${sets.join(', ')} WHERE id = 1`,
      [...Object.values(clean), nowISO()]
    )
  }
  return getPreferences()
}

// ---------- Providers (non-secret metadata only) ----------

function hydrateProvider(row) {
  if (!row) return null
  return {
    ...row,
    capabilities: parseJson(row.capabilities, {}),
    enabled: bool(row.enabled),
    is_default: bool(row.is_default),
    priority: Number(row.priority) || 0,
    timeout_ms: Number(row.timeout_ms) || 20000,
    max_retries: Number(row.max_retries) || 0
  }
}

const PROVIDER_COLUMNS = [
  'name', 'provider_type', 'endpoint', 'model', 'capabilities', 'enabled', 'is_default',
  'priority', 'timeout_ms', 'max_retries', 'test_status', 'test_error', 'last_tested_at'
]

function serializeProvider(data) {
  const copy = { ...data }
  if (copy.capabilities !== undefined && typeof copy.capabilities !== 'string') {
    copy.capabilities = JSON.stringify(copy.capabilities || {})
  }
  if (copy.enabled !== undefined) copy.enabled = copy.enabled ? 1 : 0
  if (copy.is_default !== undefined) copy.is_default = copy.is_default ? 1 : 0
  return copy
}

export async function listProviders() {
  const rows = await query('SELECT * FROM ai_providers ORDER BY is_default DESC, priority ASC, id ASC')
  return rows.map(hydrateProvider)
}

export async function getProvider(id) {
  const rows = await query('SELECT * FROM ai_providers WHERE id = ?', [id])
  return hydrateProvider(rows[0] || null)
}

export async function getActiveProviders() {
  const rows = await query(
    'SELECT * FROM ai_providers WHERE enabled = 1 ORDER BY is_default DESC, priority ASC, id ASC'
  )
  return rows.map(hydrateProvider)
}

export async function createProvider(data = {}) {
  const now = nowISO()
  const payload = serializeProvider({
    name: String(data.name || '').trim() || 'AI Gateway',
    provider_type: 'gateway',
    endpoint: String(data.endpoint || '').trim(),
    model: String(data.model || 'default').trim() || 'default',
    capabilities: data.capabilities || { structured: true },
    enabled: data.enabled !== false,
    is_default: Boolean(data.is_default),
    priority: Number(data.priority) || 0,
    timeout_ms: Number(data.timeout_ms) || 20000,
    max_retries: Number(data.max_retries) || 1,
    test_status: 'untested',
    test_error: '',
    last_tested_at: null
  })
  const id = await insert(
    `INSERT INTO ai_providers
      (name, provider_type, endpoint, model, capabilities, enabled, is_default, priority, timeout_ms, max_retries, test_status, test_error, last_tested_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [...PROVIDER_COLUMNS.map(key => payload[key]), now, now]
  )
  if (payload.is_default) await setDefaultProvider(id)
  return getProvider(id)
}

export async function updateProvider(id, data = {}) {
  const payload = serializeProvider(data)
  await updateById('ai_providers', PROVIDER_COLUMNS, id, payload)
  if (payload.is_default) await setDefaultProvider(id)
  return getProvider(id)
}

export async function setDefaultProvider(id) {
  await run('UPDATE ai_providers SET is_default = 0 WHERE id <> ?', [id])
  await run('UPDATE ai_providers SET is_default = 1, updated_at = ? WHERE id = ?', [nowISO(), id])
}

export async function markProviderTested(id, { status, error = '' }) {
  await run(
    `UPDATE ai_providers SET test_status = ?, test_error = ?, last_tested_at = ?, updated_at = ? WHERE id = ?`,
    [status, String(error || '').slice(0, 500), nowISO(), nowISO(), id]
  )
  return getProvider(id)
}

export async function deleteProvider(id) {
  await run('DELETE FROM ai_providers WHERE id = ?', [id])
}

// ---------- Conversations & messages ----------

function hydrateConversation(row) {
  if (!row) return null
  return { ...row, context: parseJson(row.context, {}) }
}

export async function listConversations({ feature = null, limit = 30 } = {}) {
  const clauses = []
  const values = []
  if (feature) {
    clauses.push('feature = ?')
    values.push(feature)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = await query(
    `SELECT * FROM ai_conversations ${where} ORDER BY updated_at DESC, id DESC LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 30)]
  )
  return rows.map(hydrateConversation)
}

export async function getConversation(id) {
  const rows = await query('SELECT * FROM ai_conversations WHERE id = ?', [id])
  return hydrateConversation(rows[0] || null)
}

export async function createConversation({ feature = 'assistant', title = 'New conversation', context = {} } = {}) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO ai_conversations (feature, title, context, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
    [feature, String(title || 'New conversation').slice(0, 160), JSON.stringify(context || {}), now, now]
  )
  return getConversation(id)
}

export async function updateConversation(id, data = {}) {
  const clean = {}
  if (data.title !== undefined) clean.title = String(data.title).slice(0, 160)
  if (data.context !== undefined) clean.context = JSON.stringify(data.context || {})
  if (data.pending_action_id !== undefined) clean.pending_action_id = data.pending_action_id
  if (!Object.keys(clean).length) return getConversation(id)
  const keys = Object.keys(clean)
  await run(
    `UPDATE ai_conversations SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
    [...keys.map(key => clean[key]), nowISO(), id]
  )
  return getConversation(id)
}

export async function touchConversation(id) {
  await run('UPDATE ai_conversations SET updated_at = ? WHERE id = ?', [nowISO(), id])
}

export async function deleteConversation(id) {
  await run('DELETE FROM ai_conversations WHERE id = ?', [id])
}

export async function clearConversations(feature = null) {
  if (feature) await run('DELETE FROM ai_conversations WHERE feature = ?', [feature])
  else await run('DELETE FROM ai_conversations')
}

function hydrateMessage(row) {
  if (!row) return null
  return { ...row, structured: parseJson(row.structured, {}) }
}

export async function listMessages(conversationId, limit = 100) {
  const rows = await query(
    `SELECT * FROM (SELECT * FROM ai_messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id ASC`,
    [conversationId, Math.max(1, Number(limit) || 100)]
  )
  return rows.map(hydrateMessage)
}

export async function addMessage({ conversationId, role, content = '', structured = {}, providerName = '', model = '' }) {
  const id = await insert(
    `INSERT INTO ai_messages (conversation_id, role, content, structured, provider_name, model, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [conversationId, role, String(content || ''), JSON.stringify(structured || {}), providerName || '', model || '', nowISO()]
  )
  await touchConversation(conversationId)
  const rows = await query('SELECT * FROM ai_messages WHERE id = ?', [id])
  return hydrateMessage(rows[0])
}

export async function deleteMessages(conversationId) {
  await run('DELETE FROM ai_messages WHERE conversation_id = ?', [conversationId])
}

// ---------- Confirmed actions ----------

function hydrateAction(row) {
  if (!row) return null
  return { ...row, payload: parseJson(row.payload, {}), result: parseJson(row.result, {}) }
}

export async function createActionRecord(data = {}) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO ai_actions
      (conversation_id, feature, action_type, label, preview, payload, idempotency_key, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_confirmation', ?, ?)`,
    [
      data.conversation_id ?? null,
      data.feature || 'control',
      data.action_type,
      String(data.label || '').slice(0, 240),
      String(data.preview || '').slice(0, 2000),
      JSON.stringify(data.payload || {}),
      data.idempotency_key,
      now,
      now
    ]
  )
  return getActionRecord(id)
}

export async function getActionRecord(id) {
  const rows = await query('SELECT * FROM ai_actions WHERE id = ?', [id])
  return hydrateAction(rows[0] || null)
}

export async function getActionByIdempotencyKey(key) {
  const rows = await query('SELECT * FROM ai_actions WHERE idempotency_key = ?', [key])
  return hydrateAction(rows[0] || null)
}

export async function updateActionRecord(id, data = {}) {
  const clean = { ...data }
  if (clean.payload !== undefined) clean.payload = JSON.stringify(clean.payload || {})
  if (clean.result !== undefined) clean.result = JSON.stringify(clean.result || {})
  const keys = Object.keys(clean)
  if (!keys.length) return getActionRecord(id)
  await run(
    `UPDATE ai_actions SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
    [...keys.map(key => clean[key]), nowISO(), id]
  )
  return getActionRecord(id)
}

export async function listActions({ status = null, feature = null, limit = 50 } = {}) {
  const clauses = []
  const values = []
  if (status) {
    clauses.push('status = ?')
    values.push(status)
  }
  if (feature) {
    clauses.push('feature = ?')
    values.push(feature)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = await query(
    `SELECT * FROM ai_actions ${where} ORDER BY id DESC LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 50)]
  )
  return rows.map(hydrateAction)
}

// ---------- Insights & source links ----------

export async function createInsight(data = {}, sources = []) {
  const now = nowISO()
  const insightId = await insert(
    `INSERT INTO ai_insights
      (feature, insight_type, period_start, period_end, title, summary, evidence, confidence, provider_name, model, prompt_version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.feature, data.insight_type || 'summary', data.period_start || null, data.period_end || null,
      String(data.title || 'Insight').slice(0, 240), String(data.summary || ''),
      JSON.stringify(data.evidence || {}), Number(data.confidence) || 0,
      data.provider_name || '', data.model || '', data.prompt_version || '', now, now
    ]
  )
  for (const source of sources || []) {
    if (!source || !source.module || source.record_id === undefined || source.record_id === null) continue
    await run(
      `INSERT OR IGNORE INTO ai_insight_sources (insight_id, module, record_id, label, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [insightId, source.module, String(source.record_id), String(source.label || '').slice(0, 240), now]
    )
  }
  return getInsight(insightId)
}

function hydrateInsight(row) {
  if (!row) return null
  return {
    ...row,
    evidence: parseJson(row.evidence, {}),
    confidence: Number(row.confidence) || 0,
    sources: parseJson(row.sources, [])
  }
}

export async function getInsight(id) {
  const rows = await query(
    `SELECT i.*,
       (SELECT json_group_array(json_object('module', s.module, 'record_id', s.record_id, 'label', s.label))
        FROM ai_insight_sources s WHERE s.insight_id = i.id) AS sources
     FROM ai_insights i WHERE i.id = ?`,
    [id]
  )
  return hydrateInsight(rows[0] || null)
}

export async function listInsights({ feature = null, limit = 30 } = {}) {
  const clauses = []
  const values = []
  if (feature) {
    clauses.push('i.feature = ?')
    values.push(feature)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = await query(
    `SELECT i.*,
       (SELECT json_group_array(json_object('module', s.module, 'record_id', s.record_id, 'label', s.label))
        FROM ai_insight_sources s WHERE s.insight_id = i.id) AS sources
     FROM ai_insights i ${where} ORDER BY i.created_at DESC, i.id DESC LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 30)]
  )
  return rows.map(hydrateInsight)
}

export async function deleteInsight(id) {
  await run('DELETE FROM ai_insights WHERE id = ?', [id])
}

export async function deleteInsightsByFeature(feature) {
  if (feature) await run('DELETE FROM ai_insights WHERE feature = ?', [feature])
  else await run('DELETE FROM ai_insights')
}

// ---------- Recommendations ----------

function hydrateRecommendation(row) {
  if (!row) return null
  return {
    ...row,
    evidence: parseJson(row.evidence, {}),
    action_payload: parseJson(row.action_payload, {}),
    confidence: Number(row.confidence) || 0
  }
}

export async function listRecommendations({ feature = null, status = 'active', priority = null, limit = 100 } = {}) {
  const clauses = []
  const values = []
  if (feature) {
    clauses.push('feature = ?')
    values.push(feature)
  }
  if (status && status !== 'all') {
    clauses.push('status = ?')
    values.push(status)
  }
  if (priority) {
    clauses.push('priority = ?')
    values.push(priority)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = await query(
    `SELECT * FROM ai_recommendations ${where}
     ORDER BY CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
              updated_at DESC, id DESC LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 100)]
  )
  return rows.map(hydrateRecommendation)
}

export async function getRecommendation(id) {
  const rows = await query('SELECT * FROM ai_recommendations WHERE id = ?', [id])
  return hydrateRecommendation(rows[0] || null)
}

export async function getRecommendationByDedupe(dedupeKey) {
  const rows = await query('SELECT * FROM ai_recommendations WHERE dedupe_key = ?', [dedupeKey])
  return hydrateRecommendation(rows[0] || null)
}

export async function createRecommendation(data = {}) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO ai_recommendations
      (dedupe_key, feature, period_key, title, explanation, evidence, priority, confidence, action_type, action_payload, source_module, source_record_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.dedupe_key, data.feature, data.period_key || '', String(data.title || '').slice(0, 240),
      String(data.explanation || ''), JSON.stringify(data.evidence || {}),
      ['low', 'medium', 'high', 'critical'].includes(data.priority) ? data.priority : 'medium',
      Number(data.confidence) || 0, data.action_type || '', JSON.stringify(data.action_payload || {}),
      data.source_module || '', data.source_record_id ? String(data.source_record_id) : '', now, now
    ]
  )
  return getRecommendation(id)
}

export async function updateRecommendation(id, data = {}) {
  const clean = { ...data }
  if (clean.evidence !== undefined) clean.evidence = JSON.stringify(clean.evidence || {})
  if (clean.action_payload !== undefined) clean.action_payload = JSON.stringify(clean.action_payload || {})
  const allowed = [
    'period_key', 'title', 'explanation', 'evidence', 'priority', 'confidence',
    'action_type', 'action_payload', 'source_module', 'source_record_id', 'status', 'resolved_at'
  ]
  const keys = allowed.filter(key => clean[key] !== undefined)
  if (!keys.length) return getRecommendation(id)
  await run(
    `UPDATE ai_recommendations SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
    [...keys.map(key => clean[key]), nowISO(), id]
  )
  return getRecommendation(id)
}

export async function setRecommendationStatus(id, status, { resolvedAt = null } = {}) {
  return updateRecommendation(id, { status, resolved_at: resolvedAt })
}

export async function deleteRecommendation(id) {
  await run('DELETE FROM ai_recommendations WHERE id = ?', [id])
}

export async function deleteRecommendationsByFeature(feature) {
  await run('DELETE FROM ai_recommendations WHERE feature = ?', [feature])
}

// ---------- Daily plans ----------

function hydratePlan(row) {
  if (!row) return null
  return { ...row, context_summary: parseJson(row.context_summary, {}) }
}

export async function createDailyPlan(data = {}, items = []) {
  const now = nowISO()
  const planId = await insert(
    `INSERT INTO ai_daily_plans
      (plan_date, summary, provider_name, model, prompt_version, context_summary, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.plan_date, String(data.summary || ''), data.provider_name || '', data.model || '',
      data.prompt_version || '', JSON.stringify(data.context_summary || {}), now, now
    ]
  )
  for (let index = 0; index < (items || []).length; index += 1) {
    const item = items[index]
    await run(
      `INSERT INTO ai_daily_plan_items
        (plan_id, item_type, title, rationale, bucket, source_module, source_id, proposed_start, proposed_end, editable, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        planId, item.item_type || 'task', String(item.title || '').slice(0, 240), String(item.rationale || ''),
        ['must', 'should', 'could', 'optional'].includes(item.bucket) ? item.bucket : 'should',
        item.source_module || 'task', item.source_id != null ? String(item.source_id) : '',
        item.proposed_start || null, item.proposed_end || null, item.editable === false ? 0 : 1,
        Number.isFinite(Number(item.sort_order)) ? Number(item.sort_order) : index, now, now
      ]
    )
  }
  return getDailyPlan(planId)
}

export async function getDailyPlan(id) {
  const rows = await query('SELECT * FROM ai_daily_plans WHERE id = ?', [id])
  if (!rows[0]) return null
  const plan = hydratePlan(rows[0])
  plan.items = await listDailyPlanItems(id)
  return plan
}

export async function listDailyPlans({ date = null, limit = 14 } = {}) {
  const clauses = []
  const values = []
  if (date) {
    clauses.push('plan_date = ?')
    values.push(date)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = await query(
    `SELECT * FROM ai_daily_plans ${where} ORDER BY plan_date DESC, created_at DESC, id DESC LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 14)]
  )
  return rows.map(hydratePlan)
}

export async function getLatestDailyPlan(date) {
  const rows = await query(
    `SELECT id FROM ai_daily_plans WHERE plan_date = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    [date]
  )
  return rows[0] ? getDailyPlan(rows[0].id) : null
}

export async function listDailyPlanItems(planId) {
  const rows = await query(
    'SELECT * FROM ai_daily_plan_items WHERE plan_id = ? ORDER BY sort_order ASC, id ASC',
    [planId]
  )
  return rows.map(row => ({ ...row, editable: bool(row.editable) }))
}

export async function getDailyPlanItem(id) {
  const rows = await query('SELECT * FROM ai_daily_plan_items WHERE id = ?', [id])
  return rows[0] ? { ...rows[0], editable: bool(rows[0].editable) } : null
}

export async function updateDailyPlanItem(id, data = {}) {
  const allowed = ['title', 'rationale', 'bucket', 'proposed_start', 'proposed_end', 'status', 'sort_order']
  const clean = {}
  for (const key of allowed) if (data[key] !== undefined) clean[key] = data[key]
  if (data.editable !== undefined) clean.editable = data.editable ? 1 : 0
  const keys = Object.keys(clean)
  if (keys.length) {
    await run(
      `UPDATE ai_daily_plan_items SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      [...keys.map(key => clean[key]), nowISO(), id]
    )
  }
  const rows = await query('SELECT * FROM ai_daily_plan_items WHERE id = ?', [id])
  const item = rows[0] ? { ...rows[0], editable: bool(rows[0].editable) } : null
  if (item?.plan_id) await refreshPlanStatus(item.plan_id)
  return item
}

export async function refreshPlanStatus(planId) {
  const plan = await getDailyPlan(planId)
  if (!plan) return null
  const active = plan.items.filter(item => !['dismissed'].includes(item.status))
  const acted = active.filter(item => ['accepted', 'edited', 'completed'].includes(item.status))
  const status = active.length > 0 && acted.length === active.length
    ? 'accepted'
    : acted.length > 0 ? 'partially_accepted' : 'draft'
  await run('UPDATE ai_daily_plans SET status = ?, updated_at = ? WHERE id = ?', [status, nowISO(), planId])
  return status
}

export async function deleteDailyPlan(id) {
  await run('DELETE FROM ai_daily_plans WHERE id = ?', [id])
}

// ---------- Weekly reviews ----------

function hydrateWeeklyReview(row) {
  if (!row) return null
  const report = parseJson(row.report, {})
  return {
    ...row,
    snapshot: parseJson(row.snapshot, {}),
    report,
    report_json: report
  }
}

export async function createWeeklyReview(data = {}) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO ai_weekly_reviews
      (week_start, week_end, status, snapshot, report, reflection, provider_name, model, prompt_version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.week_start, data.week_end, data.status || 'generated',
      JSON.stringify(data.snapshot || {}), JSON.stringify(data.report || {}),
      data.reflection || '', data.provider_name || '', data.model || '', data.prompt_version || '', now, now
    ]
  )
  return getWeeklyReview(id)
}

export async function updateWeeklyReview(id, data = {}) {
  const clean = { ...data }
  if (clean.snapshot !== undefined) clean.snapshot = JSON.stringify(clean.snapshot || {})
  if (clean.report !== undefined) clean.report = JSON.stringify(clean.report || {})
  const allowed = ['status', 'snapshot', 'report', 'reflection', 'provider_name', 'model', 'prompt_version']
  const keys = allowed.filter(key => clean[key] !== undefined)
  if (keys.length) {
    await run(
      `UPDATE ai_weekly_reviews SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      [...keys.map(key => clean[key]), nowISO(), id]
    )
  }
  return getWeeklyReview(id)
}

export async function getWeeklyReview(id) {
  const rows = await query('SELECT * FROM ai_weekly_reviews WHERE id = ?', [id])
  return hydrateWeeklyReview(rows[0] || null)
}

export async function listWeeklyReviews(limit = 20) {
  const rows = await query('SELECT * FROM ai_weekly_reviews ORDER BY week_start DESC, created_at DESC, id DESC LIMIT ?', [limit])
  return rows.map(hydrateWeeklyReview)
}

export async function deleteWeeklyReview(id) {
  await run('DELETE FROM ai_weekly_reviews WHERE id = ?', [id])
}

// ---------- Journal exclusions ----------

export async function listJournalExclusions() {
  const rows = await query(
    `SELECT e.journal_entry_id, e.created_at, j.title, j.entry_date
     FROM ai_journal_exclusions e LEFT JOIN journal_entries j ON j.id = e.journal_entry_id
     ORDER BY e.created_at DESC`
  )
  return rows
}

export async function excludeJournalEntry(entryId) {
  await run(
    'INSERT OR IGNORE INTO ai_journal_exclusions (journal_entry_id, created_at) VALUES (?, ?)',
    [entryId, nowISO()]
  )
}

export async function includeJournalEntry(entryId) {
  await run('DELETE FROM ai_journal_exclusions WHERE journal_entry_id = ?', [entryId])
}

export async function clearJournalExclusions() {
  await run('DELETE FROM ai_journal_exclusions')
}

// ---------- Usage ----------

export async function addUsage(data = {}) {
  await insert(
    `INSERT INTO ai_usage
      (feature, provider_name, model, request_tokens, response_tokens, latency_ms, status, error_code, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.feature || 'assistant', data.provider_name || '', data.model || '',
      Number(data.request_tokens) || 0, Number(data.response_tokens) || 0,
      Number(data.latency_ms) || 0, data.status || 'success', data.error_code || '', nowISO()
    ]
  )
}

export async function listUsage(limit = 100) {
  return query('SELECT * FROM ai_usage ORDER BY created_at DESC, id DESC LIMIT ?', [limit])
}

export async function getUsageSummary() {
  const rows = await query(
    `SELECT COUNT(*) AS requests,
            COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS success,
            COALESCE(SUM(CASE WHEN status IN ('error','blocked') THEN 1 ELSE 0 END), 0) AS failures,
            COALESCE(SUM(CASE WHEN status = 'fallback' THEN 1 ELSE 0 END), 0) AS fallbacks,
            COALESCE(SUM(request_tokens), 0) AS request_tokens,
            COALESCE(SUM(response_tokens), 0) AS response_tokens,
            COALESCE(AVG(latency_ms), 0) AS avg_latency_ms
     FROM ai_usage`
  )
  const row = rows[0] || {}
  return {
    requests: Number(row.requests) || 0,
    success: Number(row.success) || 0,
    failures: Number(row.failures) || 0,
    fallbacks: Number(row.fallbacks) || 0,
    request_tokens: Number(row.request_tokens) || 0,
    response_tokens: Number(row.response_tokens) || 0,
    avg_latency_ms: Math.round(Number(row.avg_latency_ms) || 0)
  }
}

export async function clearUsage() {
  await run('DELETE FROM ai_usage')
}

// ---------- Offline metadata jobs ----------

export async function queueJob(feature, periodKey = '') {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO ai_jobs (feature, period_key, status, created_at, updated_at) VALUES (?, ?, 'pending', ?, ?)`,
    [feature, String(periodKey || ''), now, now]
  )
  const rows = await query('SELECT * FROM ai_jobs WHERE id = ?', [id])
  return rows[0] || null
}

export async function finishJob(id, status = 'completed', errorCode = '') {
  await run(
    'UPDATE ai_jobs SET status = ?, error_code = ?, updated_at = ? WHERE id = ?',
    [status, String(errorCode || '').slice(0, 80), nowISO(), id]
  )
}

export async function listJobs(limit = 20) {
  return query('SELECT * FROM ai_jobs ORDER BY id DESC LIMIT ?', [limit])
}

export async function deleteAllAiGeneratedData() {
  await run('DELETE FROM ai_messages')
  await run('DELETE FROM ai_conversations')
  await run('DELETE FROM ai_actions')
  await run('DELETE FROM ai_insights')
  await run('DELETE FROM ai_recommendations')
  await run('DELETE FROM ai_daily_plans')
  await run('DELETE FROM ai_weekly_reviews')
  await run('DELETE FROM ai_usage')
  await run('DELETE FROM ai_jobs')
  // Journal exclusions are a user privacy setting, not generated data, so
  // they are intentionally preserved. Preferences/providers are preserved too.
}

export { placeholders }
