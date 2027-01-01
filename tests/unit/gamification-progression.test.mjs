import test from 'node:test'
import assert from 'node:assert/strict'
import {
  XP_REWARDS,
  LEVEL_BASE_XP,
  xpForLevel,
  levelFromXp,
  levelInfo,
  levelsCrossed
} from '../../src/utils/gamification/progression.js'
import {
  localDateOf,
  dayKey,
  dayBounds,
  weekBounds,
  weekKey,
  previousWeekKey,
  isInPeriod,
  daysLeftInWeek,
  isPastPeriod,
  previousDay
} from '../../src/utils/gamification/periods.js'
import {
  ACTIVITY_RULES,
  ACTIVITY_TYPES,
  getActivityRule,
  isValidActivityType,
  isTrackerOnly,
  rewardFor
} from '../../src/utils/gamification/activityRules.js'
import {
  ACCENT_PALETTES,
  COMPANION_SLOTS,
  REWARD_CATEGORIES,
  REWARD_CATALOG,
  getCatalogItem,
  catalogByCategory,
  parseEffectValue,
  resolveEquippedEffects,
  accentPalette
} from '../../src/utils/gamification/catalog.js'
import { CHALLENGE_TEMPLATES } from '../../src/utils/gamification/challengeTemplates.js'
import { QUEST_TEMPLATES } from '../../src/utils/gamification/questTemplates.js'
import { COMPANION_SPECIES } from '../../src/utils/gamification/companion.js'

test('progression level thresholds and XP curve', () => {
  assert.equal(LEVEL_BASE_XP, 50)
  assert.equal(xpForLevel(1), 0)
  assert.equal(xpForLevel(2), 50)
  assert.equal(xpForLevel(3), 200)
  assert.equal(xpForLevel(4), 450)
  assert.equal(xpForLevel(0), 0)
  assert.equal(xpForLevel('abc'), 0)
  assert.equal(xpForLevel(2.9), 50)

  assert.equal(levelFromXp(0), 1)
  assert.equal(levelFromXp(49), 1)
  assert.equal(levelFromXp(50), 2)
  assert.equal(levelFromXp(199), 2)
  assert.equal(levelFromXp(200), 3)
  assert.equal(levelFromXp(450), 4)
  assert.equal(levelFromXp(-100), 1)
  assert.equal(levelFromXp('nope'), 1)
})

test('levelInfo reports progress within the current level', () => {
  assert.deepEqual(levelInfo(0), {
    xp: 0,
    level: 1,
    currentLevelXp: 0,
    nextLevelXp: 50,
    xpIntoLevel: 0,
    xpForNextLevel: 50,
    xpRemaining: 50,
    progressPercent: 0
  })
  assert.deepEqual(levelInfo(50), {
    xp: 50,
    level: 2,
    currentLevelXp: 50,
    nextLevelXp: 200,
    xpIntoLevel: 0,
    xpForNextLevel: 150,
    xpRemaining: 150,
    progressPercent: 0
  })
  const mid = levelInfo(125)
  assert.equal(mid.level, 2)
  assert.equal(mid.xpIntoLevel, 75)
  assert.equal(mid.xpRemaining, 75)
  assert.equal(mid.progressPercent, 50)

  for (const xp of [0, 1, 49, 50, 199, 200, 449, 450, 12345]) {
    const info = levelInfo(xp)
    assert.ok(xpForLevel(info.level) <= xp)
    assert.ok(xp < xpForLevel(info.level + 1))
    assert.ok(info.progressPercent >= 0 && info.progressPercent <= 100)
  }
})

test('levelsCrossed lists newly reached levels only', () => {
  assert.deepEqual(levelsCrossed(0, 0), [])
  assert.deepEqual(levelsCrossed(0, 49), [])
  assert.deepEqual(levelsCrossed(0, 50), [2])
  assert.deepEqual(levelsCrossed(40, 210), [2, 3])
  assert.deepEqual(levelsCrossed(50, 50), [])
  assert.deepEqual(levelsCrossed(450, 500), [])
  assert.deepEqual(levelsCrossed(450, 800), [5])
  // A single large award can cross several levels.
  assert.deepEqual(levelsCrossed(0, 500), [2, 3, 4])
})

test('XP reward configuration is complete and numeric', () => {
  const expected = {
    TASK: 10,
    HABIT: 8,
    JOURNAL: 5,
    TRANSACTION: 2,
    READING_LOG: 5,
    BOOK_FINISHED: 25,
    GOAL_MILESTONE: 10,
    GOAL_COMPLETE: 50,
    MEDITATION: 10,
    BREATHING: 5,
    WATER_GOAL: 10,
    STEPS_GOAL: 10,
    DAILY_BONUS: 25,
    MOOD: 2,
    GRATITUDE: 3,
    WORKOUT: 10,
    SELF_CARE: 5,
    MEAL: 2,
    ROADMAP_STEP: 5,
    GOAL_REVIEW: 5,
    LIFE_AREA: 5,
    FOCUS_SESSION: 5,
    VISION_ITEM: 2
  }
  assert.deepEqual(XP_REWARDS, expected)
  for (const value of Object.values(XP_REWARDS)) assert.ok(Number.isFinite(value) && value > 0)
})

test('local date helpers use local calendar dates', () => {
  assert.equal(localDateOf(new Date(2025, 1, 9, 23, 59, 59)), '2025-02-09')
  assert.equal(localDateOf(new Date(2025, 1, 10, 0, 0, 1)), '2025-02-10')
  assert.equal(localDateOf('2025-02-09'), '2025-02-09')
  assert.equal(localDateOf(''), '')
  assert.equal(localDateOf(null), '')
  assert.equal(localDateOf(undefined), '')
  assert.equal(localDateOf('not-a-date'), '')

  assert.equal(dayKey(new Date(2025, 0, 31, 12)), '2025-01-31')
  assert.deepEqual(dayBounds('2025-02-09'), { start: '2025-02-09', end: '2025-02-09' })
})

test('week bounds respect the configured week start day', () => {
  // Wednesday 2025-01-29
  assert.deepEqual(weekBounds('2025-01-29', 1), { start: '2025-01-27', end: '2025-02-02' })
  assert.deepEqual(weekBounds('2025-01-29', 0), { start: '2025-01-26', end: '2025-02-01' })
  assert.deepEqual(weekBounds('2025-01-29', 3), { start: '2025-01-29', end: '2025-02-04' })
  // Sunday belongs to the Monday week that began six days earlier.
  assert.deepEqual(weekBounds('2025-02-02', 1), { start: '2025-01-27', end: '2025-02-02' })
  assert.deepEqual(weekBounds('2025-02-02', 0), { start: '2025-02-02', end: '2025-02-08' })
  // Default week start is Monday.
  assert.deepEqual(weekBounds('2025-02-05', undefined), { start: '2025-02-03', end: '2025-02-09' })

  assert.equal(weekKey('2025-01-29', 1), '2025-01-27')
  assert.equal(previousWeekKey('2025-01-29', 1), '2025-01-20')
  assert.equal(previousWeekKey('2025-01-29', 0), '2025-01-19')
  assert.equal(daysLeftInWeek('2025-01-27', 1), 6)
  assert.equal(daysLeftInWeek('2025-01-29', 1), 4)
  assert.equal(daysLeftInWeek('2025-02-02', 1), 0)
  assert.equal(daysLeftInWeek('2025-01-29', 0), 3)
})

test('period membership and previous day helpers', () => {
  assert.equal(isInPeriod('2025-02-01', '2025-02-01', '2025-02-07'), true)
  assert.equal(isInPeriod('2025-02-07', '2025-02-01', '2025-02-07'), true)
  assert.equal(isInPeriod('2025-02-08', '2025-02-01', '2025-02-07'), false)
  assert.equal(isInPeriod('bad', '2025-02-01', '2025-02-07'), false)
  assert.equal(isInPeriod('2025-02-03', 'bad', '2025-02-07'), false)

  assert.equal(isPastPeriod('2025-02-01', '2025-02-02'), true)
  assert.equal(isPastPeriod('2025-02-02', '2025-02-02'), false)
  assert.equal(isPastPeriod('2025-02-03', '2025-02-02'), false)
  assert.equal(isPastPeriod('bad', '2025-02-02'), false)

  assert.equal(previousDay('2025-01-01'), '2024-12-31')
  assert.equal(previousDay('2024-03-01'), '2024-02-29')
  assert.equal(previousDay('2025-03-01'), '2025-02-28')
})

test('activity rules contain valid, consistent reward definitions', () => {
  assert.equal(ACTIVITY_TYPES.length, Object.keys(ACTIVITY_RULES).length)
  assert.equal(isValidActivityType('task_completed'), true)
  assert.equal(isValidActivityType('nonexistent'), false)
  assert.equal(getActivityRule('nonexistent'), null)

  assert.deepEqual(rewardFor('task_completed'), { xp: 10, points: 1, companionXp: 5 })
  assert.deepEqual(rewardFor('habit_completed'), { xp: 8, points: 1, companionXp: 4 })
  assert.deepEqual(rewardFor('unknown'), { xp: 0, points: 0, companionXp: 0 })

  assert.equal(isTrackerOnly('priority_task_completed'), true)
  assert.equal(isTrackerOnly('overdue_task_completed'), true)
  assert.equal(isTrackerOnly('task_completed'), false)
  assert.equal(isTrackerOnly('unknown'), false)
  assert.deepEqual(rewardFor('priority_task_completed'), { xp: 0, points: 0, companionXp: 0 })
  assert.deepEqual(rewardFor('overdue_task_completed'), { xp: 0, points: 0, companionXp: 0 })

  for (const [type, rule] of Object.entries(ACTIVITY_RULES)) {
    assert.ok(rule.label, `${type} has a label`)
    assert.ok(rule.category, `${type} has a category`)
    assert.ok(Number.isInteger(rule.xp) && rule.xp >= 0, `${type} xp`)
    assert.ok(Number.isInteger(rule.points) && rule.points >= 0, `${type} points`)
    assert.ok(Number.isInteger(rule.companionXp) && rule.companionXp >= 0, `${type} companionXp`)
    if (rule.trackerOnly) {
      assert.equal(rule.xp, 0, `${type} tracker-only xp`)
      assert.equal(rule.points, 0, `${type} tracker-only points`)
      assert.equal(rule.companionXp, 0, `${type} tracker-only companionXp`)
    }
  }
})

test('challenge and quest templates only reference supported activities and modules', () => {
  const knownModules = new Set([
    'tasks', 'habits', 'journal', 'gratitude', 'wellness', 'workout', 'selfcare',
    'food', 'goals', 'reading', 'finance', 'focus', 'vision', 'life_areas'
  ])
  const challengeIds = new Set()
  for (const template of CHALLENGE_TEMPLATES) {
    assert.ok(!challengeIds.has(template.id), `duplicate challenge ${template.id}`)
    challengeIds.add(template.id)
    assert.ok(template.title && template.description, `${template.id} copy`)
    assert.ok(['easy', 'medium', 'hard'].includes(template.difficulty), `${template.id} difficulty`)
    assert.ok(Number.isInteger(template.target) && template.target >= 1, `${template.id} target`)
    assert.ok(template.xp >= 0 && template.points >= 0 && template.companionXp >= 0, `${template.id} rewards`)
    assert.ok(template.activityTypes.length >= 1, `${template.id} activities`)
    for (const type of template.activityTypes) {
      assert.equal(isValidActivityType(type), true, `${template.id} uses ${type}`)
    }
    for (const module of template.modules || []) {
      assert.ok(knownModules.has(module), `${template.id} uses module ${module}`)
    }
  }

  const questIds = new Set()
  for (const template of QUEST_TEMPLATES) {
    assert.ok(!questIds.has(template.id), `duplicate quest ${template.id}`)
    questIds.add(template.id)
    assert.ok(template.title && template.description, `${template.id} copy`)
    assert.ok(template.xp >= 0 && template.points >= 0 && template.companionXp >= 0, `${template.id} rewards`)
    for (const module of template.modules || []) {
      assert.ok(knownModules.has(module), `${template.id} uses module ${module}`)
    }
    assert.ok(Array.isArray(template.requirements) && template.requirements.length >= 2, `${template.id} requirements`)
    const keys = new Set()
    for (const requirement of template.requirements) {
      assert.ok(!keys.has(requirement.key), `${template.id} duplicate requirement ${requirement.key}`)
      keys.add(requirement.key)
      assert.ok(requirement.label, `${template.id}.${requirement.key} label`)
      assert.ok(['count', 'distinct_days'].includes(requirement.mode), `${template.id}.${requirement.key} mode`)
      assert.ok(Number.isInteger(requirement.target) && requirement.target >= 1, `${template.id}.${requirement.key} target`)
      for (const type of requirement.activityTypes) {
        assert.equal(isValidActivityType(type), true, `${template.id}.${requirement.key} uses ${type}`)
      }
    }
  }
})

test('reward catalog is internally consistent and has unique codes', () => {
  const codes = new Set()
  const categoryIds = new Set(REWARD_CATEGORIES.map(category => category.id))
  const allowedEffectTypes = new Set([
    'accent_palette', 'profile_title', 'badge_frame', 'companion_variant',
    'companion_item', 'companion_background', 'companion_animation', 'streak_shield'
  ])
  assert.equal(getCatalogItem('streak_shield').price, 30)
  assert.equal(getCatalogItem('missing'), null)
  assert.ok(catalogByCategory('consumable').some(entry => entry.code === 'streak_shield'))
  assert.equal(catalogByCategory('missing').length, 0)

  for (const entry of REWARD_CATALOG) {
    assert.ok(!codes.has(entry.code), `duplicate code ${entry.code}`)
    codes.add(entry.code)
    assert.ok(entry.name, `${entry.code} name`)
    assert.ok(entry.description, `${entry.code} description`)
    assert.ok(categoryIds.has(entry.category), `${entry.code} category`)
    assert.ok(allowedEffectTypes.has(entry.effect_type), `${entry.code} effect_type`)
    assert.ok(['permanent', 'consumable'].includes(entry.item_type), `${entry.code} item_type`)
    assert.ok(Number.isInteger(entry.price) && entry.price >= 0, `${entry.code} price`)
    const effect = parseEffectValue(entry)
    assert.equal(typeof effect, 'object')
    assert.ok(Object.keys(effect).length > 0, `${entry.code} effect value`)
    if (entry.item_type === 'consumable') assert.equal(entry.effect_type, 'streak_shield')
  }
  assert.equal(getCatalogItem('streak_shield').item_type, 'consumable')

  // Every purchasable companion variant points at a real catalog entry.
  for (const species of COMPANION_SPECIES) {
    const classic = species.variants.filter(variant => variant.free)
    assert.equal(classic.length, 1)
    assert.equal(classic[0].id, 'classic')
    assert.equal(classic[0].itemCode, null)
    for (const variant of species.variants.filter(v => !v.free)) {
      const entry = getCatalogItem(variant.itemCode)
      assert.ok(entry, `${variant.itemCode} exists in catalog`)
      assert.equal(entry.category, 'companion_variant')
      const effect = parseEffectValue(entry)
      assert.equal(effect.species, species.id)
      assert.equal(effect.variant, variant.id)
    }
  }

  // Accessories target supported companion slots.
  for (const entry of REWARD_CATALOG.filter(row => row.effect_type === 'companion_item')) {
    const effect = parseEffectValue(entry)
    assert.ok(COMPANION_SLOTS.includes(effect.slot), `${entry.code} slot`)
  }
})

test('parseEffectValue handles strings, objects and invalid values', () => {
  assert.deepEqual(parseEffectValue({ effect_value: '{"palette":"rose"}' }), { palette: 'rose' })
  assert.deepEqual(parseEffectValue({ effectValue: '{"title":"Kind"}' }), { title: 'Kind' })
  assert.deepEqual(parseEffectValue({ effect_value: { palette: 'sage' } }), { palette: 'sage' })
  assert.deepEqual(parseEffectValue({ effect_value: 'not json' }), {})
  assert.deepEqual(parseEffectValue({ effect_value: '[]' }), {})
  assert.deepEqual(parseEffectValue({}), {})
  assert.deepEqual(parseEffectValue(null), {})
})

test('resolveEquippedEffects applies equipped customization by effect type', () => {
  const rewardRows = REWARD_CATALOG
  const none = resolveEquippedEffects([], rewardRows)
  assert.deepEqual(none, {
    accentPalette: 'honey',
    title: '',
    badgeFrame: '',
    companionVariant: '',
    companionItems: {},
    companionBackground: '',
    companionAnimation: ''
  })

  const equipped = resolveEquippedEffects([
    { item_code: 'accent_rose', equipped: 0 },
    { item_code: 'accent_sage', equipped: 1 },
    { item_code: 'title_trailblazer', equipped: 1 },
    { item_code: 'frame_blossom', equipped: 1 },
    { item_code: 'hat_beret', equipped: 1 },
    { item_code: 'unknown_item', equipped: 1 }
  ], rewardRows)
  assert.equal(equipped.accentPalette, 'sage')
  assert.equal(equipped.title, 'Trailblazer')
  assert.equal(equipped.badgeFrame, 'blossom')
  assert.equal(equipped.companionVariant, '')
  assert.deepEqual(equipped.companionItems, {})

  assert.equal(accentPalette('rose').name, 'Rose Clay')
  assert.equal(accentPalette('nope').name, ACCENT_PALETTES.honey.name)
  assert.equal(accentPalette(undefined).name, 'Honey')
})
