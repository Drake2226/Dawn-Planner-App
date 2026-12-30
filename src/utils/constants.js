export const CLAY_COLORS = [
  '#FFC9B5', // peach
  '#DCD2FF', // lavender
  '#C9EBD9', // mint
  '#C9E1FA', // baby blue
  '#FFE8A8', // butter yellow
  '#F5C9D9', // rose pink
  '#A97862', // clay brown
  '#B8D8F0',
  '#E6CFF2',
  '#F7D9B8'
]

export const HABIT_ICONS = [
  'droplets', 'dumbbell', 'book-open', 'brain', 'heart-pulse', 'sun', 'moon', 'footprints',
  'salad', 'bed', 'pen-line', 'music', 'walk', 'bike', 'pill', 'leaf', 'coffee', 'sparkles',
  'smile', 'shield', 'timer', 'wallet', 'phone-off', 'stretch-horizontal', 'apple', 'glass-water',
  'badminton', 'table-tennis', 'volleyball', 'basketball', 'soccer', 'waves', 'person-standing',
  'weight', 'bow-arrow', 'medal', 'goal'
]

export const GOAL_ICONS = [
  'target', 'trophy', 'rocket', 'heart', 'briefcase', 'graduation-cap', 'piggy-bank', 'plane',
  'home', 'camera', 'music', 'dumbbell', 'book-open', 'palette', 'globe', 'star', 'sprout', 'mountain',
  'medal', 'badminton', 'basketball', 'soccer', 'volleyball'
]

export const GOAL_COLORS = ['#DCD2FF', '#FFC9B5', '#C9EBD9', '#C9E1FA', '#FFE8A8', '#F5C9D9']

export const SOMETHING_COLORS = [
  '#FFC9B5', '#DCD2FF', '#C9EBD9', '#C9E1FA', '#FFE8A8', '#F5C9D9'
]

export const PRIORITIES = [
  { value: 'low', label: 'Low', color: '#C9E1FA' },
  { value: 'medium', label: 'Medium', color: '#FFE8A8' },
  { value: 'high', label: 'High', color: '#FFC9B5' },
  { value: 'urgent', label: 'Urgent', color: '#E27D7D' }
]

export const TASK_STATUSES = [
  { value: 'pending', label: 'Pending' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' }
]

export const TASK_RECURRENCES = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays (Mon–Fri)' },
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' }
]

export const EVENT_RECURRENCES = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' },
  { value: 'yearly', label: 'Every year' }
]

export const EVENT_REMINDERS = [
  { value: 0, label: 'At start time' },
  { value: 5, label: '5 minutes before' },
  { value: 15, label: '15 minutes before' },
  { value: 30, label: '30 minutes before' },
  { value: 60, label: '1 hour before' },
  { value: 1440, label: '1 day before' },
  { value: -1, label: 'No reminder' }
]

export const MOODS = [
  { value: 'happy', label: 'Happy', emoji: '😊', color: '#FFE8A8' },
  { value: 'excited', label: 'Excited', emoji: '🤩', color: '#FFC9B5' },
  { value: 'calm', label: 'Calm', emoji: '😌', color: '#C9EBD9' },
  { value: 'neutral', label: 'Neutral', emoji: '😐', color: '#E3DEE2' },
  { value: 'sad', label: 'Sad', emoji: '😢', color: '#C9E1FA' },
  { value: 'stressed', label: 'Stressed', emoji: '😣', color: '#DCD2FF' },
  { value: 'angry', label: 'Angry', emoji: '😠', color: '#F5C9D9' },
  { value: 'anxious', label: 'Anxious', emoji: '😟', color: '#F3D7B5' }
]

export const MOOD_MAP = Object.fromEntries(MOODS.map(mood => [mood.value, mood]))

export const JOURNAL_PROMPTS = [
  'What made you smile today?',
  'What are three things you are grateful for?',
  'What is one small win from today?',
  'What is taking up space in your mind?',
  'What would make tomorrow feel easier?',
  'Who or what lifted your energy today?',
  'What did you learn about yourself today?',
  'What do you want to remember about this season of your life?'
]

export const JOURNAL_CATEGORIES_FALLBACK = ['Daily', 'Gratitude', 'Reflection', 'Idea', 'Dream']

export const BOOK_SHELVES = ['Fiction', 'Non-fiction', 'Self-growth', 'Business', 'Biography', 'Other', 'Uncategorized']

export const BOOK_STATUSES = [
  { value: 'want_to_read', label: 'Want to read' },
  { value: 'reading', label: 'Reading' },
  { value: 'completed', label: 'Completed' },
  { value: 'paused', label: 'Paused' }
]

export const READING_RECURRENCES = [
  { value: 'none', label: 'One time only' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' }
]

export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export const CURRENCY_CODES = ['PHP', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'SGD', 'INR', 'AED', 'NZD', 'HKD']

export const WATER_CUP_ML = 250
export const STEPS_PER_KM = 1312
export const PAGE_SIZE = 20

export const CYCLE_FLOW_OPTIONS = [
  { value: 'light', label: 'Light' },
  { value: 'medium', label: 'Medium' },
  { value: 'heavy', label: 'Heavy' }
]

export const CYCLE_FLOW_LABELS = {
  none: 'No flow',
  light: 'Light',
  medium: 'Medium',
  heavy: 'Heavy'
}

export const PERIOD_SYMPTOMS = [
  { value: 'cramps', label: 'Cramps' },
  { value: 'headache', label: 'Headache' },
  { value: 'bloating', label: 'Bloating' },
  { value: 'back_pain', label: 'Back pain' },
  { value: 'tender_breasts', label: 'Tender breasts' },
  { value: 'fatigue', label: 'Fatigue' },
  { value: 'mood_swings', label: 'Mood swings' },
  { value: 'acne', label: 'Acne' },
  { value: 'nausea', label: 'Nausea' },
  { value: 'food_cravings', label: 'Food cravings' },
  { value: 'trouble_sleeping', label: 'Trouble sleeping' },
  { value: 'dizziness', label: 'Dizziness' }
]

export const CYCLE_SYMPTOM_MAP = Object.fromEntries(PERIOD_SYMPTOMS.map(item => [item.value, item]))

export const DEFAULT_CYCLE_SETTINGS = {
  cycle_length: 28,
  period_length: 5
}

export const TEXT_SIZE_VALUES = ['small', 'default', 'large', 'xlarge']

export const TEXT_SIZE_OPTIONS = [
  { value: 'small', label: 'Small' },
  { value: 'default', label: 'Default' },
  { value: 'large', label: 'Large' },
  { value: 'xlarge', label: 'XL' }
]

export function normalizeTextSize(value) {
  return TEXT_SIZE_VALUES.includes(value) ? value : 'default'
}
