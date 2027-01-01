import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { appAdapter } from 'src/database/repositories/gamificationAdapter'
import {
  getProgress,
  listRewardItems,
  listInventory,
  listPurchases
} from 'src/database/repositories/gamificationRepository'
import {
  REWARD_CATEGORIES,
  parseEffectValue,
  accentPalette
} from 'src/utils/gamification/catalog'
import { purchaseItem, equipItem, unequipItem } from 'src/services/gamificationEngine'
import { useGamificationStore } from 'src/stores/gamification'
import { evaluateAchievements } from 'src/services/GamificationService'

function uiRef() {
  return useUiStore(piniaInstance)
}

function categoryMeta(categoryId) {
  return REWARD_CATEGORIES.find(category => category.id === categoryId) || {
    id: categoryId,
    label: categoryId,
    icon: 'gift',
    tone: 'butter'
  }
}

function decorateItem(item, inventoryByCode, points, companion) {
  const effect = parseEffectValue(item)
  const row = inventoryByCode.get(item.code)
  const quantity = Math.max(0, Number(row?.quantity) || 0)
  const owned = quantity > 0
  const category = categoryMeta(item.category)
  let equipped = Boolean(Number(row?.equipped))
  if (companion) {
    if (item.effect_type === 'companion_variant') {
      equipped = companion.species === effect.species && companion.variant === effect.variant
      if (companion.species !== effect.species) {
        // Still owned, just not usable by the current species.
      }
    } else if (item.effect_type === 'companion_item') {
      equipped = companion[`equipped_${effect.slot}`] === item.code
    } else if (item.effect_type === 'companion_background') {
      equipped = companion.equipped_background === item.code
    } else if (item.effect_type === 'companion_animation') {
      equipped = companion.equipped_animation === item.code
    }
  }
  return {
    ...item,
    effect,
    categoryLabel: category.label,
    categoryIcon: category.icon,
    categoryTone: category.tone,
    owned,
    quantity,
    equipped,
    affordable: points >= Number(item.price || 0),
    isConsumable: item.item_type === 'consumable',
    paletteName: item.effect_type === 'accent_palette' ? accentPalette(effect.palette).name : '',
    usable: !item.effect_type.startsWith('companion_') || Boolean(companion) && (
      item.effect_type !== 'companion_variant' || effect.species === companion.species
    )
  }
}

export async function getShopSnapshot() {
  const store = useGamificationStore(piniaInstance)
  await store.refresh()
  const [items, inventory, progress, purchases, companionRows] = await Promise.all([
    listRewardItems({ activeOnly: true }),
    listInventory(),
    getProgress(),
    listPurchases(30),
    appAdapter.query('SELECT * FROM virtual_companions WHERE id = 1')
  ])
  const companion = companionRows[0] || null
  const points = Math.max(0, Number(progress?.points_balance) || 0)
  const inventoryByCode = new Map((inventory || []).map(row => [row.item_code, row]))
  const decorated = (items || []).map(item => decorateItem(item, inventoryByCode, points, companion))
  const categories = REWARD_CATEGORIES
    .map(category => ({
      ...category,
      items: decorated.filter(item => item.category === category.id)
    }))
    .filter(category => category.items.length > 0)
  return {
    points,
    pointsBalance: points,
    lifetimeEarned: Number(progress?.lifetime_points_earned) || 0,
    lifetimeSpent: Number(progress?.lifetime_points_spent) || 0,
    items: decorated,
    categories,
    inventory: inventory || [],
    purchases: purchases || [],
    shields: store.shieldCount,
    companion
  }
}

export async function purchaseReward(itemCode, { idempotencyKey = null } = {}) {
  const key = idempotencyKey || `${itemCode}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`
  const result = await purchaseItem(appAdapter, { itemCode, idempotencyKey: key }, { enabled: true })
  await useGamificationStore(piniaInstance).refresh()
  if (!result.duplicate) {
    uiRef().notify(`${result.item?.name || 'Reward'} unlocked!`, 'success', 3000)
    if (result.companionReaction?.message) uiRef().notify(result.companionReaction.message, 'info', 2600)
    try {
      await evaluateAchievements()
    } catch {
      // achievements are best-effort
    }
    uiRef().bump()
  }
  return result
}

export async function equipReward(itemCode) {
  const result = await equipItem(appAdapter, { itemCode, equip: true }, { enabled: true })
  await useGamificationStore(piniaInstance).refresh()
  uiRef().notify(`${result.item?.name || 'Reward'} equipped`, 'success', 2600)
  if (result.reaction?.message) uiRef().notify(result.reaction.message, 'info', 2600)
  uiRef().bump()
  return result
}

export async function unequipReward(itemCode) {
  const result = await unequipItem(appAdapter, { itemCode }, { enabled: true })
  await useGamificationStore(piniaInstance).refresh()
  uiRef().bump()
  return result
}
