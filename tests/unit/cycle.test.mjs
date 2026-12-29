import test from 'node:test'
import assert from 'node:assert/strict'
import {
  averageCycleLength,
  averagePeriodLength,
  buildCycleOverview,
  groupEpisodes,
  isFlowDay,
  normalizeCycleSettings,
  parseSymptoms
} from '../../src/utils/cycle.js'

function flowLogs(startISO, days, flow = 'medium') {
  const logs = []
  const [year, month, day] = startISO.split('-').map(Number)
  for (let index = 0; index < days; index += 1) {
    const date = new Date(Date.UTC(year, month - 1, day + index))
    logs.push({ log_date: date.toISOString().slice(0, 10), flow })
  }
  return logs
}

test('isFlowDay ignores no-flow and invalid grades', () => {
  assert.equal(isFlowDay({ flow: 'light' }), true)
  assert.equal(isFlowDay({ flow: 'none' }), false)
  assert.equal(isFlowDay({ flow: 'puddle' }), false)
  assert.equal(isFlowDay(null), false)
})

test('parseSymptoms handles arrays and JSON', () => {
  assert.deepEqual(parseSymptoms({ symptoms: ['cramps'] }), ['cramps'])
  assert.deepEqual(parseSymptoms({ symptoms: '["cramps","acne"]' }), ['cramps', 'acne'])
  assert.deepEqual(parseSymptoms({ symptoms: 'not json' }), [])
  assert.deepEqual(parseSymptoms(null), [])
})

test('groupEpisodes groups contiguous flow days only', () => {
  const logs = [
    ...flowLogs('2026-01-01', 4),
    { log_date: '2026-01-06', flow: 'none' },
    ...flowLogs('2026-01-29', 5, 'heavy')
  ]
  const episodes = groupEpisodes(logs)
  assert.equal(episodes.length, 2)
  assert.equal(episodes[0].start, '2026-01-01')
  assert.equal(episodes[0].end, '2026-01-04')
  assert.equal(episodes[0].days, 4)
  assert.equal(episodes[1].start, '2026-01-29')
  assert.equal(episodes[1].days, 5)
})

test('groupEpisodes merges adjacent days across month boundaries', () => {
  const logs = [...flowLogs('2026-01-30', 4)]
  const episodes = groupEpisodes(logs)
  assert.equal(episodes.length, 1)
  assert.equal(episodes[0].end, '2026-02-02')
})

test('averageCycleLength uses recent gaps and ignores outliers', () => {
  const episodes = groupEpisodes([
    ...flowLogs('2026-01-01', 5),
    ...flowLogs('2026-01-30', 4),   // 29 day gap
    ...flowLogs('2026-02-27', 5),   // 28 day gap
    ...flowLogs('2026-03-28', 4)    // 29 day gap
  ])
  assert.equal(averageCycleLength(episodes), 29)
})

test('average helpers return null without data', () => {
  assert.equal(averageCycleLength([]), null)
  assert.equal(averagePeriodLength([]), null)
  assert.equal(averagePeriodLength(groupEpisodes([])), null)
})

test('averagePeriodLength rounds average period days', () => {
  const episodes = groupEpisodes([
    ...flowLogs('2026-01-01', 4),
    ...flowLogs('2026-01-29', 5),
    ...flowLogs('2026-02-26', 5)
  ])
  assert.equal(averagePeriodLength(episodes), 5)
})

test('normalizeCycleSettings clamps and defaults values', () => {
  assert.deepEqual(normalizeCycleSettings({ cycle_length: 31, period_length: 4 }), { cycle_length: 31, period_length: 4 })
  assert.deepEqual(normalizeCycleSettings({ cycle_length: 5, period_length: 40 }), { cycle_length: 28, period_length: 5 })
  assert.deepEqual(normalizeCycleSettings({}), { cycle_length: 28, period_length: 5 })
})

test('buildCycleOverview predicts the next period from defaults', () => {
  const overview = buildCycleOverview([], { cycle_length: 28, period_length: 5 }, '2026-01-05')
  assert.equal(overview.nextStart, null)
  assert.equal(overview.predictions.length, 0)
  assert.equal(overview.isOnPeriod, false)
})

test('buildCycleOverview predicts 6 periods after one logged cycle', () => {
  const logs = flowLogs('2026-01-01', 5)
  const overview = buildCycleOverview(logs, { cycle_length: 28, period_length: 5 }, '2026-01-03')
  assert.equal(overview.isOnPeriod, true)
  assert.equal(overview.cycleLength, 28)
  assert.equal(overview.periodLength, 5)
  assert.equal(overview.nextStart, '2026-01-29')
  assert.equal(overview.predictions.length, 6)
  assert.equal(overview.predictions[0].start, '2026-01-29')
  assert.equal(overview.predictions[0].end, '2026-02-02')
  assert.equal(overview.predictions[5].start, '2026-06-18')
})

test('buildCycleOverview uses logged gaps after several cycles', () => {
  const logs = [
    ...flowLogs('2026-01-01', 5),
    ...flowLogs('2026-01-31', 4),  // 30 day cycle
    ...flowLogs('2026-03-02', 5)   // 30 day cycle
  ]
  const overview = buildCycleOverview(logs, {}, '2026-03-10')
  assert.equal(overview.cycleLength, 30)
  assert.equal(overview.loggedCycles, 2)
  assert.equal(overview.nextStart, '2026-04-01')
})

test('buildCycleOverview rolls predictions forward past today', () => {
  const logs = flowLogs('2026-01-01', 5)
  const unrolled = buildCycleOverview(logs, {}, '2026-03-15', { rollout: false })
  assert.equal(unrolled.nextStart, '2026-01-29')

  const rolled = buildCycleOverview(logs, {}, '2026-04-30')
  assert.equal(rolled.nextStart, '2026-04-23')

  const straddling = buildCycleOverview(logs, {}, '2026-03-10')
  assert.equal(straddling.nextStart, '2026-02-26')
})

test('buildCycleOverview maps logs by date for the calendar', () => {
  const logs = [...flowLogs('2026-01-01', 2), { log_date: '2026-01-10', flow: 'none' }]
  const overview = buildCycleOverview(logs, {}, '2026-01-12')
  assert.equal(overview.logsByDate.size, 3)
  assert.equal(overview.logsByDate.get('2026-01-10').flow, 'none')
})
