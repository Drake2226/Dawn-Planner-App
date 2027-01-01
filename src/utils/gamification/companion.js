// Virtual companion rules: species, looks, stages, moods and gentle reactions.
// Pure module with no database or Vue imports.

export const COMPANION_XP_BASE = 40

// Stage thresholds: Baby L1-2, Growing L3-4, Grown L5-6, Radiant L7+.
export const COMPANION_STAGES = [
  { id: 'baby', label: 'Baby', minLevel: 1, maxLevel: 2, blurb: 'Small, curious and just getting started.' },
  { id: 'growing', label: 'Growing', minLevel: 3, maxLevel: 4, blurb: 'Finding its feet and cheering you on.' },
  { id: 'grown', label: 'Grown', minLevel: 5, maxLevel: 6, blurb: 'Steady, warm and full of sparkle.' },
  { id: 'radiant', label: 'Radiant', minLevel: 7, maxLevel: Infinity, blurb: 'Glowing with all the care you have shared.' }
]

export const COMPANION_MOODS = [
  { id: 'happy', label: 'Happy', blurb: 'Content and glad to see you.' },
  { id: 'excited', label: 'Excited', blurb: 'Buzzing with bright energy.' },
  { id: 'relaxed', label: 'Relaxed', blurb: 'Soft, calm and cozy.' },
  { id: 'curious', label: 'Curious', blurb: 'Wondering what you will explore next.' },
  { id: 'encouraging', label: 'Encouraging', blurb: 'Cheering for your next small step.' },
  { id: 'resting', label: 'Resting', blurb: 'Quietly recharging with you.' }
]

export const COMPANION_MOOD_IDS = COMPANION_MOODS.map(mood => mood.id)

const CLASSIC_SPROUT = { body: '#a9d8b4', accent: '#6fb087', belly: '#e7f5ea', cheek: '#ffc9c8' }
const CLASSIC_MOCHI = { body: '#f8e9df', accent: '#d8a98e', belly: '#fff7f2', cheek: '#ffc9c8' }
const CLASSIC_PIP = { body: '#f7df8e', accent: '#e3a94c', belly: '#fff3cf', cheek: '#ffc0b5' }

export const COMPANION_SPECIES = [
  {
    id: 'sprout',
    name: 'Sprout',
    tagline: 'A gentle leaf sprite that grows with your habits.',
    variants: [
      { id: 'classic', name: 'Classic', free: true, colors: CLASSIC_SPROUT, itemCode: null },
      { id: 'blush', name: 'Blush', free: false, colors: { body: '#f3bccb', accent: '#d98ba2', belly: '#fde8ee', cheek: '#ffb3bd' }, itemCode: 'variant_sprout_blush' },
      { id: 'golden', name: 'Golden', free: false, colors: { body: '#f2d489', accent: '#d6a53f', belly: '#fcf2d4', cheek: '#ffc6a8' }, itemCode: 'variant_sprout_golden' }
    ]
  },
  {
    id: 'mochi',
    name: 'Mochi',
    tagline: 'A soft round buddy who loves cozy evenings.',
    variants: [
      { id: 'classic', name: 'Classic', free: true, colors: CLASSIC_MOCHI, itemCode: null },
      { id: 'berry', name: 'Berry', free: false, colors: { body: '#f2c6d9', accent: '#d487ab', belly: '#fdebf3', cheek: '#ffb5c8' }, itemCode: 'variant_mochi_berry' },
      { id: 'cocoa', name: 'Cocoa', free: false, colors: { body: '#d9b89f', accent: '#a97d5f', belly: '#f5e8dd', cheek: '#f4b8a8' }, itemCode: 'variant_mochi_cocoa' }
    ]
  },
  {
    id: 'pip',
    name: 'Pip',
    tagline: 'A tiny songbird that celebrates every step.',
    variants: [
      { id: 'classic', name: 'Classic', free: true, colors: CLASSIC_PIP, itemCode: null },
      { id: 'sky', name: 'Sky', free: false, colors: { body: '#b8d8f5', accent: '#7aa7d8', belly: '#eaf4ff', cheek: '#ffc4c4' }, itemCode: 'variant_pip_sky' },
      { id: 'cherry', name: 'Cherry', free: false, colors: { body: '#f5a9a9', accent: '#d86c6c', belly: '#ffe1e1', cheek: '#ffb0b0' }, itemCode: 'variant_pip_cherry' }
    ]
  }
]

export const COMPANION_SPECIES_IDS = COMPANION_SPECIES.map(species => species.id)

export const COMPANION_NAME_MAX = 24

export function getSpecies(speciesId) {
  return COMPANION_SPECIES.find(species => species.id === speciesId) || null
}

export function getVariant(speciesId, variantId) {
  const species = getSpecies(speciesId)
  if (!species) return null
  return species.variants.find(variant => variant.id === variantId) || species.variants[0]
}

export function companionXpForLevel(level, base = COMPANION_XP_BASE) {
  return base * Math.pow(Math.max(1, Math.floor(Number(level) || 1)) - 1, 2)
}

export function companionLevelFromXp(xp, base = COMPANION_XP_BASE) {
  return Math.floor(Math.sqrt(Math.max(0, Number(xp) || 0) / base)) + 1
}

export function companionStageForLevel(level) {
  const safe = Math.max(1, Math.floor(Number(level) || 1))
  return COMPANION_STAGES.find(stage => safe >= stage.minLevel && safe <= stage.maxLevel) || COMPANION_STAGES[COMPANION_STAGES.length - 1]
}

export function companionLevelInfo(xp, base = COMPANION_XP_BASE) {
  const safeXp = Math.max(0, Number(xp) || 0)
  const level = companionLevelFromXp(safeXp, base)
  const currentLevelXp = companionXpForLevel(level, base)
  const nextLevelXp = companionXpForLevel(level + 1, base)
  const span = Math.max(1, nextLevelXp - currentLevelXp)
  const intoLevel = Math.max(0, safeXp - currentLevelXp)
  const stage = companionStageForLevel(level)
  return {
    xp: safeXp,
    level,
    currentLevelXp,
    nextLevelXp,
    xpIntoLevel: intoLevel,
    xpForNextLevel: span,
    xpRemaining: Math.max(0, nextLevelXp - safeXp),
    progressPercent: Math.min(100, Math.round((intoLevel / span) * 100)),
    stage: stage.id,
    stageLabel: stage.label,
    stageBlurb: stage.blurb
  }
}

export function companionStageFromXp(xp) {
  return companionStageForLevel(companionLevelFromXp(xp)).id
}

// Non-punitive reactions only: moods never express disappointment or guilt.
export const REACTION_LINES = {
  task_completed: ['We did a thing! Tiny steps count.', 'One task lighter. Lovely work!', 'You showed up. I am cheering!'],
  habit_completed: ['That habit is getting stronger.', 'A little routine, a little glow.', 'Look at you keeping the rhythm!'],
  journal_saved: ['Thanks for sharing your thoughts.', 'Your reflections are safe with me.', 'A quiet moment to write. Nice.'],
  mood_logged: ['Thanks for checking in with yourself.', 'Noticing feelings is a kind habit.', 'I am here with you either way.'],
  wellness_completed: ['You took care of your body today.', 'A little wellness, a little sparkle.', 'That counts. Your future self says thanks!'],
  goal_milestone: ['Your goal moved closer today!', 'Milestone reached. How exciting!', 'Big dreams, one step at a time.'],
  challenge_completed: ['Daily challenge complete! That was fun.', 'You did the thing! So proud of you.', 'Challenge conquered. Sparkle time!'],
  quest_completed: ['Weekly quest finished! What an adventure.', 'You kept going all week. Wonderful!', 'Quest complete. Let us celebrate gently!'],
  purchase: ['Ooh, something new! Exciting!', 'A little treat to enjoy.', 'New treasure unlocked!'],
  equip: ['Oh, this looks lovely on us!', 'I love dressing up with you.', 'A fresh look for a fresh day!'],
  streak_protected: ['Your streak is safe. Rest is part of the journey.', 'A little shield kept the spark alive.', 'Protected and peaceful. You can continue gently.'],
  book_completed: ['You finished a whole book! Amazing.', 'Stories shared, worlds explored.'],
  return_after_break: ['So glad you are back! No catching up needed.', 'Welcome back. Shall we take one tiny step together?', 'I missed you! Let us start wherever feels right.']
}

export function reactionMoodFor(trigger) {
  switch (trigger) {
    case 'task_completed':
    case 'habit_completed':
    case 'goal_milestone':
      return 'encouraging'
    case 'journal_saved':
    case 'mood_logged':
    case 'book_completed':
      return 'relaxed'
    case 'wellness_completed':
    case 'challenge_completed':
    case 'quest_completed':
    case 'purchase':
    case 'equip':
      return 'excited'
    case 'return_after_break':
      return 'encouraging'
    case 'streak_protected':
      return 'relaxed'
    default:
      return 'happy'
  }
}

export function pickReactionLine(trigger, seed = 0) {
  const lines = REACTION_LINES[trigger] || ['I am happy to be here with you.']
  const index = Math.abs(Math.floor(Number(seed) || 0)) % lines.length
  return lines[index]
}

export function buildReaction(trigger, { seed = 0 } = {}) {
  const mood = reactionMoodFor(trigger)
  return {
    trigger,
    mood: COMPANION_MOOD_IDS.includes(mood) ? mood : 'happy',
    message: pickReactionLine(trigger, seed)
  }
}

export function moodMeta(moodId) {
  return COMPANION_MOODS.find(mood => mood.id === moodId) || COMPANION_MOODS[0]
}

export function validateCompanionSetup({ name, species } = {}) {
  const cleanName = String(name || '').trim().slice(0, COMPANION_NAME_MAX)
  if (!cleanName) throw new Error('Give your companion a name first.')
  if (!COMPANION_SPECIES_IDS.includes(species)) throw new Error('Choose a companion species.')
  return { name: cleanName, species }
}

// Days without interaction that trigger a warm welcome-back reaction.
export const RETURN_AFTER_DAYS = 3

export function daysSince(lastISO, now = new Date()) {
  if (!lastISO) return 0
  const then = new Date(lastISO)
  if (Number.isNaN(then.getTime())) return 0
  return Math.floor(Math.max(0, now.getTime() - then.getTime()) / 86400000)
}

export function isReturnAfterBreak(lastInteractionAt, now = new Date()) {
  return daysSince(lastInteractionAt, now) >= RETURN_AFTER_DAYS
}
