import { defineStore } from 'pinia'
import { piniaInstance } from 'src/stores'
import { listInventory, listRewardItems } from 'src/database/repositories/gamificationRepository'
import { ACCENT_PALETTES, accentPalette, resolveEquippedEffects } from 'src/utils/gamification/catalog'

const ACCENT_KEYS = ['--clay', '--clay-strong', '--clay-soft', '--on-clay']

function clearAccentOverrides() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  for (const key of ACCENT_KEYS) root.style.removeProperty(key)
  delete root.dataset.accent
}

function applyAccentPalette(paletteId) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (!paletteId || paletteId === 'honey') {
    clearAccentOverrides()
    return
  }
  const palette = accentPalette(paletteId)
  if (!palette || !ACCENT_PALETTES[paletteId]) {
    clearAccentOverrides()
    return
  }
  for (const [key, value] of Object.entries(palette.vars)) {
    root.style.setProperty(key, value)
  }
  root.dataset.accent = paletteId
}

let celebrationSeq = 0

export const useGamificationStore = defineStore('gamification', {
  state: () => ({
    loaded: false,
    equipped: {
      accentPalette: 'honey',
      title: '',
      badgeFrame: ''
    },
    inventory: [],
    rewardItems: [],
    celebrations: []
  }),

  getters: {
    title: state => state.equipped.title,
    badgeFrame: state => state.equipped.badgeFrame,
    accentPalette: state => state.equipped.accentPalette,
    shieldCount: state => {
      const row = state.inventory.find(item => item.item_code === 'streak_shield')
      return Math.max(0, Number(row?.quantity) || 0)
    },
    ownedCodes: state => new Set(state.inventory.filter(item => Number(item.quantity) > 0).map(item => item.item_code)),
    isEquipped: state => code => {
      const row = state.inventory.find(item => item.item_code === code)
      return Boolean(Number(row?.equipped))
    }
  },

  actions: {
    async refresh() {
      try {
        const [inventory, rewardItems] = await Promise.all([listInventory(), listRewardItems({ activeOnly: false })])
        this.inventory = inventory || []
        this.rewardItems = rewardItems || []
        this.equipped = resolveEquippedEffects(this.inventory, this.rewardItems)
        applyAccentPalette(this.equipped.accentPalette)
        this.loaded = true
      } catch (error) {
        console.warn('[Dawn Planner] Gamification store refresh failed:', error)
      }
    },

    applySavedAccent() {
      applyAccentPalette(this.equipped.accentPalette)
    },

    celebrate(entries = []) {
      const list = (Array.isArray(entries) ? entries : [entries]).filter(Boolean)
      if (!list.length) return
      for (const entry of list) {
        celebrationSeq += 1
        this.celebrations.push({
          id: `cel-${Date.now()}-${celebrationSeq}`,
          tone: entry.tone || 'lavender',
          icon: entry.icon || 'sparkles',
          title: entry.title || 'Lovely work!',
          message: entry.message || '',
          xp: Number(entry.xp) || 0,
          points: Number(entry.points) || 0
        })
      }
      if (this.celebrations.length > 3) this.celebrations.splice(0, this.celebrations.length - 3)
    },

    dismissCelebration(id) {
      this.celebrations = this.celebrations.filter(item => item.id !== id)
    }
  }
})

export function useGamificationStoreInstance() {
  return useGamificationStore(piniaInstance)
}
