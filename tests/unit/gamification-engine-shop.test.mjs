import test from 'node:test'
import assert from 'node:assert/strict'
import {
  purchaseItem,
  equipItem,
  unequipItem,
  createCompanion
} from '../../src/services/gamificationEngine.js'
import {
  NOW,
  NOW_ISO,
  createAdapter,
  createTestDb,
  setPoints,
  addInventory,
  equippedEffects,
  all,
  get,
  count
} from './helpers/gamificationTestUtils.mjs'

test('purchaseItem spends points atomically and stacks consumables once per idempotency key', async () => {
  const db = createTestDb({ pointsBalance: 100 })
  const adapter = createAdapter(db)
  await createCompanion(adapter, { name: 'Pip', species: 'pip' }, { now: NOW })

  const first = await purchaseItem(adapter, { itemCode: 'streak_shield', idempotencyKey: 'shield-1' }, { now: NOW })
  assert.equal(first.duplicate, false)
  assert.equal(first.item.code, 'streak_shield')
  assert.equal(first.pointsSpent, 30)
  assert.equal(first.pointsBalance, 70)
  assert.equal(first.quantity, 1)
  assert.equal(first.inventory.item_code, 'streak_shield')
  assert.equal(first.inventory.quantity, 1)
  assert.equal(first.inventory.equipped, 0)
  assert.equal(first.purchase.item_code, 'streak_shield')
  assert.equal(first.purchase.item_name, 'Streak Shield')
  assert.equal(first.purchase.price_paid, 30)
  assert.equal(first.purchase.idempotency_key, 'shield-1')
  assert.equal(first.purchase.created_at, NOW.toISOString())
  assert.equal(first.companionReaction.trigger, 'purchase')
  assert.equal(first.companionReaction.mood, 'excited')

  const progress = get(db, 'SELECT * FROM user_progress WHERE id = 1')
  assert.equal(progress.points_balance, 70)
  assert.equal(progress.lifetime_points_earned, 100)
  assert.equal(progress.lifetime_points_spent, 30)

  const spendRows = all(db, 'SELECT * FROM point_transactions ORDER BY id')
  assert.equal(spendRows.length, 1)
  assert.equal(spendRows[0].kind, 'spend')
  assert.equal(spendRows[0].amount, 30)
  assert.equal(spendRows[0].reference_key, 'pt:purchase:shield-1')
  assert.equal(spendRows[0].source_type, 'purchase')
  assert.equal(spendRows[0].source_id, 'streak_shield')
  assert.equal(spendRows[0].description, 'Purchased Streak Shield')

  const reaction = get(db, 'SELECT * FROM companion_reactions')
  assert.equal(reaction.trigger, 'purchase')
  assert.equal(get(db, 'SELECT mood FROM virtual_companions WHERE id = 1').mood, 'excited')

  // Replaying the same idempotency key never deducts or grants again.
  const replay = await purchaseItem(adapter, { itemCode: 'streak_shield', idempotencyKey: 'shield-1' }, { now: NOW })
  assert.equal(replay.duplicate, true)
  assert.equal(replay.purchase.id, first.purchase.id)
  assert.equal(replay.pointsBalance, 70)
  assert.equal(count(db, 'reward_purchases'), 1)
  assert.equal(count(db, 'point_transactions'), 1)
  assert.equal(get(db, 'SELECT quantity FROM user_reward_inventory WHERE item_code = ?', ['streak_shield']).quantity, 1)
  assert.equal(get(db, 'SELECT points_balance FROM user_progress WHERE id = 1').points_balance, 70)

  // A fresh key buys a second shield and stacks quantity.
  const second = await purchaseItem(adapter, { itemCode: 'streak_shield', idempotencyKey: 'shield-2' }, { now: NOW })
  assert.equal(second.duplicate, false)
  assert.equal(second.pointsSpent, 30)
  assert.equal(second.pointsBalance, 40)
  assert.equal(second.quantity, 2)
  assert.equal(count(db, 'reward_purchases'), 2)
  assert.equal(count(db, 'point_transactions'), 2)
  assert.equal(get(db, 'SELECT points_balance FROM user_progress WHERE id = 1').points_balance, 40)
  assert.equal(get(db, 'SELECT lifetime_points_spent FROM user_progress WHERE id = 1').lifetime_points_spent, 60)
  assert.equal(count(db, 'companion_reactions', 'WHERE trigger = ?', ['purchase']), 2)
  db.close()
})

test('purchaseItem rejects insufficient balance, duplicates and unavailable items without side effects', async () => {
  const db = createTestDb({ pointsBalance: 10 })
  const adapter = createAdapter(db)

  await assert.rejects(
    () => purchaseItem(adapter, { itemCode: 'accent_rose', idempotencyKey: 'too-poor' }, { now: NOW }),
    /Not enough points/
  )
  assert.equal(get(db, 'SELECT points_balance FROM user_progress WHERE id = 1').points_balance, 10)
  assert.equal(get(db, 'SELECT lifetime_points_spent FROM user_progress WHERE id = 1').lifetime_points_spent, 0)
  assert.equal(count(db, 'reward_purchases'), 0)
  assert.equal(count(db, 'user_reward_inventory'), 0)
  assert.equal(count(db, 'point_transactions'), 0)
  assert.equal(count(db, 'companion_reactions'), 0)

  await assert.rejects(() => purchaseItem(adapter, {}, { now: NOW }), /Choose a reward to buy/)
  await assert.rejects(() => purchaseItem(adapter, { itemCode: 'does_not_exist' }, { now: NOW }), /not available/)
  db.prepare("UPDATE reward_items SET is_active = 0 WHERE code = 'accent_sage'").run()
  await assert.rejects(() => purchaseItem(adapter, { itemCode: 'accent_sage' }, { now: NOW }), /not available/)
  db.prepare("UPDATE reward_items SET is_active = 1 WHERE code = 'accent_sage'").run()

  // Permanent purchase with enough points, then duplicate purchases are blocked.
  setPoints(db, 100)
  const bought = await purchaseItem(adapter, { itemCode: 'accent_rose', idempotencyKey: 'rose-1' }, { now: NOW })
  assert.equal(bought.pointsBalance, 55)
  assert.equal(bought.companionReaction, null)
  assert.equal(get(db, 'SELECT points_balance FROM user_progress WHERE id = 1').points_balance, 55)

  const purchasesBefore = count(db, 'reward_purchases')
  const spendsBefore = count(db, 'point_transactions')
  await assert.rejects(
    () => purchaseItem(adapter, { itemCode: 'accent_rose', idempotencyKey: 'rose-2' }, { now: NOW }),
    /already own/
  )
  assert.equal(get(db, 'SELECT points_balance FROM user_progress WHERE id = 1').points_balance, 55)
  assert.equal(count(db, 'reward_purchases'), purchasesBefore)
  assert.equal(count(db, 'point_transactions'), spendsBefore)
  assert.equal(count(db, 'user_reward_inventory'), 1)

  // Deleting the inventory row does not allow repurchasing a permanent reward.
  db.prepare("DELETE FROM user_reward_inventory WHERE item_code = 'accent_rose'").run()
  await assert.rejects(
    () => purchaseItem(adapter, { itemCode: 'accent_rose', idempotencyKey: 'rose-3' }, { now: NOW }),
    /already own/
  )
  assert.equal(get(db, 'SELECT points_balance FROM user_progress WHERE id = 1').points_balance, 55)
  assert.equal(count(db, 'reward_purchases'), purchasesBefore)
  assert.equal(count(db, 'user_reward_inventory'), 0)
  db.close()
})

test('purchaseItem uses the price stored in reward_items and creates a missing progress row', async () => {
  const db = createTestDb({ withProgress: false })
  const adapter = createAdapter(db)
  // No progress row exists: buying with zero points fails safely.
  await assert.rejects(
    () => purchaseItem(adapter, { itemCode: 'accent_rose', idempotencyKey: 'none' }, { now: NOW }),
    /Not enough points/
  )
  // The whole transaction rolled back, including the implicit progress row creation.
  assert.equal(get(db, 'SELECT points_balance FROM user_progress WHERE id = 1'), undefined)
  assert.equal(count(db, 'reward_purchases'), 0)

  db.prepare("UPDATE reward_items SET price = 20 WHERE code = 'title_kind_soul'").run()
  db.prepare(
    `INSERT INTO user_progress
      (id, xp, daily_bonus_date, tasks_completed, habits_completed, journals_written,
       points_balance, lifetime_points_earned, lifetime_points_spent, level, created_at, updated_at)
     VALUES (1, 0, NULL, 0, 0, 0, 25, 25, 0, 1, ?, ?)`
  ).run(NOW_ISO, NOW_ISO)
  const bought = await purchaseItem(adapter, { itemCode: 'title_kind_soul', idempotencyKey: 'title-1' }, { now: NOW })
  assert.equal(bought.pointsSpent, 20)
  assert.equal(bought.pointsBalance, 5)
  assert.equal(bought.purchase.price_paid, 20)
  assert.equal(get(db, 'SELECT points_balance FROM user_progress WHERE id = 1').points_balance, 5)
  db.close()
})

test('equipItem toggles account cosmetics, keeping one equipped per effect type', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)
  addInventory(db, 'accent_rose')
  addInventory(db, 'accent_sage')
  addInventory(db, 'title_kind_soul')
  addInventory(db, 'title_trailblazer')
  addInventory(db, 'frame_gilded')
  addInventory(db, 'frame_blossom')
  addInventory(db, 'streak_shield', 2)

  const rose = await equipItem(adapter, { itemCode: 'accent_rose' }, { now: NOW })
  assert.equal(rose.equipped, true)
  assert.equal(rose.inventory.equipped, 1)
  assert.equal(rose.companion, null)
  assert.equal(rose.reaction, null)
  assert.equal(equippedEffects(db).accentPalette, 'rose')

  const sage = await equipItem(adapter, { itemCode: 'accent_sage' }, { now: NOW })
  assert.equal(sage.inventory.equipped, 1)
  assert.equal(get(db, 'SELECT equipped FROM user_reward_inventory WHERE item_code = ?', ['accent_rose']).equipped, 0)
  assert.equal(equippedEffects(db).accentPalette, 'sage')

  await equipItem(adapter, { itemCode: 'title_kind_soul' }, { now: NOW })
  await equipItem(adapter, { itemCode: 'title_trailblazer' }, { now: NOW })
  assert.equal(get(db, 'SELECT equipped FROM user_reward_inventory WHERE item_code = ?', ['title_kind_soul']).equipped, 0)
  assert.equal(equippedEffects(db).title, 'Trailblazer')

  await equipItem(adapter, { itemCode: 'frame_gilded' }, { now: NOW })
  await equipItem(adapter, { itemCode: 'frame_blossom' }, { now: NOW })
  assert.equal(get(db, 'SELECT equipped FROM user_reward_inventory WHERE item_code = ?', ['frame_gilded']).equipped, 0)
  assert.equal(equippedEffects(db).badgeFrame, 'blossom')

  // Equipping again is idempotent for the same item.
  const again = await equipItem(adapter, { itemCode: 'frame_blossom' }, { now: NOW })
  assert.equal(again.inventory.equipped, 1)

  // Unequipping via the dedicated helper clears the flag and reverts the effect.
  const off = await unequipItem(adapter, { itemCode: 'accent_sage' }, { now: NOW })
  assert.equal(off.equipped, false)
  assert.equal(off.inventory.equipped, 0)
  assert.equal(equippedEffects(db).accentPalette, 'honey')
  assert.equal(equippedEffects(db).title, 'Trailblazer')

  // Unequipping an item that is not equipped keeps other items untouched.
  await unequipItem(adapter, { itemCode: 'accent_rose' }, { now: NOW })
  assert.equal(equippedEffects(db).title, 'Trailblazer')
  assert.equal(equippedEffects(db).accentPalette, 'honey')

  await assert.rejects(() => equipItem(adapter, {}, { now: NOW }), /Choose an item to equip/)
  await assert.rejects(() => equipItem(adapter, { itemCode: 'missing' }, { now: NOW }), /not found/)
  await assert.rejects(
    () => equipItem(adapter, { itemCode: 'streak_shield' }, { now: NOW }),
    /not equipped/
  )
  await assert.rejects(
    () => equipItem(adapter, { itemCode: 'accent_sky' }, { now: NOW }),
    /Buy this reward before equipping/
  )
  // An inventory row with zero quantity is treated as not owned.
  addInventory(db, 'accent_sky', 0)
  await assert.rejects(
    () => equipItem(adapter, { itemCode: 'accent_sky' }, { now: NOW }),
    /Buy this reward before equipping/
  )
  db.close()
})

test('equipItem applies companion variants, accessories, scenes and animations to the companion row', async () => {
  const db = createTestDb()
  const adapter = createAdapter(db)
  for (const code of [
    'variant_sprout_blush', 'variant_mochi_berry', 'hat_beret', 'hat_crown',
    'face_round_glasses', 'scene_meadow', 'anim_bounce'
  ]) addInventory(db, code)

  await assert.rejects(
    () => equipItem(adapter, { itemCode: 'variant_sprout_blush' }, { now: NOW }),
    /Create your companion first/
  )
  await assert.rejects(
    () => equipItem(adapter, { itemCode: 'hat_beret' }, { now: NOW }),
    /Create your companion first/
  )
  await assert.rejects(
    () => equipItem(adapter, { itemCode: 'scene_meadow' }, { now: NOW }),
    /Create your companion first/
  )

  await createCompanion(adapter, { name: 'Sprout', species: 'sprout' }, { now: NOW })
  const blush = await equipItem(adapter, { itemCode: 'variant_sprout_blush' }, { now: NOW })
  assert.equal(blush.companion.variant, 'blush')
  assert.equal(blush.companion.species, 'sprout')
  assert.equal(blush.reaction.trigger, 'equip')
  assert.equal(blush.inventory.equipped, 0)
  assert.equal(count(db, 'companion_reactions', 'WHERE trigger = ?', ['equip']), 1)

  // A variant for another species cannot be equipped.
  await assert.rejects(
    () => equipItem(adapter, { itemCode: 'variant_mochi_berry' }, { now: NOW }),
    /different companion species/
  )
  assert.equal(get(db, 'SELECT variant FROM virtual_companions WHERE id = 1').variant, 'blush')

  // Unequipping a variant returns to classic only when it is the active one.
  const classic = await unequipItem(adapter, { itemCode: 'variant_sprout_blush' }, { now: NOW })
  assert.equal(classic.companion.variant, 'classic')
  assert.equal(classic.reaction, null)
  const noop = await unequipItem(adapter, { itemCode: 'variant_sprout_blush' }, { now: NOW })
  assert.equal(noop.companion, null)
  assert.equal(get(db, 'SELECT variant FROM virtual_companions WHERE id = 1').variant, 'classic')

  // Accessories fill a slot and replace the previous accessory in that slot.
  const beret = await equipItem(adapter, { itemCode: 'hat_beret' }, { now: NOW })
  assert.equal(beret.companion.equipped_hat, 'hat_beret')
  assert.equal(beret.reaction.trigger, 'equip')
  const crown = await equipItem(adapter, { itemCode: 'hat_crown' }, { now: NOW })
  assert.equal(crown.companion.equipped_hat, 'hat_crown')
  const glasses = await equipItem(adapter, { itemCode: 'face_round_glasses' }, { now: NOW })
  assert.equal(glasses.companion.equipped_face, 'face_round_glasses')
  assert.equal(glasses.companion.equipped_hat, 'hat_crown')
  assert.equal(get(db, 'SELECT equipped_hat, equipped_face FROM virtual_companions WHERE id = 1').equipped_face, 'face_round_glasses')

  // Unequipping an accessory that no longer occupies the slot leaves the current one in place.
  const stale = await unequipItem(adapter, { itemCode: 'hat_beret' }, { now: NOW })
  assert.equal(stale.companion, null)
  assert.equal(get(db, 'SELECT equipped_hat FROM virtual_companions WHERE id = 1').equipped_hat, 'hat_crown')
  const cleared = await unequipItem(adapter, { itemCode: 'hat_crown' }, { now: NOW })
  assert.equal(cleared.companion.equipped_hat, null)
  assert.equal(cleared.companion.equipped_face, 'face_round_glasses')

  const scene = await equipItem(adapter, { itemCode: 'scene_meadow' }, { now: NOW })
  assert.equal(scene.companion.equipped_background, 'scene_meadow')
  assert.equal(scene.reaction.trigger, 'equip')
  const sceneOff = await unequipItem(adapter, { itemCode: 'scene_meadow' }, { now: NOW })
  assert.equal(sceneOff.companion.equipped_background, null)
  const anim = await equipItem(adapter, { itemCode: 'anim_bounce' }, { now: NOW })
  assert.equal(anim.companion.equipped_animation, 'anim_bounce')
  assert.equal(anim.reaction.trigger, 'equip')
  const animOff = await unequipItem(adapter, { itemCode: 'anim_bounce' }, { now: NOW })
  assert.equal(animOff.companion.equipped_animation, null)

  const equipReactions = count(db, 'companion_reactions', 'WHERE trigger = ?', ['equip'])
  assert.equal(equipReactions, 6)
  db.close()
})
