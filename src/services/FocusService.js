import { Preferences } from '@capacitor/preferences'
import * as focusRepo from 'src/database/repositories/focusRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { cancelRecord, scheduleNotification } from 'src/services/NotificationService'
import { evaluateAchievements, revokeActivity, trackActivity } from 'src/services/GamificationService'
import { parseLocalDateTime, toLocalDateTimeInput, todayISO, addDays } from 'src/utils/dates'

const CONFIG_KEY = 'dawn.focus.config.v1'
const DEFAULT_CONFIG = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  sessionsBeforeLongBreak: 4,
  autoStart: false,
  sound: true,
  vibration: true,
  notifications: true
}

function settingsRef() { return useSettingsStore(piniaInstance) }
function uiRef() { return useUiStore(piniaInstance) }

export function defaultFocusConfig() { return { ...DEFAULT_CONFIG } }

export async function loadFocusConfig() {
  try {
    const { value } = await Preferences.get({ key: CONFIG_KEY })
    const parsed = value ? JSON.parse(value) : null
    return { ...DEFAULT_CONFIG, ...(parsed && typeof parsed === 'object' ? parsed : {}) }
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

export async function saveFocusConfig(config) {
  const merged = { ...DEFAULT_CONFIG, ...(config || {}) }
  merged.focusMinutes = clamp(merged.focusMinutes, 1, 120)
  merged.shortBreakMinutes = clamp(merged.shortBreakMinutes, 1, 60)
  merged.longBreakMinutes = clamp(merged.longBreakMinutes, 1, 60)
  merged.sessionsBeforeLongBreak = clamp(merged.sessionsBeforeLongBreak, 2, 8)
  await Preferences.set({ key: CONFIG_KEY, value: JSON.stringify(merged) })
  return merged
}

function clamp(v, min, max) {
  const n = Number(v)
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, Math.round(n)))
}

export async function startSession({ taskId = null, sessionType = 'focus', plannedSeconds = null, config = null } = {}) {
  const cfg = config || await loadFocusConfig()
  const planned = plannedSeconds || plannedSecondsFor(sessionType, cfg)
  const startedAt = new Date()
  const targetEnd = new Date(startedAt.getTime() + planned * 1000)
  const id = await focusRepo.createSession({
    task_id: taskId,
    session_type: sessionType,
    planned_duration_seconds: planned,
    actual_duration_seconds: 0,
    accumulated_seconds: 0,
    remaining_seconds: planned,
    started_at: toLocalDateTimeInput(startedAt),
    target_end_at: toLocalDateTimeInput(targetEnd),
    status: 'running'
  })
  const session = await focusRepo.getSession(id)
  if (cfg.notifications) {
    try {
      await scheduleNotification({
        module: 'focus', recordId: id,
        title: 'Focus session complete',
        body: sessionType === 'focus' ? 'Great work. Time for a break.' : 'Break over. Ready to focus.',
        at: targetEnd
      })
    } catch { /* ignore */ }
  }
  uiRef().bump()
  return session
}

function plannedSecondsFor(sessionType, cfg) {
  if (sessionType === 'short_break') return cfg.shortBreakMinutes * 60
  if (sessionType === 'long_break') return cfg.longBreakMinutes * 60
  return cfg.focusMinutes * 60
}

export async function pauseSession(id) {
  const session = await focusRepo.getSession(id)
  if (!session || session.status !== 'running') return session
  const now = new Date()
  const target = parseLocalDateTime(session.target_end_at)
  const remaining = target ? Math.max(0, Math.round((target.getTime() - now.getTime()) / 1000)) : 0
  await focusRepo.updateSession(id, {
    status: 'paused',
    paused_at: toLocalDateTimeInput(now),
    remaining_seconds: remaining,
    accumulated_seconds: Math.max(session.accumulated_seconds || 0, (session.planned_duration_seconds || 0) - remaining)
  })
  await cancelRecord('focus', id)
  uiRef().bump()
  return focusRepo.getSession(id)
}

export async function resumeSession(id) {
  const session = await focusRepo.getSession(id)
  if (!session || session.status !== 'paused') return session
  const remaining = Number(session.remaining_seconds) || 0
  const now = new Date()
  const targetEnd = new Date(now.getTime() + remaining * 1000)
  await focusRepo.updateSession(id, {
    status: 'running',
    started_at: toLocalDateTimeInput(now),
    target_end_at: toLocalDateTimeInput(targetEnd),
    paused_at: null
  })
  const cfg = await loadFocusConfig()
  if (cfg.notifications) {
    try {
      await scheduleNotification({
        module: 'focus', recordId: id,
        title: 'Focus session complete',
        body: session.session_type === 'focus' ? 'Great work. Time for a break.' : 'Break over. Ready to focus.',
        at: targetEnd
      })
    } catch { /* ignore */ }
  }
  uiRef().bump()
  return focusRepo.getSession(id)
}

export async function completeSession(id, { interrupted = false } = {}) {
  const session = await focusRepo.getSession(id)
  if (!session) return null
  const status = interrupted ? 'interrupted' : 'completed'
  const now = new Date()
  let actual = session.planned_duration_seconds || 0
  if (interrupted) {
    if (session.status === 'running') {
      const started = parseLocalDateTime(session.started_at)
      const extra = started ? Math.max(0, Math.round((now.getTime() - started.getTime()) / 1000)) : 0
      actual = (session.accumulated_seconds || 0) + extra
    } else {
      actual = session.accumulated_seconds || 0
    }
    actual = Math.min(actual, session.planned_duration_seconds || actual)
  }
  await focusRepo.completeSession(id, {
    status,
    ended_at: toLocalDateTimeInput(now),
    actual_duration_seconds: actual
  })
  await cancelRecord('focus', id)
  uiRef().bump()
  if (status === 'completed' && session.session_type === 'focus') {
    try {
      if (settingsRef().gamification) {
        await trackActivity({
          activityType: 'focus_session_completed',
          sourceType: 'focus_session',
          sourceId: id,
          title: `Focus session: ${Math.max(1, Math.round(actual / 60))} min`
        })
        await evaluateAchievements()
      }
    } catch { /* ignore */ }
  } else {
    await revokeActivity({
      activityType: 'focus_session_completed',
      sourceType: 'focus_session',
      sourceId: id
    })
  }
  return focusRepo.getSession(id)
}

export async function cancelSession(id) {
  const session = await focusRepo.getSession(id)
  if (!session) return null
  await focusRepo.completeSession(id, {
    status: 'cancelled',
    ended_at: toLocalDateTimeInput(new Date()),
    actual_duration_seconds: 0
  })
  await revokeActivity({
    activityType: 'focus_session_completed',
    sourceType: 'focus_session',
    sourceId: id
  })
  await cancelRecord('focus', id)
  uiRef().bump()
  return focusRepo.getSession(id)
}

export async function skipSession(id) {
  return cancelSession(id)
}

export async function recoverActiveSession() {
  const session = await focusRepo.getActiveSession()
  if (!session) return null
  if (session.status === 'running') {
    const target = parseLocalDateTime(session.target_end_at)
    if (target && target.getTime() <= Date.now()) {
      await completeSession(session.id)
      return null
    }
  }
  return session
}

export function remainingSeconds(session) {
  if (!session) return 0
  if (session.status === 'paused') return Number(session.remaining_seconds) || 0
  if (session.status !== 'running') return 0
  const target = parseLocalDateTime(session.target_end_at)
  if (!target) return 0
  return Math.max(0, Math.round((target.getTime() - Date.now()) / 1000))
}

export async function getSessionHistory(limit = 50, offset = 0, taskId = null) {
  return focusRepo.listSessions({ taskId, limit, offset })
}

export async function getFocusStatistics(days = 7) {
  const today = todayISO()
  const weekStart = addDays(today, -6)
  const from = `${weekStart}T00:00`
  const to = `${today}T23:59`
  const week = await focusRepo.totalCompletedSeconds(from, to)
  const todayRow = await focusRepo.totalCompletedSeconds(`${today}T00:00`, `${today}T23:59`)
  const byDay = await focusRepo.statsByDay(`${weekStart}T00:00`, `${today}T23:59`)
  const byTask = await focusRepo.statsByTask()
  const all = await focusRepo.totalCompletedSeconds()
  return {
    todaySeconds: todayRow.total,
    todaySessions: todayRow.sessions,
    weekSeconds: week.total,
    weekSessions: week.sessions,
    totalSeconds: all.total,
    totalSessions: all.sessions,
    averageSeconds: all.sessions ? Math.round(all.total / all.sessions) : 0,
    byDay,
    byTask
  }
}

export async function getFocusTimePerTask(taskId) {
  const sessions = await focusRepo.listSessions({ taskId, status: 'completed', limit: 1000 })
  const seconds = sessions.reduce((sum, s) => sum + (s.actual_duration_seconds || 0), 0)
  return { taskId, seconds, sessions: sessions.length }
}
