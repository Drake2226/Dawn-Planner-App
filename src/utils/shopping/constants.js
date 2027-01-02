// Shared constants for AI Shopping Intelligence. Pure module.

export const ESTABLISHMENT_KEYS = ['puregold', 'robinsons_supermarket', 'sm_supermarket', 'other_grocery']

export const ESTABLISHMENT_META = {
  puregold: { key: 'puregold', label: 'Puregold', color: '#FFC9B5' },
  robinsons_supermarket: { key: 'robinsons_supermarket', label: 'Robinsons Supermarket', color: '#C9E1FA' },
  sm_supermarket: { key: 'sm_supermarket', label: 'SM Supermarket', color: '#C9EBD9' },
  other_grocery: { key: 'other_grocery', label: 'Other Grocery Stores', color: '#FFE8A8' }
}

export const PRICE_STATUS_META = {
  live: { key: 'live', label: 'Live retailer price', tone: 'mint', verified: true, selectable: true },
  recently_verified: { key: 'recently_verified', label: 'Recently verified', tone: 'mint', verified: true, selectable: true },
  community_verified: { key: 'community_verified', label: 'Community verified', tone: 'sky', verified: true, selectable: true },
  historical: { key: 'historical', label: 'Historical', tone: 'butter', verified: false, selectable: true },
  reference_estimate: { key: 'reference_estimate', label: 'Reference estimate', tone: 'lavender', verified: false, selectable: true },
  unverified: { key: 'unverified', label: 'Unverified', tone: 'peach', verified: false, selectable: true },
  expired: { key: 'expired', label: 'Expired', tone: 'muted', verified: false, selectable: false },
  unavailable: { key: 'unavailable', label: 'Unavailable', tone: 'muted', verified: false, selectable: false }
}

export const VERIFICATION_STATUSES = Object.keys(PRICE_STATUS_META)

export const PRICE_SOURCE_INFO = {
  puregold: { key: 'puregold', label: 'Puregold', type: 'retailer', branchPricing: true, configured: false },
  robinsons_supermarket: { key: 'robinsons_supermarket', label: 'Robinsons Supermarket', type: 'retailer', branchPricing: true, configured: false },
  sm_supermarket: { key: 'sm_supermarket', label: 'SM Supermarket', type: 'retailer', branchPricing: true, configured: false },
  independent_grocery: { key: 'independent_grocery', label: 'Independent grocery / partner', type: 'retailer', branchPricing: true, configured: false },
  open_prices: { key: 'open_prices', label: 'Open Prices (Open Food Facts)', type: 'crowdsourced', branchPricing: false, configured: true },
  open_food_facts: { key: 'open_food_facts', label: 'Open Food Facts', type: 'catalog', branchPricing: false, configured: true },
  community: { key: 'community', label: 'Dawn community submission', type: 'community', branchPricing: true, configured: true },
  manual: { key: 'manual', label: 'Manual price entry', type: 'manual', branchPricing: true, configured: true },
  da_reference: { key: 'da_reference', label: 'DA Price Monitoring (reference)', type: 'reference', branchPricing: false, configured: false },
  dti_reference: { key: 'dti_reference', label: 'DTI e-Presyo (reference)', type: 'reference', branchPricing: false, configured: false },
  psa_openstat: { key: 'psa_openstat', label: 'PSA OpenSTAT (reference)', type: 'reference', branchPricing: false, configured: false }
}

export const STRATEGY_META = {
  single_store: { key: 'single_store', label: 'Single-store basket', desc: 'Cheapest complete basket from one selected establishment.' },
  cheapest_individual: { key: 'cheapest_individual', label: 'Cheapest per item', desc: 'Lowest comparable price for each item across selected establishments.' },
  multi_store: { key: 'multi_store', label: 'Multi-store trip', desc: 'Combine stores when savings outweigh the extra trip cost.' },
  preferred_store: { key: 'preferred_store', label: 'Preferred store', desc: 'Prioritize your preferred establishment.' },
  budget_constrained: { key: 'budget_constrained', label: 'Budget-first basket', desc: 'Choose the lowest-cost practical basket that fits your budget.' }
}

export const SHOPPING_CATEGORY_KEYWORDS = {
  food_groceries: ['grocery', 'groceries', 'food', 'meal', 'meals', 'cook', 'cooking', 'rice', 'chicken', 'pork', 'beef', 'fish', 'egg', 'eggs', 'vegetable', 'vegetables', 'fruit', 'fruits', 'milk', 'oil', 'canned', 'sardines', 'noodles', 'bread', 'coffee', 'snack', 'ingredient', 'ingredients'],
  clothing_fashion: ['clothes', 'clothing', 'shirt', 'shirts', 'pants', 'jeans', 'shorts', 'dress', 'shoes', 'sandals', 'sneakers', 'bag', 'backpack', 'workwear', 'uniform', 'fashion'],
  electronics_gadgets: ['keyboard', 'mouse', 'headphones', 'headphone', 'headphones', 'earphones', 'earbuds', 'laptop', 'smartphone', 'phone', 'tablet', 'monitor', 'charger', 'power bank', 'powerbank', 'usb', 'ssd', 'storage', 'gadget', 'electronics', 'printer'],
  household_home: ['cleaning', 'cleaner', 'detergent', 'soap', 'laundry', 'tissue', 'furniture', 'kitchen', 'appliance', 'fan', 'kettle', 'storage', 'bathroom', 'lighting', 'home', 'apartment', 'household'],
  personal_care: ['skincare', 'shampoo', 'conditioner', 'toothpaste', 'toothbrush', 'deodorant', 'deodorant', 'lotion', 'hygiene', 'toiletries', 'grooming', 'razor', 'personal care'],
  school_office: ['notebook', 'pens', 'pen', 'paper', 'bond paper', 'printer', 'school', 'office', 'folder', 'pencil', 'ballpen', 'envelope', 'school bag'],
  health_wellness: ['vitamins', 'vitamin', 'medicine', 'paracetamol', 'first aid', 'bandage', 'wellness', 'health essentials', 'thermometer', 'alcohol', 'face mask'],
  other: []
}

export const TRIP_TRANSPORT_DEFAULT_MINOR = 0
