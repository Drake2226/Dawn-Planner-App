// Dawn AI recommendation persistence helpers. Recommendations are suggestions
// only: accepting one never executes a change. Any actual write still goes
// through the owning module after explicit confirmation.
import * as aiRepo from 'src/database/repositories/aiRepository'

function slug(value, maxLength = 48) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength) || 'item'
}

export function recommendationDedupeKey(feature, periodKey, titleOrId, prefix = '') {
  return `${feature}:${prefix ? `${prefix}:` : ''}${slug(periodKey, 24)}:${slug(titleOrId)}`.slice(0, 190)
}

// Upserts deterministic recommendations for a feature/period. Existing active
// rows are refreshed in place; dismissed/accepted/completed rows are left
// untouched so a user's decision is never silently undone.
export async function syncRecommendations({ feature, periodKey = '', items = [] } = {}) {
  const results = []
  for (const item of items) {
    if (!item?.dedupeKey || !item?.title) continue
    const existing = await aiRepo.getRecommendationByDedupe(item.dedupeKey)
    const payload = {
      dedupe_key: item.dedupeKey,
      feature,
      period_key: periodKey,
      title: String(item.title).slice(0, 240),
      explanation: String(item.explanation || '').slice(0, 4000),
      evidence: item.evidence && typeof item.evidence === 'object' ? item.evidence : {},
      priority: ['low', 'medium', 'high', 'critical'].includes(item.priority) ? item.priority : 'medium',
      confidence: Number.isFinite(Number(item.confidence)) ? Math.max(0, Math.min(1, Number(item.confidence))) : 0.6,
      action_type: item.actionType || '',
      action_payload: item.actionPayload && typeof item.actionPayload === 'object' ? item.actionPayload : {},
      source_module: item.sourceModule || '',
      source_record_id: item.sourceRecordId != null ? String(item.sourceRecordId) : ''
    }
    if (existing) {
      if (existing.status !== 'active') {
        results.push(existing)
        continue
      }
      results.push(await aiRepo.updateRecommendation(existing.id, payload))
    } else {
      results.push(await aiRepo.createRecommendation(payload))
    }
  }
  return results
}

export async function listRecommendations({ feature = null, status = 'active', priority = null, limit = 100 } = {}) {
  return aiRepo.listRecommendations({ feature, status, priority, limit })
}

export async function listRecommendationsForFeatures(features = [], { status = 'active', limit = 50 } = {}) {
  const groups = await Promise.all(
    (features || []).map(feature => aiRepo.listRecommendations({ feature, status, limit }).catch(() => []))
  )
  const priorityRank = { critical: 0, high: 1, medium: 2, low: 3 }
  return groups
    .flat()
    .sort((a, b) => (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9) || String(b.created_at).localeCompare(String(a.created_at)))
    .slice(0, limit)
}

export async function setRecommendationStatus(id, status) {
  if (!['active', 'accepted', 'dismissed', 'completed'].includes(status)) {
    throw new Error('Invalid recommendation status.')
  }
  const existing = await aiRepo.getRecommendation(id)
  if (!existing) throw new Error('Recommendation not found.')
  const resolvedAt = status === 'active' ? null : new Date().toISOString()
  return aiRepo.setRecommendationStatus(id, status, { resolvedAt })
}

export async function dismissRecommendation(id) {
  return setRecommendationStatus(id, 'dismissed')
}

export async function acceptRecommendation(id) {
  return setRecommendationStatus(id, 'accepted')
}

export async function completeRecommendation(id) {
  return setRecommendationStatus(id, 'completed')
}

export async function restoreRecommendation(id) {
  return setRecommendationStatus(id, 'active')
}

export async function deleteRecommendation(id) {
  return aiRepo.deleteRecommendation(id)
}
