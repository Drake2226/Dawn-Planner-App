// Reward catalog for the Reward Shop. Every entry has a real, implemented
// effect somewhere in the app. Items are seeded into the reward_items table by
// migration v18 and can be re-priced there without touching code paths.

export const ACCENT_PALETTES = {
  honey: {
    name: 'Honey',
    swatch: '#a97862',
    vars: {
      '--clay': '#a97862',
      '--clay-strong': '#8f614e',
      '--clay-soft': '#f1d9cb',
      '--on-clay': '#ffffff'
    }
  },
  rose: {
    name: 'Rose Clay',
    swatch: '#b76e86',
    vars: {
      '--clay': '#b76e86',
      '--clay-strong': '#99536b',
      '--clay-soft': '#f6dbe4',
      '--on-clay': '#ffffff'
    }
  },
  sage: {
    name: 'Sage Garden',
    swatch: '#6f987b',
    vars: {
      '--clay': '#6f987b',
      '--clay-strong': '#557c61',
      '--clay-soft': '#dceee0',
      '--on-clay': '#ffffff'
    }
  },
  sky: {
    name: 'Bluebell Sky',
    swatch: '#6489b5',
    vars: {
      '--clay': '#6489b5',
      '--clay-strong': '#4b6e98',
      '--clay-soft': '#dce8f7',
      '--on-clay': '#ffffff'
    }
  },
  lavender: {
    name: 'Lavender Dusk',
    swatch: '#8272b8',
    vars: {
      '--clay': '#8272b8',
      '--clay-strong': '#68589b',
      '--clay-soft': '#e6e0f7',
      '--on-clay': '#ffffff'
    }
  }
}

export const COMPANION_SLOTS = ['hat', 'face', 'neck', 'back', 'background', 'animation']
export const COMPANION_ACCESSORY_SLOTS = ['hat', 'face', 'neck', 'back']

export const REWARD_CATEGORIES = [
  { id: 'accent_palette', label: 'App Colors', icon: 'palette', tone: 'rose' },
  { id: 'profile_title', label: 'Titles', icon: 'award', tone: 'butter' },
  { id: 'badge_frame', label: 'Badge Frames', icon: 'medal', tone: 'lavender' },
  { id: 'companion_variant', label: 'Companion Looks', icon: 'star', tone: 'mint' },
  { id: 'companion_item', label: 'Companion Accessories', icon: 'sparkles', tone: 'sky' },
  { id: 'companion_background', label: 'Companion Scenes', icon: 'sun', tone: 'peach' },
  { id: 'companion_animation', label: 'Companion Moves', icon: 'music', tone: 'rose' },
  { id: 'consumable', label: 'Helpers', icon: 'shield', tone: 'sky' }
]

function item(entry) {
  return {
    description: '',
    item_type: 'permanent',
    price: 0,
    icon: 'gift',
    tone: 'butter',
    sort_order: 0,
    is_active: 1,
    ...entry,
    effect_value: JSON.stringify(entry.effect_value || {})
  }
}

export const REWARD_CATALOG = [
  // Accent palettes: change the clay accent variables globally.
  item({ code: 'accent_rose', name: 'Rose Clay', description: 'Warm rose accent colors across the app.', category: 'accent_palette', effect_type: 'accent_palette', effect_value: { palette: 'rose' }, price: 45, icon: 'palette', tone: 'rose', sort_order: 10 }),
  item({ code: 'accent_sage', name: 'Sage Garden', description: 'Calm sage green accent colors.', category: 'accent_palette', effect_type: 'accent_palette', effect_value: { palette: 'sage' }, price: 45, icon: 'leaf', tone: 'mint', sort_order: 11 }),
  item({ code: 'accent_sky', name: 'Bluebell Sky', description: 'Soft blue accent colors for a clear mind.', category: 'accent_palette', effect_type: 'accent_palette', effect_value: { palette: 'sky' }, price: 45, icon: 'palette', tone: 'sky', sort_order: 12 }),
  item({ code: 'accent_lavender', name: 'Lavender Dusk', description: 'Dreamy lavender accent colors.', category: 'accent_palette', effect_type: 'accent_palette', effect_value: { palette: 'lavender' }, price: 60, icon: 'moon', tone: 'lavender', sort_order: 13 }),

  // Profile titles shown next to the level in Progress.
  item({ code: 'title_kind_soul', name: 'Kind Soul', description: 'A gentle title for your profile.', category: 'profile_title', effect_type: 'profile_title', effect_value: { title: 'Kind Soul' }, price: 35, icon: 'heart', tone: 'rose', sort_order: 20 }),
  item({ code: 'title_trailblazer', name: 'Trailblazer', description: 'For those who keep moving forward.', category: 'profile_title', effect_type: 'profile_title', effect_value: { title: 'Trailblazer' }, price: 50, icon: 'flag', tone: 'mint', sort_order: 21 }),
  item({ code: 'title_star_collector', name: 'Star Collector', description: 'A bright title for a bright journey.', category: 'profile_title', effect_type: 'profile_title', effect_value: { title: 'Star Collector' }, price: 60, icon: 'star', tone: 'butter', sort_order: 22 }),

  // Badge frames around unlocked and locked achievement cards.
  item({ code: 'frame_gilded', name: 'Gilded Frame', description: 'Give every badge a warm golden frame.', category: 'badge_frame', effect_type: 'badge_frame', effect_value: { frame: 'gilded' }, price: 45, icon: 'medal', tone: 'butter', sort_order: 30 }),
  item({ code: 'frame_blossom', name: 'Blossom Frame', description: 'A soft floral frame for your badges.', category: 'badge_frame', effect_type: 'badge_frame', effect_value: { frame: 'blossom' }, price: 45, icon: 'sprout', tone: 'rose', sort_order: 31 }),

  // Companion looks (variants per species, classic is free).
  item({ code: 'variant_sprout_blush', name: 'Blush Sprout', description: 'A rosy new look for your Sprout.', category: 'companion_variant', effect_type: 'companion_variant', effect_value: { species: 'sprout', variant: 'blush' }, price: 55, icon: 'sprout', tone: 'rose', sort_order: 40 }),
  item({ code: 'variant_sprout_golden', name: 'Golden Sprout', description: 'A sunlit look for your Sprout.', category: 'companion_variant', effect_type: 'companion_variant', effect_value: { species: 'sprout', variant: 'golden' }, price: 70, icon: 'sprout', tone: 'butter', sort_order: 41 }),
  item({ code: 'variant_mochi_berry', name: 'Berry Mochi', description: 'A sweet berry look for your Mochi.', category: 'companion_variant', effect_type: 'companion_variant', effect_value: { species: 'mochi', variant: 'berry' }, price: 55, icon: 'heart', tone: 'rose', sort_order: 42 }),
  item({ code: 'variant_mochi_cocoa', name: 'Cocoa Mochi', description: 'A cozy cocoa look for your Mochi.', category: 'companion_variant', effect_type: 'companion_variant', effect_value: { species: 'mochi', variant: 'cocoa' }, price: 70, icon: 'coffee', tone: 'peach', sort_order: 43 }),
  item({ code: 'variant_pip_sky', name: 'Sky Pip', description: 'A breezy blue look for your Pip.', category: 'companion_variant', effect_type: 'companion_variant', effect_value: { species: 'pip', variant: 'sky' }, price: 55, icon: 'star', tone: 'sky', sort_order: 44 }),
  item({ code: 'variant_pip_cherry', name: 'Cherry Pip', description: 'A cheerful cherry look for your Pip.', category: 'companion_variant', effect_type: 'companion_variant', effect_value: { species: 'pip', variant: 'cherry' }, price: 70, icon: 'heart', tone: 'rose', sort_order: 45 }),

  // Companion accessories (one equipped per slot).
  item({ code: 'hat_beret', name: 'Little Beret', description: 'A soft beret for your companion.', category: 'companion_item', effect_type: 'companion_item', effect_value: { slot: 'hat', style: 'beret' }, price: 40, icon: 'crown', tone: 'rose', sort_order: 50 }),
  item({ code: 'hat_crown', name: 'Tiny Crown', description: 'A tiny crown for a treasured friend.', category: 'companion_item', effect_type: 'companion_item', effect_value: { slot: 'hat', style: 'crown' }, price: 75, icon: 'crown', tone: 'butter', sort_order: 51 }),
  item({ code: 'hat_leafcap', name: 'Leaf Cap', description: 'A little leaf cap for outdoor days.', category: 'companion_item', effect_type: 'companion_item', effect_value: { slot: 'hat', style: 'leafcap' }, price: 40, icon: 'leaf', tone: 'mint', sort_order: 52 }),
  item({ code: 'face_round_glasses', name: 'Round Glasses', description: 'Clever round glasses.', category: 'companion_item', effect_type: 'companion_item', effect_value: { slot: 'face', style: 'glasses' }, price: 40, icon: 'search', tone: 'sky', sort_order: 60 }),
  item({ code: 'face_star_eyes', name: 'Star Eyes', description: 'Sparkly star-shaped eyes.', category: 'companion_item', effect_type: 'companion_item', effect_value: { slot: 'face', style: 'star-eyes' }, price: 65, icon: 'star', tone: 'butter', sort_order: 61 }),
  item({ code: 'neck_scarf', name: 'Cozy Scarf', description: 'A warm scarf for chilly mornings.', category: 'companion_item', effect_type: 'companion_item', effect_value: { slot: 'neck', style: 'scarf' }, price: 45, icon: 'heart', tone: 'peach', sort_order: 70 }),
  item({ code: 'neck_bell', name: 'Bell Collar', description: 'A collar with a jingly golden bell.', category: 'companion_item', effect_type: 'companion_item', effect_value: { slot: 'neck', style: 'bell' }, price: 40, icon: 'bell', tone: 'butter', sort_order: 71 }),
  item({ code: 'back_leaf_cape', name: 'Leaf Cape', description: 'A tiny cape made of two leaves.', category: 'companion_item', effect_type: 'companion_item', effect_value: { slot: 'back', style: 'leaf-cape' }, price: 65, icon: 'leaf', tone: 'mint', sort_order: 80 }),
  item({ code: 'back_tiny_wings', name: 'Tiny Wings', description: 'Soft little wings for daydreaming.', category: 'companion_item', effect_type: 'companion_item', effect_value: { slot: 'back', style: 'wings' }, price: 75, icon: 'feather', tone: 'lavender', sort_order: 81 }),

  // Companion scene backgrounds.
  item({ code: 'scene_meadow', name: 'Meadow Scene', description: 'A sunny pastel meadow for your companion.', category: 'companion_background', effect_type: 'companion_background', effect_value: { scene: 'meadow' }, price: 45, icon: 'sun', tone: 'mint', sort_order: 90 }),
  item({ code: 'scene_night', name: 'Starry Night', description: 'A quiet starry sky backdrop.', category: 'companion_background', effect_type: 'companion_background', effect_value: { scene: 'night' }, price: 55, icon: 'moon', tone: 'lavender', sort_order: 91 }),
  item({ code: 'scene_sunrise', name: 'Sunrise Glow', description: 'A warm sunrise backdrop.', category: 'companion_background', effect_type: 'companion_background', effect_value: { scene: 'sunrise' }, price: 55, icon: 'sun', tone: 'peach', sort_order: 92 }),

  // Companion idle animations.
  item({ code: 'anim_bounce', name: 'Happy Bounce', description: 'Your companion gently bounces when idle.', category: 'companion_animation', effect_type: 'companion_animation', effect_value: { animation: 'bounce' }, price: 35, icon: 'music', tone: 'mint', sort_order: 100 }),
  item({ code: 'anim_float', name: 'Soft Float', description: 'Your companion floats gently in place.', category: 'companion_animation', effect_type: 'companion_animation', effect_value: { animation: 'float' }, price: 35, icon: 'feather', tone: 'sky', sort_order: 101 }),
  item({ code: 'anim_twinkle', name: 'Twinkle', description: 'A gentle sparkle animation.', category: 'companion_animation', effect_type: 'companion_animation', effect_value: { animation: 'twinkle' }, price: 45, icon: 'sparkles', tone: 'lavender', sort_order: 102 }),

  // Consumables.
  item({ code: 'streak_shield', name: 'Streak Shield', description: 'Protect one missed day and keep a streak going.', category: 'consumable', item_type: 'consumable', effect_type: 'streak_shield', effect_value: { shields: 1 }, price: 30, icon: 'shield', tone: 'sky', sort_order: 110 })
]

export function getCatalogItem(code) {
  return REWARD_CATALOG.find(entry => entry.code === code) || null
}

export function catalogByCategory(category) {
  return REWARD_CATALOG.filter(entry => entry.category === category)
}

export function parseEffectValue(row) {
  if (!row) return {}
  const value = row.effect_value ?? row.effectValue
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
  try {
    const parsed = JSON.parse(value || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

// Resolves the active equipped customization into plain values the UI can use.
export function resolveEquippedEffects(inventoryRows = [], rewardRows = []) {
  const catalogByCode = new Map(rewardRows.map(row => [row.code, row]))
  const effects = {
    accentPalette: 'honey',
    title: '',
    badgeFrame: '',
    companionVariant: '',
    companionItems: {},
    companionBackground: '',
    companionAnimation: ''
  }
  for (const row of inventoryRows) {
    if (!Number(row.equipped)) continue
    const reward = catalogByCode.get(row.item_code)
    if (!reward) continue
    const value = parseEffectValue(reward)
    switch (reward.effect_type) {
      case 'accent_palette':
        if (value.palette && ACCENT_PALETTES[value.palette]) effects.accentPalette = value.palette
        break
      case 'profile_title':
        effects.title = value.title || reward.name
        break
      case 'badge_frame':
        effects.badgeFrame = value.frame || ''
        break
      default:
        break
    }
  }
  return effects
}

export function accentPalette(paletteId) {
  return ACCENT_PALETTES[paletteId] || ACCENT_PALETTES.honey
}
