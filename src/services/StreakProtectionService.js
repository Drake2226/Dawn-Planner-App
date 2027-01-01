import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { todayISO } from 'src/utils/dates'
import { appAdapter } from 'src/database/repositories/gamificationAdapter'
import { listProtectionUsage } from 'src/database/repositories/gamificationRepository'
import { normalizeProtectionRules, allowedProtectionDates, validateProtection } from 'src/utils/gamification/streakProtection'
import { useGamificationStore } from 'src/stores/gamification'
import {
  useStreakProtection,
  autoProtectStreak
} from 'src/services/gamificationEngine'
import { getStreakSources } from 'src/services/gamificationSources'
import { engineOptions } from 'src/services/GamificationService'

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

function uiRef() {
  return useUiStore(piniaInstance)
}

export function getProtectionRules() {
  const settings = settingsRef()
  return normalizeProtectionRules({
    mode: settings.protectionMode,
    maxDays: settings.protectionMaxDays,
    windowDays: settings.protectionWindowDays,
    minStreak: settings.protectionMinStreak,
    cost: settings.protectionCost
  })
}

export async function updateProtectionRules(patch = {}) {
  const current = getProtectionRules()
  const next = normalizeProtectionRules({ ...current, ...patch })
  await settingsRef().update({
    protectionMode: next.mode,
    protectionMaxDays: next.maxDays,
    protectionWindowDays: next.windowDays,
    protectionMinStreak: next.minStreak,
    protectionCost: next.cost
  })
  return next
}

export async function getProtectionOverview({ today = todayISO() } = {}) {
  const rules = getProtectionRules()
  const [usageRows, sources, store] = await Promise.all([
    listProtectionUsage(),
    getStreakSources({ today }),
    Promise.resolve(useGamificationStore(piniaInstance))
  ])
  if (!store.loaded) await store.refresh()
  const shields = store.shieldCount
  const allowedDates = allowedProtectionDates(today, rules)
  const usageByKey = new Map()
  for (const row of usageRows) {
    const mapKey = `${row.streak_type}|${row.streak_key}`
    if (!usageByKey.has(mapKey)) usageByKey.set(mapKey, [])
    usageByKey.get(mapKey).push(row)
  }
  const decorated = sources.map(source => {
    const usage = usageByKey.get(`${source.type}|${source.key}`) || []
    const candidates = allowedDates.map(date => {
      const validation = validateProtection({
        dates: source.dates,
        protectedDates: source.protectedDates,
        date,
        today,
        rules,
        usage,
        ownedShields: shields,
        alreadyProtected: source.protectedDates.includes(date)
      })
      return { date, ...validation }
    })
    return {
      ...source,
      candidates,
      canProtect: candidates.some(candidate => candidate.ok),
      usageCount: usage.length
    }
  })
  return {
    today,
    rules,
    shields,
    allowedDates,
    sources: decorated,
    usage: usageRows
  }
}

export async function protectStreak({ streakType, streakKey, date }) {
  const today = todayISO()
  const rules = getProtectionRules()
  const sources = await getStreakSources({ today })
  const source = sources.find(item => item.type === streakType && item.key === streakKey)
  if (!source) throw new Error('That streak could not be found.')
  const result = await useStreakProtection(appAdapter, {
    streakType,
    streakKey,
    date,
    dates: source.dates,
    today,
    rules
  }, engineOptions())
  try {
    await useGamificationStore(piniaInstance).refresh()
  } catch {
    // ignore refresh errors
  }
  uiRef().notify('Streak protected. Your shield kept the streak alive.', 'success', 3200)
  if (result.companionReaction?.message) uiRef().notify(result.companionReaction.message, 'info', 2800)
  uiRef().bump()
  return result
}

// Automatic protection runs when the user enabled auto mode. It only protects
// streaks that already meet the configured rules and never spends shields on
// long-broken streaks.
export async function runAutoProtection() {
  const rules = getProtectionRules()
  if (rules.mode !== 'auto') return { protected: [], skipped: true }
  try {
    const store = useGamificationStore(piniaInstance)
    if (!store.loaded) await store.refresh()
    if (store.shieldCount < rules.cost) return { protected: [], skipped: true }
    const today = todayISO()
    const sources = await getStreakSources({ today })
    const protectedItems = []
    for (const source of sources) {
      const result = await autoProtectStreak(appAdapter, {
        streakType: source.type,
        streakKey: source.key,
        dates: source.dates,
        today,
        rules
      }, engineOptions())
      if (result?.protected) {
        protectedItems.push({
          type: source.type,
          key: source.key,
          label: source.label,
          date: result.date
        })
      }
    }
    if (protectedItems.length) {
      await store.refresh()
      uiRef().notify(
        protectedItems.length === 1
          ? `Streak Shield protected your ${protectedItems[0].label} streak.`
          : `Streak Shields protected ${protectedItems.length} streaks.`,
        'success',
        3400
      )
      uiRef().bump()
    }
    return { protected: protectedItems, skipped: false }
  } catch (error) {
    console.warn('[Dawn Planner] Auto protection skipped:', error)
    return { protected: [], error: error?.message || 'Auto protection failed.' }
  }
}
