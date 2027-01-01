<template>
  <div class="stack">
    <div v-if="loading && !snapshot" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Opening the Reward Shop…</p>
    </div>

    <ClayCard v-else-if="error" padding="lg">
      <EmptyState
        :icon="CircleAlert"
        title="Could not open the shop"
        :text="error"
        action-label="Try again"
        :show-plus="false"
        @action="load"
      />
    </ClayCard>

    <template v-else-if="snapshot">
      <ClayCard tone="butter" padding="lg" class="wallet-card">
        <span class="wallet-blob" aria-hidden="true"></span>
        <div class="wallet-top">
          <div>
            <p class="eyebrow">Reward Shop</p>
            <h2 class="wallet-points">{{ number(snapshot.points) }} <small>points</small></h2>
            <p class="tiny">Earned {{ number(snapshot.lifetimeEarned) }} all time · {{ number(snapshot.lifetimeSpent) }} spent</p>
          </div>
          <span class="wallet-icon">
            <Gift :size="28" />
          </span>
        </div>
        <div class="wallet-shields">
          <Shield :size="15" />
          <span>{{ snapshot.shields }} Streak {{ snapshot.shields === 1 ? 'Shield' : 'Shields' }} in your bag</span>
        </div>
      </ClayCard>

      <div class="chip-row" role="group" aria-label="Filter rewards">
        <button
          type="button"
          class="chip"
          :class="{ 'chip--active': activeCategory === 'all' }"
          :aria-pressed="activeCategory === 'all'"
          @click="activeCategory = 'all'"
        >
          All
        </button>
        <button
          v-for="category in snapshot.categories"
          :key="category.id"
          type="button"
          class="chip"
          :class="{ 'chip--active': activeCategory === category.id }"
          :aria-pressed="activeCategory === category.id"
          @click="activeCategory = category.id"
        >
          <AppIcon :name="category.icon" :size="13" />
          {{ category.label }}
        </button>
      </div>

      <ClayCard v-if="needsCompanion && visibleCategories.some(cat => cat.id.startsWith('companion_'))" padding="sm" class="companion-note">
        <div class="row-start">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--lavender); color: var(--tone-ink)">
            <Heart :size="15" />
          </span>
          <div class="grow">
            <p class="tiny">Companion looks and accessories can be worn after you adopt a companion.</p>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="$emit('navigate', 'companion')">Adopt</button>
        </div>
      </ClayCard>

      <template v-if="visibleCategories.length">
        <section v-for="category in visibleCategories" :key="category.id" class="stack-sm">
          <div class="category-heading">
            <span class="category-icon" :class="`tone-${category.tone || 'butter'}`" style="color: var(--tone-ink)">
              <AppIcon :name="category.icon" :size="15" />
            </span>
            <p class="section-title">{{ category.label }}</p>
          </div>

          <ClayCard
            v-for="item in category.items"
            :key="item.code"
            padding="md"
            :tone="item.equipped ? 'mint' : ''"
            class="item-card"
          >
            <div class="item-top">
              <span class="item-icon" :class="`tone-${item.tone || 'butter'}`" style="color: var(--tone-ink)">
                <AppIcon :name="item.icon || 'gift'" :size="20" />
              </span>
              <div class="grow">
                <div class="item-title-row">
                  <p class="item-name">{{ item.name }}</p>
                  <span v-if="item.equipped" class="item-status item-status--equipped">Equipped</span>
                  <span v-else-if="item.owned && item.isConsumable" class="item-status item-status--owned">×{{ item.quantity }}</span>
                  <span v-else-if="item.owned" class="item-status item-status--owned">Owned</span>
                </div>
                <p class="item-desc">{{ item.description }}</p>
              </div>
            </div>

            <div class="item-foot">
              <span class="price-pill" :class="{ 'is-short': !item.affordable && !item.owned }">
                <Star :size="12" /> {{ item.price }} pts
              </span>
              <div class="item-actions">
                <template v-if="item.isConsumable">
                  <button
                    type="button"
                    class="btn btn-soft btn-sm"
                    :disabled="busyCode === item.code || !item.affordable"
                    @click="buy(item)"
                  >
                    {{ busyCode === item.code ? 'Buying…' : item.owned ? 'Buy again' : 'Buy' }}
                  </button>
                </template>
                <template v-else-if="item.owned">
                  <button
                    v-if="!item.usable"
                    type="button"
                    class="btn btn-ghost btn-sm"
                    @click="$emit('navigate', 'companion')"
                  >
                    Needs companion
                  </button>
                  <button
                    v-else-if="item.equipped"
                    type="button"
                    class="btn btn-ghost btn-sm"
                    :disabled="busyCode === item.code"
                    @click="unequip(item)"
                  >
                    Unequip
                  </button>
                  <button
                    v-else
                    type="button"
                    class="btn btn-soft btn-sm"
                    :disabled="busyCode === item.code"
                    @click="equip(item)"
                  >
                    Equip
                  </button>
                </template>
                <button
                  v-else
                  type="button"
                  class="btn btn-primary btn-sm"
                  :disabled="busyCode === item.code || !item.affordable"
                  @click="buy(item)"
                >
                  {{ busyCode === item.code ? 'Buying…' : item.affordable ? 'Buy' : 'Not enough' }}
                </button>
              </div>
            </div>
          </ClayCard>
        </section>
      </template>

      <ClayCard v-else padding="lg">
        <EmptyState
          :icon="Gift"
          title="Nothing here yet"
          text="Rewards will appear here as the shop grows."
          :show-plus="false"
        />
      </ClayCard>

      <!-- Purchase history -->
      <ClayCard v-if="snapshot.purchases.length" padding="md" class="stack-sm">
        <div>
          <p class="section-title">Recent purchases</p>
          <p class="tiny">Every purchase is kept in your history.</p>
        </div>
        <div class="purchase-list">
          <div v-for="purchase in snapshot.purchases" :key="purchase.id" class="purchase-row">
            <span class="purchase-dot"><ShoppingBag :size="12" /></span>
            <div class="grow">
              <p class="purchase-name">{{ purchase.item_name }}</p>
              <p class="purchase-date">{{ dateTime(purchase.created_at) }}</p>
            </div>
            <span class="purchase-price">−{{ purchase.price_paid }} pts</span>
          </div>
        </div>
      </ClayCard>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { Gift, Shield, Star, Heart, ShoppingBag, CircleAlert } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AppIcon from 'src/components/AppIcon.vue'
import { useUiStore } from 'src/stores/ui'
import { useFormat } from 'src/composables/useFormat'
import {
  getShopSnapshot,
  purchaseReward,
  equipReward,
  unequipReward
} from 'src/services/RewardShopService'

const props = defineProps({
  active: { type: Boolean, default: false }
})
defineEmits(['navigate'])

const ui = useUiStore()
const { number, dateTime } = useFormat()

const loading = ref(true)
const error = ref('')
const snapshot = ref(null)
const activeCategory = ref('all')
const busyCode = ref('')

const visibleCategories = computed(() => {
  const categories = snapshot.value?.categories || []
  if (activeCategory.value === 'all') return categories
  return categories.filter(category => category.id === activeCategory.value)
})

const needsCompanion = computed(() => !snapshot.value?.companion)

async function buy(item) {
  if (busyCode.value) return
  busyCode.value = item.code
  try {
    await purchaseReward(item.code)
    await load({ silent: true })
  } catch (err) {
    ui.notify(err?.message || 'Could not complete this purchase.', 'error')
  } finally {
    busyCode.value = ''
  }
}

async function equip(item) {
  if (busyCode.value) return
  busyCode.value = item.code
  try {
    await equipReward(item.code)
    await load({ silent: true })
  } catch (err) {
    ui.notify(err?.message || 'Could not equip this reward.', 'error')
  } finally {
    busyCode.value = ''
  }
}

async function unequip(item) {
  if (busyCode.value) return
  busyCode.value = item.code
  try {
    await unequipReward(item.code)
    await load({ silent: true })
  } catch (err) {
    ui.notify(err?.message || 'Could not unequip this reward.', 'error')
  } finally {
    busyCode.value = ''
  }
}

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  error.value = ''
  try {
    snapshot.value = await getShopSnapshot()
    if (activeCategory.value !== 'all' && !snapshot.value.categories.some(cat => cat.id === activeCategory.value)) {
      activeCategory.value = 'all'
    }
  } catch (err) {
    error.value = err?.message || 'Could not open the shop.'
  } finally {
    loading.value = false
  }
}

onMounted(() => { if (props.active) load() })
watch(() => props.active, active => { if (active) load({ silent: Boolean(snapshot.value) }) })
watch(() => ui.tick, () => { if (props.active && !busyCode.value) load({ silent: Boolean(snapshot.value) }) })
</script>

<style scoped>
.wallet-card {
  position: relative;
  overflow: hidden;
}

.wallet-blob {
  position: absolute;
  width: 170px;
  height: 170px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.35);
  top: -70px;
  right: -40px;
  pointer-events: none;
}

.wallet-top {
  position: relative;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.wallet-points {
  font-size: 1.9rem;
  font-weight: 800;
  line-height: 1.05;
  color: var(--tone-ink, #4c3a32);
  margin-top: 2px;
}

.wallet-points small {
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.01em;
}

.wallet-icon {
  width: 52px;
  height: 52px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--tone-ink, #4c3a32);
  flex-shrink: 0;
}

.wallet-shields {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 13px;
  padding: 6px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.55);
  font-size: 0.71rem;
  font-weight: 750;
  color: var(--tone-ink, #4c3a32);
}

.companion-note {
  border: 1.5px dashed rgba(130, 114, 184, 0.4);
}

.category-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 2px 0;
}

.category-icon {
  width: 28px;
  height: 28px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.item-card {
  transition: transform 0.18s ease;
}

.item-top {
  display: flex;
  align-items: flex-start;
  gap: 11px;
}

.item-icon {
  width: 42px;
  height: 42px;
  border-radius: 15px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.item-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.item-name {
  font-size: 0.88rem;
  font-weight: 800;
  color: var(--text, #4c3a32);
  line-height: 1.25;
}

.item-status {
  font-size: 0.6rem;
  font-weight: 800;
  padding: 2px 7px;
  border-radius: 999px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.item-status--equipped {
  background: rgba(111, 156, 123, 0.24);
  color: #3f6b52;
}

.item-status--owned {
  background: rgba(169, 120, 98, 0.16);
  color: var(--clay-strong, #8f614e);
}

.item-desc {
  font-size: 0.73rem;
  font-weight: 600;
  line-height: 1.4;
  color: var(--text-soft, #8a7468);
  margin-top: 2px;
}

.item-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 11px;
  flex-wrap: wrap;
}

.price-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 10px;
  border-radius: 999px;
  background: rgba(255, 232, 168, 0.6);
  color: #7a5a2a;
  font-size: 0.71rem;
  font-weight: 800;
  white-space: nowrap;
}

.price-pill.is-short {
  background: rgba(245, 201, 217, 0.55);
  color: #8a4a63;
}

.item-actions {
  display: flex;
  gap: 6px;
  margin-left: auto;
}

.purchase-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.purchase-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 0;
  border-top: 1px solid rgba(169, 120, 98, 0.1);
}

.purchase-row:first-child {
  border-top: 0;
}

.purchase-dot {
  width: 28px;
  height: 28px;
  border-radius: 10px;
  background: rgba(255, 232, 168, 0.6);
  color: #7a5a2a;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.purchase-name {
  font-size: 0.78rem;
  font-weight: 750;
  color: var(--text, #4c3a32);
}

.purchase-date {
  font-size: 0.64rem;
  font-weight: 600;
  color: var(--text-faint, #a9998f);
}

.purchase-price {
  font-size: 0.72rem;
  font-weight: 800;
  color: #8a4a63;
  white-space: nowrap;
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}
</style>
