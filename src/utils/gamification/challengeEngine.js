// Deterministic seeded selection helpers shared by daily challenges and weekly
// quests. Pure module: no database imports.

export function hashString(value) {
  const text = String(value ?? '')
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function mulberry32(seed) {
  let state = seed >>> 0
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function seededShuffle(list, seed) {
  const items = [...(list || [])]
  const random = mulberry32(typeof seed === 'number' ? seed : hashString(seed))
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1))
    const temp = items[index]
    items[index] = items[swap]
    items[swap] = temp
  }
  return items
}

// Returns the ordered full selection for a day so raising the count only adds
// new items after the existing ones instead of reshuffling earlier picks.
export function buildSeededRotation(templates = [], { seedKey = '', difficulties = ['easy', 'medium', 'hard'] } = {}) {
  const buckets = difficulties.length ? difficulties : ['normal']
  const fallbackBucket = buckets[0]
  const groups = new Map()
  for (const difficulty of buckets) {
    groups.set(difficulty, seededShuffle(
      templates.filter(template => {
        const bucket = template.difficulty
        if (bucket && buckets.includes(bucket)) return bucket === difficulty
        // Templates without a difficulty (e.g. weekly quests) share the first bucket.
        return difficulty === fallbackBucket
      }),
      `${seedKey}:${difficulty}`
    ))
  }
  const ordered = []
  const used = new Set()
  let remaining = true
  while (remaining) {
    remaining = false
    for (const difficulty of buckets) {
      const group = groups.get(difficulty) || []
      while (group.length) {
        const candidate = group.shift()
        if (used.has(candidate.id)) continue
        used.add(candidate.id)
        ordered.push(candidate)
        remaining = true
        break
      }
    }
  }
  return ordered
}

export function filterEligibleTemplates(templates = [], enabledModules = []) {
  const enabled = new Set(enabledModules || [])
  return (templates || []).filter(template => {
    const required = template.modules || []
    return required.every(module => enabled.has(module))
  })
}

export function seededIndex(seedKey, length) {
  if (!length) return 0
  return hashString(seedKey) % length
}
