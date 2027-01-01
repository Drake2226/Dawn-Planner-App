import test from 'node:test'
import assert from 'node:assert/strict'
import {
  hashString,
  mulberry32,
  seededShuffle,
  buildSeededRotation,
  filterEligibleTemplates,
  seededIndex
} from '../../src/utils/gamification/challengeEngine.js'
import {
  CHALLENGE_DIFFICULTIES,
  CHALLENGE_TEMPLATES,
  getChallengeTemplate,
  eligibleChallengeTemplates,
  challengeRotationForDate,
  selectDailyChallenges,
  templateToChallengeRow,
  challengeActivityTypes,
  challengeProgressFromActivities
} from '../../src/utils/gamification/challengeTemplates.js'
import {
  QUEST_TEMPLATES,
  getQuestTemplate,
  eligibleQuestTemplates,
  questRotationForWeek,
  selectWeeklyQuests,
  templateToQuestRow,
  requirementActivityTypes,
  requirementProgress,
  questProgressSummary
} from '../../src/utils/gamification/questTemplates.js'
import {
  COMPANION_XP_BASE,
  COMPANION_STAGES,
  COMPANION_MOODS,
  COMPANION_MOOD_IDS,
  COMPANION_SPECIES,
  COMPANION_SPECIES_IDS,
  COMPANION_NAME_MAX,
  REACTION_LINES,
  RETURN_AFTER_DAYS,
  getSpecies,
  getVariant,
  companionXpForLevel,
  companionLevelFromXp,
  companionStageForLevel,
  companionLevelInfo,
  companionStageFromXp,
  reactionMoodFor,
  pickReactionLine,
  buildReaction,
  moodMeta,
  validateCompanionSetup,
  daysSince,
  isReturnAfterBreak
} from '../../src/utils/gamification/companion.js'
import {
  STREAK_PROTECTION_TYPES,
  STREAK_TYPE_LABELS,
  DEFAULT_PROTECTION_RULES,
  PROTECTION_ROLLING_DAYS,
  normalizeProtectionRules,
  protectedOverlay,
  streakEndingAt,
  allowedProtectionDates,
  protectionCountInWindow,
  validateProtection,
  findAutoProtectDate,
  protectionReasonLabel,
  overlayDates,
  protectedStreakStats
} from '../../src/utils/gamification/streakProtection.js'

const ALL_MODULES = [
  'tasks', 'habits', 'journal', 'gratitude', 'wellness', 'workout', 'selfcare',
  'food', 'goals', 'reading', 'finance', 'focus', 'vision', 'life_areas'
]

test('seeded helpers are deterministic and do not mutate inputs', () => {
  assert.equal(hashString(''), 2166136261)
  assert.equal(hashString('abc'), hashString('abc'))
  assert.notEqual(hashString('abc'), hashString('abd'))
  assert.equal(hashString(null), hashString(''))

  const first = mulberry32(123)
  const second = mulberry32(123)
  for (let i = 0; i < 5; i += 1) {
    const value = first()
    assert.equal(value, second())
    assert.ok(value >= 0 && value < 1)
  }

  const input = [1, 2, 3, 4, 5, 6, 7, 8]
  const snapshot = [...input]
  const shuffled = seededShuffle(input, 'seed-a')
  assert.deepEqual(input, snapshot)
  assert.deepEqual([...shuffled].sort((a, b) => a - b), snapshot)
  assert.deepEqual(seededShuffle(input, 'seed-a'), shuffled)
  const variants = new Set()
  for (const seed of ['a', 'b', 'c', 'd', 'e']) variants.add(seededShuffle(input, seed).join(','))
  assert.ok(variants.size > 1, 'different seeds produce different orders')
  assert.deepEqual(seededShuffle([], 'seed'), [])
  assert.deepEqual(seededShuffle(null, 'seed'), [])
  assert.deepEqual(seededShuffle([1], 7), [1])

  assert.equal(seededIndex('key', 0), 0)
  assert.equal(seededIndex('key', 5), hashString('key') % 5)
})

test('buildSeededRotation interleaves difficulties without duplicates', () => {
  const templates = [
    { id: 'e1', difficulty: 'easy' },
    { id: 'e2', difficulty: 'easy' },
    { id: 'm1', difficulty: 'medium' },
    { id: 'h1', difficulty: 'hard' }
  ]
  const rotation = buildSeededRotation(templates, { seedKey: 'day-1' })
  assert.deepEqual(rotation.map(item => item.difficulty), ['easy', 'medium', 'hard', 'easy'])
  assert.deepEqual(rotation.map(item => item.id).sort(), ['e1', 'e2', 'h1', 'm1'])
  assert.deepEqual(buildSeededRotation(templates, { seedKey: 'day-1' }), rotation)

  const withDuplicateIds = buildSeededRotation([
    { id: 'same', difficulty: 'easy' },
    { id: 'same', difficulty: 'hard' }
  ], { seedKey: 'x' })
  assert.equal(withDuplicateIds.length, 1)
  assert.deepEqual(buildSeededRotation([], { seedKey: 'x' }), [])
})

test('filterEligibleTemplates requires every declared module', () => {
  const templates = [
    { id: 'always', modules: ['life_areas'] },
    { id: 'tasks', modules: ['tasks'] },
    { id: 'mixed', modules: ['tasks', 'habits'] },
    { id: 'none', modules: [] }
  ]
  assert.deepEqual(filterEligibleTemplates(templates, ['life_areas']).map(t => t.id), ['always', 'none'])
  assert.deepEqual(filterEligibleTemplates(templates, ['tasks']).map(t => t.id), ['tasks', 'none'])
  assert.deepEqual(filterEligibleTemplates(templates, ['tasks', 'habits']).map(t => t.id), ['tasks', 'mixed', 'none'])
  assert.deepEqual(filterEligibleTemplates(templates, []).map(t => t.id), ['none'])
  assert.deepEqual(filterEligibleTemplates(null, ['tasks']), [])
})

test('daily challenge rotation is deterministic and respects enabled modules', () => {
  assert.deepEqual(CHALLENGE_DIFFICULTIES, ['easy', 'medium', 'hard'])
  assert.equal(getChallengeTemplate('missing'), null)
  assert.equal(getChallengeTemplate('life_area_checkin').target, 1)

  const onlyLifeAreas = eligibleChallengeTemplates(['life_areas'])
  assert.deepEqual(onlyLifeAreas.map(t => t.id).sort(), ['life_area_balance', 'life_area_checkin', 'life_area_pair'])
  const rotation = challengeRotationForDate('2025-02-10', ['life_areas'])
  assert.deepEqual(rotation.map(t => t.id), ['life_area_checkin', 'life_area_pair', 'life_area_balance'])
  assert.deepEqual(challengeRotationForDate('2025-02-10', ['life_areas']), rotation)
  assert.deepEqual(challengeRotationForDate('2025-02-10', []), [])

  const all = selectDailyChallenges({ date: '2025-02-10', enabledModules: ALL_MODULES, count: 3 })
  assert.equal(all.length, 3)
  assert.deepEqual(all.map(t => t.difficulty), ['easy', 'medium', 'hard'])
  assert.equal(new Set(all.map(t => t.id)).size, 3)
  const two = selectDailyChallenges({ date: '2025-02-10', enabledModules: ALL_MODULES, count: 2 })
  const four = selectDailyChallenges({ date: '2025-02-10', enabledModules: ALL_MODULES, count: 4 })
  assert.deepEqual(two.map(t => t.id), all.slice(0, 2).map(t => t.id), 'top-up preserves earlier picks')
  assert.deepEqual(four.slice(0, 3).map(t => t.id), all.map(t => t.id), 'raising the count appends picks')
  assert.equal(selectDailyChallenges({ date: '2025-02-10', enabledModules: ALL_MODULES, count: 10 }).length, 6)
  assert.deepEqual(selectDailyChallenges({ date: '2025-02-10', enabledModules: ALL_MODULES, count: 0 }), [])

  const excluded = selectDailyChallenges({
    date: '2025-02-10',
    enabledModules: ['life_areas'],
    count: 2,
    excludeTemplateIds: ['life_area_checkin']
  })
  assert.deepEqual(excluded.map(t => t.id), ['life_area_pair', 'life_area_balance'])
})

test('challenge row mapping and progress computation', () => {
  const template = getChallengeTemplate('tasks_two')
  const nowISO = '2025-02-10T12:00:00.000Z'
  const row = templateToChallengeRow(template, '2025-02-10', nowISO)
  assert.deepEqual(row, {
    challenge_date: '2025-02-10',
    template_id: 'tasks_two',
    title: template.title,
    description: template.description,
    icon: template.icon,
    tone: template.tone,
    difficulty: 'easy',
    activity_types: '["task_completed"]',
    target: 2,
    progress: 0,
    status: 'active',
    xp_reward: 12,
    points_reward: 2,
    companion_xp_reward: 5,
    completed_at: null,
    created_at: nowISO,
    updated_at: nowISO
  })
  assert.deepEqual(challengeActivityTypes(row), ['task_completed'])
  assert.deepEqual(challengeActivityTypes({ activity_types: '{}' }), [])
  assert.deepEqual(challengeActivityTypes({ activity_types: 'bad' }), [])
  assert.deepEqual(challengeActivityTypes({ activity_types: null }), [])

  const stored = { target: 2, activity_types: row.activity_types }
  assert.deepEqual(
    challengeProgressFromActivities(stored, []),
    { progress: 0, rawProgress: 0, target: 2, percent: 0, complete: false }
  )
  const one = challengeProgressFromActivities(stored, [
    { activity_type: 'task_completed' },
    { activity_type: 'habit_completed' }
  ])
  assert.deepEqual(one, { progress: 1, rawProgress: 1, target: 2, percent: 50, complete: false })
  const many = challengeProgressFromActivities(stored, [
    { activity_type: 'task_completed' },
    { activity_type: 'task_completed' },
    { activity_type: 'task_completed' }
  ])
  assert.deepEqual(many, { progress: 2, rawProgress: 3, target: 2, percent: 100, complete: true })

  const multiple = challengeProgressFromActivities(
    { target: 2, activity_types: '["journal_entry_saved","mood_logged"]' },
    [{ activity_type: 'mood_logged' }, { activity_type: 'journal_entry_saved' }]
  )
  assert.equal(multiple.complete, true)
  assert.equal(challengeProgressFromActivities({ target: 0, activity_types: '["x"]' }, []).target, 1)
})

test('weekly quest rotation is deterministic and top-ups preserve order', () => {
  assert.equal(getQuestTemplate('missing'), null)
  assert.equal(getQuestTemplate('quest_balanced_week').bonusItemCode, 'streak_shield')

  const onlyLife = eligibleQuestTemplates(['life_areas'])
  assert.equal(onlyLife.length, 3)
  assert.deepEqual(onlyLife.map(t => t.id).sort(), ['quest_area_tour', 'quest_balance_week', 'quest_weekly_reflection'])
  const rotation = questRotationForWeek('2025-02-10', ['life_areas'])
  assert.equal(rotation.length, 3)
  assert.deepEqual(questRotationForWeek('2025-02-10', ['life_areas']).map(t => t.id), rotation.map(t => t.id))

  assert.equal(eligibleQuestTemplates(ALL_MODULES).length, QUEST_TEMPLATES.length)
  const firstTwo = selectWeeklyQuests({ weekStart: '2025-02-10', enabledModules: ALL_MODULES, count: 2 })
  const firstThree = selectWeeklyQuests({ weekStart: '2025-02-10', enabledModules: ALL_MODULES, count: 3 })
  assert.equal(firstTwo.length, 2)
  assert.equal(firstThree.length, 3)
  assert.deepEqual(firstTwo.map(t => t.id), firstThree.slice(0, 2).map(t => t.id))
  assert.equal(selectWeeklyQuests({ weekStart: '2025-02-10', enabledModules: ALL_MODULES, count: 20 }).length, 6)
  assert.deepEqual(selectWeeklyQuests({ weekStart: '2025-02-10', enabledModules: ALL_MODULES, count: 0 }), [])

  const excluded = selectWeeklyQuests({
    weekStart: '2025-02-10',
    enabledModules: ['life_areas'],
    count: 2,
    excludeTemplateIds: [rotation[0].id]
  })
  assert.deepEqual(excluded.map(t => t.id), rotation.slice(1).map(t => t.id))
})

test('quest row mapping includes bonus item and period fields', () => {
  const template = getQuestTemplate('quest_balanced_week')
  const nowISO = '2025-02-10T12:00:00.000Z'
  const row = templateToQuestRow(template, '2025-02-10', '2025-02-16', nowISO)
  assert.deepEqual(row, {
    week_start: '2025-02-10',
    week_end: '2025-02-16',
    template_id: 'quest_balanced_week',
    title: template.title,
    description: template.description,
    icon: template.icon,
    tone: template.tone,
    xp_reward: 45,
    points_reward: 12,
    companion_xp_reward: 15,
    bonus_item_code: 'streak_shield',
    progress_percent: 0,
    status: 'active',
    completed_at: null,
    created_at: nowISO,
    updated_at: nowISO
  })
  const plain = templateToQuestRow(getQuestTemplate('quest_area_tour'), '2025-02-10', '2025-02-16', nowISO)
  assert.equal(plain.bonus_item_code, null)
})

test('requirementProgress handles count and distinct_days modes', () => {
  assert.deepEqual(requirementActivityTypes({ activityTypes: ['task_completed'] }), ['task_completed'])
  assert.deepEqual(requirementActivityTypes({ activity_types: '["habit_completed"]' }), ['habit_completed'])
  assert.deepEqual(requirementActivityTypes({ activity_types: 'bad' }), [])
  assert.deepEqual(requirementActivityTypes({ activity_types: '{}' }), [])
  assert.deepEqual(requirementActivityTypes({}), [])

  const activities = [
    { activity_type: 'task_completed', local_date: '2025-02-10' },
    { activity_type: 'task_completed', local_date: '2025-02-10' },
    { activity_type: 'habit_completed', local_date: '2025-02-11' }
  ]

  const countReq = { activityTypes: ['task_completed'], target: 3, mode: 'count' }
  const countProgress = requirementProgress(countReq, activities)
  assert.deepEqual(countProgress, {
    progress: 2,
    rawProgress: 2,
    target: 3,
    mode: 'count',
    met: false,
    percent: 67
  })
  const countMet = requirementProgress({ activity_types: '["task_completed"]', target: 2, mode: 'count' }, activities)
  assert.equal(countMet.met, true)
  assert.equal(countMet.progress, 2)
  assert.equal(countMet.rawProgress, 2)
  assert.equal(countMet.percent, 100)
  const countCapped = requirementProgress({ activityTypes: ['task_completed'], target: 1 }, activities)
  assert.equal(countCapped.progress, 1)
  assert.equal(countCapped.rawProgress, 2)
  assert.equal(countCapped.percent, 100)

  const daysSameDay = requirementProgress(
    { activityTypes: ['task_completed'], target: 2, mode: 'distinct_days' },
    activities
  )
  assert.deepEqual(daysSameDay, {
    progress: 1,
    rawProgress: 1,
    target: 2,
    mode: 'distinct_days',
    met: false,
    percent: 50
  })
  const daysTwoDates = requirementProgress(
    { activityTypes: ['task_completed', 'habit_completed'], target: 2, mode: 'distinct_days' },
    activities
  )
  assert.equal(daysTwoDates.met, true)
  assert.equal(daysTwoDates.progress, 2)
  assert.equal(daysTwoDates.percent, 100)

  const missingDates = requirementProgress(
    { activityTypes: ['task_completed'], target: 1, mode: 'distinct_days' },
    [{ activity_type: 'task_completed' }]
  )
  assert.equal(missingDates.rawProgress, 0)
  assert.equal(missingDates.met, false)

  const fallbackMode = requirementProgress({ activityTypes: ['task_completed'], target: 0, mode: 'weird' }, activities)
  assert.equal(fallbackMode.mode, 'count')
  assert.equal(fallbackMode.target, 1)
  assert.equal(requirementProgress({}, activities).progress, 0)
})

test('questProgressSummary completes only when every requirement is met', () => {
  const requirements = [
    {
      requirement_key: 'tasks',
      label: 'Complete 2 tasks',
      activity_types: '["task_completed"]',
      target: 2,
      mode: 'count'
    },
    {
      requirement_key: 'days',
      label: 'Complete tasks on 2 days',
      activity_types: '["task_completed"]',
      target: 2,
      mode: 'distinct_days'
    }
  ]
  const twoSameDay = [
    { activity_type: 'task_completed', local_date: '2025-02-10' },
    { activity_type: 'task_completed', local_date: '2025-02-10' }
  ]
  const partial = questProgressSummary({}, requirements, twoSameDay)
  assert.equal(partial.items.length, 2)
  assert.equal(partial.metCount, 1)
  assert.equal(partial.total, 2)
  assert.equal(partial.complete, false)
  assert.equal(partial.percent, 75)
  assert.equal(partial.items[0].key, 'tasks')
  assert.equal(partial.items[0].met, true)
  assert.equal(partial.items[0].progress, 2)
  assert.equal(partial.items[1].key, 'days')
  assert.equal(partial.items[1].met, false)
  assert.equal(partial.items[1].percent, 50)

  const withSecondDay = [
    ...twoSameDay,
    { activity_type: 'task_completed', local_date: '2025-02-11' },
    { activity_type: 'habit_completed', local_date: '2025-02-12' }
  ]
  const complete = questProgressSummary({}, requirements, withSecondDay)
  assert.equal(complete.complete, true)
  assert.equal(complete.metCount, 2)
  assert.equal(complete.percent, 100)
  assert.equal(complete.items[1].progress, 2)
  assert.equal(complete.items[1].rawProgress, 2)

  const empty = questProgressSummary({}, [], withSecondDay)
  assert.deepEqual(empty, { items: [], metCount: 0, total: 0, complete: false, percent: 0 })

  const fallbackKeys = questProgressSummary({}, [
    { key: 'legacy', label: 'Legacy', activityTypes: ['task_completed'], target: 1 },
    { label: 'Unnamed', activityTypes: ['task_completed'], target: 1 }
  ], withSecondDay)
  assert.equal(fallbackKeys.items[0].key, 'legacy')
  assert.equal(fallbackKeys.items[1].key, 'req_1')
  assert.equal(fallbackKeys.complete, true)
})

test('companion progression, stages and species catalog', () => {
  assert.equal(COMPANION_XP_BASE, 40)
  assert.equal(COMPANION_STAGES.length, 4)
  assert.equal(COMPANION_SPECIES_IDS.length, 3)
  assert.deepEqual(COMPANION_SPECIES_IDS, ['sprout', 'mochi', 'pip'])
  for (const species of COMPANION_SPECIES) {
    assert.equal(species.variants.length, 3)
    assert.equal(new Set(species.variants.map(v => v.id)).size, 3)
  }
  assert.equal(getSpecies('missing'), null)
  assert.equal(getVariant('missing', 'classic'), null)
  assert.equal(getVariant('sprout', 'nope').id, 'classic')
  assert.equal(getVariant('pip', 'cherry').id, 'cherry')

  assert.equal(companionXpForLevel(1), 0)
  assert.equal(companionXpForLevel(2), 40)
  assert.equal(companionXpForLevel(3), 160)
  assert.equal(companionXpForLevel(4), 360)
  assert.equal(companionXpForLevel(0), 0)

  assert.equal(companionLevelFromXp(0), 1)
  assert.equal(companionLevelFromXp(39), 1)
  assert.equal(companionLevelFromXp(40), 2)
  assert.equal(companionLevelFromXp(159), 2)
  assert.equal(companionLevelFromXp(160), 3)
  assert.equal(companionLevelFromXp(-5), 1)

  const stageByLevel = [1, 2, 3, 4, 5, 6, 7, 20].map(level => companionStageForLevel(level).id)
  assert.deepEqual(stageByLevel, ['baby', 'baby', 'growing', 'growing', 'grown', 'grown', 'radiant', 'radiant'])
  assert.equal(companionStageForLevel(0).id, 'baby')
  assert.equal(companionStageForLevel('nope').id, 'baby')
  assert.equal(companionStageFromXp(0), 'baby')
  assert.equal(companionStageFromXp(160), 'growing')
  assert.equal(companionStageFromXp(640), 'grown')
  assert.equal(companionStageFromXp(1440), 'radiant')

  assert.deepEqual(companionLevelInfo(0), {
    xp: 0,
    level: 1,
    currentLevelXp: 0,
    nextLevelXp: 40,
    xpIntoLevel: 0,
    xpForNextLevel: 40,
    xpRemaining: 40,
    progressPercent: 0,
    stage: 'baby',
    stageLabel: 'Baby',
    stageBlurb: COMPANION_STAGES[0].blurb
  })
  const half = companionLevelInfo(20)
  assert.equal(half.level, 1)
  assert.equal(half.progressPercent, 50)
  assert.equal(half.xpRemaining, 20)
  const growing = companionLevelInfo(160)
  assert.equal(growing.level, 3)
  assert.equal(growing.stage, 'growing')
  assert.equal(growing.stageLabel, 'Growing')
  assert.equal(growing.currentLevelXp, 160)
  assert.equal(growing.nextLevelXp, 360)
  const radiant = companionLevelInfo(1500)
  assert.equal(radiant.level, 7)
  assert.equal(radiant.stage, 'radiant')
  for (const xp of [0, 39, 40, 159, 160, 359, 360, 639, 640, 1000, 1440, 5000]) {
    const info = companionLevelInfo(xp)
    assert.ok(companionXpForLevel(info.level) <= xp)
    assert.ok(xp < companionXpForLevel(info.level + 1))
    assert.ok(info.progressPercent >= 0 && info.progressPercent <= 100)
  }
})

test('companion moods and reactions are gentle and non-punitive', () => {
  assert.equal(COMPANION_MOODS.length, 6)
  assert.deepEqual(COMPANION_MOOD_IDS, ['happy', 'excited', 'relaxed', 'curious', 'encouraging', 'resting'])
  assert.equal(moodMeta('missing').id, 'happy')
  assert.equal(moodMeta('excited').label, 'Excited')

  const punitive = /fail|disappoint|lazy|guilt|shame|worthless|bad|punish/i
  for (const [trigger, lines] of Object.entries(REACTION_LINES)) {
    assert.ok(lines.length > 0, `${trigger} has lines`)
    assert.ok(COMPANION_MOOD_IDS.includes(reactionMoodFor(trigger)), `${trigger} mood`)
    for (const line of lines) {
      assert.ok(line.trim().length > 0)
      assert.equal(punitive.test(line), false, `${trigger} line is gentle: ${line}`)
    }
  }
  assert.equal(reactionMoodFor('task_completed'), 'encouraging')
  assert.equal(reactionMoodFor('journal_saved'), 'relaxed')
  assert.equal(reactionMoodFor('wellness_completed'), 'excited')
  assert.equal(reactionMoodFor('unknown'), 'happy')

  assert.equal(pickReactionLine('task_completed', 0), REACTION_LINES.task_completed[0])
  assert.equal(pickReactionLine('task_completed', 1), REACTION_LINES.task_completed[1])
  assert.equal(pickReactionLine('task_completed', -1), REACTION_LINES.task_completed[1])
  assert.equal(pickReactionLine('task_completed', 3), REACTION_LINES.task_completed[0])
  assert.equal(pickReactionLine('missing', 0), 'I am happy to be here with you.')

  const reaction = buildReaction('task_completed', { seed: 1 })
  assert.deepEqual(reaction, {
    trigger: 'task_completed',
    mood: 'encouraging',
    message: REACTION_LINES.task_completed[1]
  })
  const fallback = buildReaction('mystery')
  assert.equal(fallback.mood, 'happy')
  assert.ok(fallback.message.length > 0)
  assert.equal(buildReaction('purchase', { seed: 2 }).mood, 'excited')
})

test('companion setup validation and return-after-break detection', () => {
  assert.equal(COMPANION_NAME_MAX, 24)
  assert.deepEqual(validateCompanionSetup({ name: '  Pippa  ', species: 'sprout' }), { name: 'Pippa', species: 'sprout' })
  const longName = 'abcdefghij'.repeat(4)
  assert.equal(validateCompanionSetup({ name: longName, species: 'pip' }).name.length, 24)
  assert.throws(() => validateCompanionSetup({ name: '   ', species: 'sprout' }), /name/i)
  assert.throws(() => validateCompanionSetup({ name: 'Pip', species: 'dragon' }), /species/i)
  assert.throws(() => validateCompanionSetup({}), /name/i)

  assert.equal(RETURN_AFTER_DAYS, 3)
  const now = new Date('2025-02-10T12:00:00.000Z')
  assert.equal(daysSince(null, now), 0)
  assert.equal(daysSince('bad-date', now), 0)
  assert.equal(daysSince(new Date('2025-02-08T12:00:00.000Z'), now), 2)
  assert.equal(daysSince(new Date('2025-02-07T12:00:00.000Z'), now), 3)
  assert.equal(daysSince(new Date('2025-02-12T12:00:00.000Z'), now), 0)
  assert.equal(daysSince(new Date('2025-02-07T12:00:01.000Z'), now), 2)

  assert.equal(isReturnAfterBreak(null, now), false)
  assert.equal(isReturnAfterBreak(new Date('2025-02-08T00:00:00.000Z'), now), false)
  assert.equal(isReturnAfterBreak(new Date('2025-02-07T00:00:00.000Z'), now), true)
  assert.equal(isReturnAfterBreak(new Date('2025-02-01T00:00:00.000Z'), now), true)
})

test('protection rules normalize defaults and clamp unsafe values', () => {
  assert.deepEqual(DEFAULT_PROTECTION_RULES, { mode: 'manual', maxDays: 3, windowDays: 2, minStreak: 3, cost: 1 })
  assert.equal(PROTECTION_ROLLING_DAYS, 30)
  assert.deepEqual(normalizeProtectionRules(), DEFAULT_PROTECTION_RULES)
  assert.deepEqual(normalizeProtectionRules(null), DEFAULT_PROTECTION_RULES)
  assert.deepEqual(normalizeProtectionRules({ mode: 'auto' }).mode, 'auto')
  assert.deepEqual(normalizeProtectionRules({ mode: 'weird' }).mode, 'manual')
  assert.deepEqual(normalizeProtectionRules({ maxDays: 0, windowDays: 1, minStreak: 0, cost: 0 }), {
    mode: 'manual',
    maxDays: 1,
    windowDays: 2,
    minStreak: 1,
    cost: 1
  })
  assert.deepEqual(normalizeProtectionRules({ maxDays: 99, windowDays: 99, minStreak: 99, cost: 99 }), {
    mode: 'manual',
    maxDays: 14,
    windowDays: 7,
    minStreak: 60,
    cost: 5
  })
  assert.deepEqual(normalizeProtectionRules({ maxDays: 'nope', windowDays: null, minStreak: undefined, cost: NaN }), DEFAULT_PROTECTION_RULES)
  assert.deepEqual(normalizeProtectionRules({ maxDays: 4.6 }), { ...DEFAULT_PROTECTION_RULES, maxDays: 5 })

  assert.deepEqual(STREAK_PROTECTION_TYPES, ['habit', 'gratitude', 'journal', 'workout', 'selfcare', 'overall'])
  for (const type of STREAK_PROTECTION_TYPES) assert.ok(STREAK_TYPE_LABELS[type])
})

test('overlay and streak math helpers apply protected days as an overlay only', () => {
  assert.deepEqual(protectedOverlay(['2025-02-03', '2025-02-01', 'bad'], ['2025-02-02', '2025-02-01']), [
    '2025-02-01',
    '2025-02-02',
    '2025-02-03'
  ])
  assert.deepEqual(overlayDates(['2025-02-02'], ['2025-02-03']), ['2025-02-02', '2025-02-03'])
  assert.deepEqual(protectedOverlay(null, null), [])

  const covered = new Set(['2025-02-03', '2025-02-04', '2025-02-05', '2025-02-07'])
  assert.equal(streakEndingAt(covered, '2025-02-05'), 3)
  assert.equal(streakEndingAt(covered, '2025-02-07'), 1)
  assert.equal(streakEndingAt(covered, '2025-02-06'), 0)
  assert.equal(streakEndingAt(covered, 'bad'), 0)
  assert.equal(streakEndingAt(new Set(), '2025-02-05'), 0)

  assert.deepEqual(allowedProtectionDates('2025-02-10'), ['2025-02-09'])
  assert.deepEqual(allowedProtectionDates('2025-02-10', { windowDays: 4 }), [
    '2025-02-09',
    '2025-02-08',
    '2025-02-07'
  ])
  assert.equal(allowedProtectionDates('2025-02-10', { windowDays: 99 }).length, 6)
  assert.equal(allowedProtectionDates('2025-02-10', { windowDays: 1 }).length, 1)

  const usage = [
    { protected_date: '2025-01-11' },
    { protected_date: '2025-01-12' },
    { protectedDate: '2025-02-10' },
    { protected_date: '2025-02-11' },
    { protected_date: 'bad' }
  ]
  // Window is (today - windowDays, today], so the exact boundary is excluded.
  assert.equal(protectionCountInWindow(usage, '2025-02-10'), 2)
  assert.equal(protectionCountInWindow(usage, '2025-02-10', { windowDays: 2 }), 1)
  assert.equal(protectionCountInWindow([], '2025-02-10'), 0)
})

test('validateProtection enforces window, streak, limit and shield rules', () => {
  const today = '2025-02-10'
  const activeDates = ['2025-02-06', '2025-02-07', '2025-02-08']
  const base = { dates: activeDates, date: '2025-02-09', today, rules: DEFAULT_PROTECTION_RULES, ownedShields: 2 }

  const ok = validateProtection(base)
  assert.equal(ok.ok, true)
  assert.equal(ok.reason, '')
  assert.equal(ok.streakBefore, 3)

  assert.equal(validateProtection({ ...base, date: 'bad' }).reason, 'invalid_date')
  assert.equal(validateProtection({ ...base, date: '2025-02-10' }).reason, 'not_past')
  assert.equal(validateProtection({ ...base, date: '2025-02-11' }).reason, 'not_past')
  assert.equal(validateProtection({ ...base, date: '2025-02-05' }).reason, 'outside_window')
  assert.equal(
    validateProtection({ ...base, dates: ['2025-02-08'], date: '2025-02-07', rules: { windowDays: 4 } }).reason,
    'no_active_streak'
  )
  assert.equal(validateProtection({ ...base, dates: [...activeDates, '2025-02-09'] }).reason, 'already_recorded')
  assert.equal(validateProtection({ ...base, protectedDates: ['2025-02-09'] }).reason, 'already_protected')
  assert.equal(validateProtection({ ...base, alreadyProtected: true }).reason, 'already_protected')

  assert.equal(validateProtection({ ...base, dates: ['2025-02-07'] }).reason, 'no_active_streak')
  assert.equal(validateProtection({ ...base, dates: ['2025-02-07', '2025-02-08'] }).reason, 'streak_too_short')
  const short = validateProtection({ ...base, dates: ['2025-02-07', '2025-02-08'] })
  assert.equal(short.streakBefore, 2)
  // A wider window allows protecting an older missed day when the streak is long enough.
  assert.equal(
    validateProtection({
      ...base,
      dates: ['2025-02-05', '2025-02-06', '2025-02-07'],
      date: '2025-02-08',
      rules: { windowDays: 3 }
    }).ok,
    true
  )

  const usage = [
    { protected_date: '2025-01-12' },
    { protected_date: '2025-01-20' },
    { protected_date: '2025-01-28' }
  ]
  assert.equal(validateProtection({ ...base, usage }).reason, 'limit_reached')
  // Three uses in the same window; windowDays does not shrink the rolling usage count.
  assert.equal(validateProtection({ ...base, usage, rules: { windowDays: 4 } }).reason, 'limit_reached')

  assert.equal(validateProtection({ ...base, ownedShields: 0 }).reason, 'no_shields')
  assert.equal(validateProtection({ ...base, ownedShields: 1, rules: { cost: 2 } }).reason, 'no_shields')
  assert.equal(validateProtection({ ...base, ownedShields: 2, rules: { minStreak: 4 } }).reason, 'streak_too_short')
  assert.equal(validateProtection({ ...base, ownedShields: 2, rules: { cost: 2 } }).ok, true)

  // Protected days already in place can anchor the streak for a second missed day.
  const chained = validateProtection({
    ...base,
    dates: ['2025-02-05', '2025-02-06', '2025-02-07'],
    protectedDates: ['2025-02-08'],
    date: '2025-02-09'
  })
  assert.equal(chained.ok, true)
  assert.equal(chained.streakBefore, 4)

  // A long-broken streak cannot be restored because the missed day is outside the window.
  assert.equal(
    validateProtection({
      ...base,
      today: '2025-03-10',
      dates: ['2025-02-01', '2025-02-02', '2025-02-03'],
      date: '2025-02-04',
      rules: { windowDays: 7 }
    }).reason,
    'outside_window'
  )
})

test('findAutoProtectDate picks the most recent eligible missed day', () => {
  const today = '2025-02-10'
  assert.equal(findAutoProtectDate({ dates: ['2025-02-07', '2025-02-08'], today, ownedShields: 2 }), null)
  assert.equal(findAutoProtectDate({ dates: ['2025-02-05', '2025-02-06', '2025-02-07', '2025-02-08'], today, ownedShields: 0 }), null)

  const yesterday = findAutoProtectDate({
    dates: ['2025-02-05', '2025-02-06', '2025-02-07', '2025-02-08'],
    today,
    ownedShields: 1
  })
  assert.equal(yesterday.date, '2025-02-09')
  assert.equal(yesterday.ok, true)
  assert.equal(yesterday.streakBefore, 4)

  // Yesterday has a gap but the day before can still be protected within a wider window.
  const earlier = findAutoProtectDate({
    dates: ['2025-02-04', '2025-02-05', '2025-02-06', '2025-02-07'],
    today,
    rules: { windowDays: 3 },
    ownedShields: 1
  })
  assert.equal(earlier.date, '2025-02-08')
  assert.equal(earlier.ok, true)

  const afterProtection = findAutoProtectDate({
    dates: ['2025-02-04', '2025-02-05', '2025-02-06', '2025-02-07'],
    protectedDates: ['2025-02-09'],
    today,
    rules: { windowDays: 3 },
    ownedShields: 1
  })
  assert.equal(afterProtection.date, '2025-02-08')

  const allProtected = findAutoProtectDate({
    dates: ['2025-02-04', '2025-02-05', '2025-02-06', '2025-02-07'],
    protectedDates: ['2025-02-08', '2025-02-09'],
    today,
    rules: { windowDays: 3 },
    ownedShields: 1
  })
  assert.equal(allProtected, null)
})

test('protectedStreakStats overlays protected days for current and longest streaks', () => {
  assert.deepEqual(protectedStreakStats([], [], '2025-02-10'), {
    current: 0,
    longest: 0,
    totalDays: 0,
    protectedDays: 0
  })

  const withGap = protectedStreakStats(
    ['2025-02-01', '2025-02-02', '2025-02-03'],
    ['2025-01-31', '2025-02-08'],
    '2025-02-08'
  )
  assert.deepEqual(withGap, { current: 1, longest: 4, totalDays: 3, protectedDays: 2 })

  const bridged = protectedStreakStats(
    ['2025-02-04', '2025-02-05', '2025-02-06'],
    ['2025-02-07'],
    '2025-02-08'
  )
  assert.deepEqual(bridged, { current: 4, longest: 4, totalDays: 3, protectedDays: 1 })

  const running = protectedStreakStats(
    ['2025-02-08', '2025-02-09', '2025-02-10'],
    [],
    '2025-02-10'
  )
  assert.deepEqual(running, { current: 3, longest: 3, totalDays: 3, protectedDays: 0 })

  const todayMissing = protectedStreakStats(
    ['2025-02-08', '2025-02-09'],
    ['2025-02-10'],
    '2025-02-10'
  )
  assert.deepEqual(todayMissing, { current: 3, longest: 3, totalDays: 2, protectedDays: 1 })

  // Duplicate dates are ignored when counting real days.
  const duplicates = protectedStreakStats(
    ['2025-02-09', '2025-02-09', '2025-02-10'],
    [],
    '2025-02-10'
  )
  assert.deepEqual(duplicates, { current: 2, longest: 2, totalDays: 2, protectedDays: 0 })
})

test('protection reason labels are human readable', () => {
  for (const reason of [
    'invalid_date', 'not_past', 'outside_window', 'already_recorded', 'already_protected',
    'no_active_streak', 'streak_too_short', 'limit_reached', 'no_shields'
  ]) {
    const label = protectionReasonLabel(reason)
    assert.ok(label.length > 0 && label !== 'This streak cannot be protected right now.', reason)
  }
  assert.equal(protectionReasonLabel('mystery'), 'This streak cannot be protected right now.')
})
