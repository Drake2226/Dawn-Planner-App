import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { appAdapter } from 'src/database/repositories/gamificationAdapter'
import {
  getCompanion,
  listCompanionEvents,
  listCompanionReactions,
  listInventory,
  listRewardItems
} from 'src/database/repositories/gamificationRepository'
import {
  COMPANION_SPECIES,
  getSpecies,
  getVariant,
  companionLevelInfo,
  companionStageForLevel,
  moodMeta,
  RETURN_AFTER_DAYS
} from 'src/utils/gamification/companion'
import { parseEffectValue, REWARD_CATALOG } from 'src/utils/gamification/catalog'
import { createCompanion as engineCreateCompanion, renameCompanion as engineRenameCompanion } from 'src/services/gamificationEngine'
import { refreshGamification } from 'src/services/GamificationService'
import { equipReward, unequipReward } from 'src/services/RewardShopService'

function uiRef() {
  return useUiStore(piniaInstance)
}

const SLOT_LABELS = {
  hat: 'Hat',
  face: 'Face',
  neck: 'Neck',
  back: 'Back',
  background: 'Scene',
  animation: 'Move'
}

export async function getCompanionSnapshot({ refresh = true } = {}) {
  if (refresh) await refreshGamification({ silent: true })
  const companion = await getCompanion()
  if (!companion) {
    return {
      exists: false,
      speciesOptions: COMPANION_SPECIES.map(species => ({
        id: species.id,
        name: species.name,
        tagline: species.tagline,
        classic: species.variants.find(variant => variant.free)
      })),
      returnAfterDays: RETURN_AFTER_DAYS
    }
  }
  const [events, reactions, inventory, rewardItems] = await Promise.all([
    listCompanionEvents(20),
    listCompanionReactions(12),
    listInventory(),
    listRewardItems({ activeOnly: false })
  ])
  const levelInfo = companionLevelInfo(companion.xp)
  const speciesData = getSpecies(companion.species) || COMPANION_SPECIES[0]
  const variantData = getVariant(companion.species, companion.variant) || speciesData.variants[0]
  const stageData = companionStageForLevel(levelInfo.level)
  const mood = moodMeta(companion.mood)
  const ownedCodes = new Set((inventory || []).filter(row => Number(row.quantity) > 0).map(row => row.item_code))
  const rewardByCode = new Map((rewardItems || []).map(item => [item.code, item]))
  const catalogByCode = new Map(REWARD_CATALOG.map(item => [item.code, item]))

  const equipped = {}
  for (const slot of Object.keys(SLOT_LABELS)) {
    const value = slot === 'background'
      ? companion.equipped_background
      : slot === 'animation'
        ? companion.equipped_animation
        : companion[`equipped_${slot}`]
    const item = value ? (rewardByCode.get(value) || catalogByCode.get(value)) : null
    equipped[slot] = value
      ? {
          code: value,
          name: item?.name || value,
          icon: item?.icon || 'gift',
          effect: item ? (item.effect && typeof item.effect === 'object' ? item.effect : parseEffectValue(item)) : {},
          label: SLOT_LABELS[slot]
        }
      : null
  }

  const variantOptions = (speciesData.variants || []).map(variant => ({
    ...variant,
    owned: variant.free || (variant.itemCode ? ownedCodes.has(variant.itemCode) : false),
    equipped: companion.variant === variant.id
  }))

  const accessoryOptions = (rewardItems || [])
    .filter(item => ['companion_item', 'companion_background', 'companion_animation'].includes(item.effect_type))
    .map(item => ({
      code: item.code,
      name: item.name,
      description: item.description,
      category: item.category,
      icon: item.icon,
      tone: item.tone,
      price: item.price,
      owned: ownedCodes.has(item.code),
      effect: parseEffectValue(item)
    }))
    .filter(item => item.owned)

  return {
    exists: true,
    companion: {
      ...companion,
      speciesData,
      variantData,
      colors: variantData?.colors || speciesData.variants[0].colors,
      levelInfo,
      stageData,
      moodData: mood
    },
    equipped,
    variantOptions,
    accessoryOptions,
    events: events || [],
    reactions: reactions || [],
    shields: Number((inventory || []).find(row => row.item_code === 'streak_shield')?.quantity) || 0,
    returnAfterDays: RETURN_AFTER_DAYS
  }
}

export async function createCompanion({ name, species }) {
  const companion = await engineCreateCompanion(appAdapter, { name, species }, { enabled: true })
  uiRef().notify(`${companion.name} is here! Say hello to your new companion.`, 'success', 3200)
  uiRef().bump()
  return companion
}

export async function renameCompanion(name) {
  const companion = await engineRenameCompanion(appAdapter, { name }, { enabled: true })
  uiRef().notify('Companion name updated', 'success', 2400)
  uiRef().bump()
  return companion
}

export async function equipCompanionItem(itemCode) {
  return equipReward(itemCode)
}

export async function unequipCompanionItem(itemCode) {
  return unequipReward(itemCode)
}

export { SLOT_LABELS }
