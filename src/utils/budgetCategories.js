// The eight expense categories Dawn Planner seeds in `categories` (type = finance_expense).
// Order matches the existing seed data; names must never be renamed.

export const EXPENSE_CATEGORY_META = [
  {
    key: 'Food',
    essential: true,
    color: '#FFC9B5',
    icon: 'utensils',
    description: 'Groceries, wet market, dining, delivery and snacks.'
  },
  {
    key: 'Transport',
    essential: true,
    color: '#C9E1FA',
    icon: 'bus',
    description: 'Fuel, fares, parking, tolls and vehicle upkeep.'
  },
  {
    key: 'Bills',
    essential: true,
    color: '#FFE8A8',
    icon: 'receipt',
    description: 'Electricity, water, internet, rent and subscriptions.'
  },
  {
    key: 'Shopping',
    essential: false,
    color: '#F5C9D9',
    icon: 'shopping-bag',
    description: 'Clothing, electronics, appliances and household goods.'
  },
  {
    key: 'Health',
    essential: true,
    color: '#C9EBD9',
    icon: 'heart-pulse',
    description: 'Medicines, consultations, labs and insurance.'
  },
  {
    key: 'Fun',
    essential: false,
    color: '#DCD2FF',
    icon: 'party-popper',
    description: 'Events, hobbies, games and entertainment.'
  },
  {
    key: 'Education',
    essential: true,
    color: '#B8D8F0',
    icon: 'book-open',
    description: 'Tuition, school fees, books, supplies and training.'
  },
  {
    key: 'Other',
    essential: false,
    color: '#D8D3D6',
    icon: 'more-horizontal',
    description: 'Anything that does not fit the other seven categories.'
  }
]

export const EXPENSE_CATEGORIES = EXPENSE_CATEGORY_META.map(item => item.key)

export const ESSENTIAL_CATEGORIES = EXPENSE_CATEGORY_META.filter(item => item.essential).map(item => item.key)

export const DISCRETIONARY_CATEGORIES = EXPENSE_CATEGORY_META.filter(item => !item.essential).map(item => item.key)

export const CATEGORY_META_MAP = Object.fromEntries(EXPENSE_CATEGORY_META.map(item => [item.key, item]))

export function categoryMeta(name) {
  return CATEGORY_META_MAP[name] || {
    key: name || 'Other',
    essential: false,
    color: '#D8D3D6',
    icon: 'more-horizontal',
    description: 'Custom category.'
  }
}
