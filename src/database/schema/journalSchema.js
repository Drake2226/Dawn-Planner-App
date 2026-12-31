// Batch 3 journaling schema. These tables extend the existing journal_entries
// and mood_logs tables; they never replace or duplicate them.

export const JOURNAL_TABLE_NAMES = [
  'mood_settings',
  'journal_attachments',
  'journal_prompts',
  'guided_journal_sessions',
  'guided_journal_responses',
  'gratitude_categories',
  'gratitude_entries'
]

export const JOURNAL_BATCH3_ALTERS = [
  { table: 'journal_entries', column: 'entry_type', definition: "TEXT NOT NULL DEFAULT 'text'" },
  { table: 'journal_entries', column: 'mood_intensity', definition: 'INTEGER' },
  { table: 'journal_entries', column: 'location', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'mood_logs', column: 'intensity', definition: 'INTEGER' }
]

export const JOURNAL_BATCH3_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS mood_settings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mood_key TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '🙂',
    color TEXT NOT NULL DEFAULT '#E3DEE2',
    score REAL NOT NULL DEFAULT 0,
    sentiment TEXT NOT NULL DEFAULT 'neutral' CHECK (sentiment IN ('positive','neutral','negative')),
    is_custom INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS journal_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
    attachment_type TEXT NOT NULL CHECK (attachment_type IN ('photo','audio')),
    file_path TEXT NOT NULL,
    thumb_path TEXT NOT NULL DEFAULT '',
    mime_type TEXT NOT NULL DEFAULT '',
    file_size INTEGER NOT NULL DEFAULT 0,
    duration_seconds REAL NOT NULL DEFAULT 0,
    original_name TEXT NOT NULL DEFAULT '',
    metadata TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS journal_prompts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    prompt_text TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(category, prompt_text)
  )`,
  `CREATE TABLE IF NOT EXISTS guided_journal_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Self-Reflection',
    session_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','completed')),
    journal_entry_id INTEGER REFERENCES journal_entries(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS guided_journal_responses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES guided_journal_sessions(id) ON DELETE CASCADE,
    prompt_id INTEGER REFERENCES journal_prompts(id) ON DELETE SET NULL,
    question_text TEXT NOT NULL,
    response_text TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS gratitude_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL DEFAULT '#FFE8A8',
    icon TEXT NOT NULL DEFAULT 'heart',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS gratitude_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
    gratitude_text TEXT NOT NULL,
    category_id INTEGER REFERENCES gratitude_categories(id) ON DELETE SET NULL,
    entry_date TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`
]

export const JOURNAL_BATCH3_INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS idx_journal_entries_type ON journal_entries(entry_type, entry_date)`,
  `CREATE INDEX IF NOT EXISTS idx_journal_attachments_entry ON journal_attachments(journal_entry_id)`,
  `CREATE INDEX IF NOT EXISTS idx_journal_attachments_type ON journal_attachments(attachment_type, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_journal_prompts_category ON journal_prompts(category, is_active)`,
  `CREATE INDEX IF NOT EXISTS idx_guided_sessions_status ON guided_journal_sessions(status, session_date)`,
  `CREATE INDEX IF NOT EXISTS idx_guided_responses_session ON guided_journal_responses(session_id, position)`,
  `CREATE INDEX IF NOT EXISTS idx_gratitude_entries_date ON gratitude_entries(entry_date)`,
  `CREATE INDEX IF NOT EXISTS idx_gratitude_entries_journal ON gratitude_entries(journal_entry_id)`,
  `CREATE INDEX IF NOT EXISTS idx_gratitude_entries_category ON gratitude_entries(category_id)`
]

// Existing eight moods keep their keys so saved mood_logs stay valid.
// Very Happy and Tired extend the palette requested for Year in Pixels.
export const JOURNAL_DEFAULT_MOODS = [
  { key: 'happy', label: 'Happy', emoji: '😊', color: '#FFE8A8', score: 2, sentiment: 'positive', sort: 0 },
  { key: 'excited', label: 'Excited', emoji: '🤩', color: '#FFC9B5', score: 2, sentiment: 'positive', sort: 1 },
  { key: 'very_happy', label: 'Very Happy', emoji: '💚', color: '#B7E4C7', score: 2, sentiment: 'positive', sort: 2 },
  { key: 'calm', label: 'Calm', emoji: '😌', color: '#C9EBD9', score: 1, sentiment: 'positive', sort: 3 },
  { key: 'neutral', label: 'Neutral', emoji: '😐', color: '#E3DEE2', score: 0, sentiment: 'neutral', sort: 4 },
  { key: 'sad', label: 'Sad', emoji: '😢', color: '#C9E1FA', score: -1.5, sentiment: 'negative', sort: 5 },
  { key: 'stressed', label: 'Stressed', emoji: '😣', color: '#DCD2FF', score: -1.5, sentiment: 'negative', sort: 6 },
  { key: 'angry', label: 'Angry', emoji: '😠', color: '#F5C9D9', score: -1.5, sentiment: 'negative', sort: 7 },
  { key: 'anxious', label: 'Anxious', emoji: '😟', color: '#E6CFF2', score: -1.5, sentiment: 'negative', sort: 8 },
  { key: 'tired', label: 'Tired', emoji: '😴', color: '#CFCFD4', score: -1, sentiment: 'negative', sort: 9 }
]

export const JOURNAL_DEFAULT_GRATITUDE_CATEGORIES = [
  { name: 'Family', color: '#FFC9B5', icon: 'users' },
  { name: 'Friends', color: '#C9E1FA', icon: 'users-round' },
  { name: 'Health and Well-being', color: '#C9EBD9', icon: 'heart-pulse' },
  { name: 'Personal Growth', color: '#DCD2FF', icon: 'sprout' },
  { name: 'Career and Work', color: '#FFE8A8', icon: 'briefcase' },
  { name: 'Education', color: '#B8D8F0', icon: 'graduation-cap' },
  { name: 'Nature', color: '#C9EBD9', icon: 'leaf' },
  { name: 'Relationships', color: '#F5C9D9', icon: 'heart' },
  { name: 'Small Daily Moments', color: '#FFE8A8', icon: 'sun' },
  { name: 'Other', color: '#E3DEE2', icon: 'sparkles' }
]

export const JOURNAL_DEFAULT_PROMPTS = [
  { category: 'Self-Reflection', text: 'What did I learn about myself today?' },
  { category: 'Self-Reflection', text: 'What challenged me today?' },
  { category: 'Self-Reflection', text: 'What am I proud of?' },
  { category: 'Emotional Reflection', text: 'What emotion did I experience most today?' },
  { category: 'Emotional Reflection', text: 'What made me feel this way?' },
  { category: 'Emotional Reflection', text: 'What do I need emotionally right now?' },
  { category: 'Personal Growth', text: 'What is one thing I want to improve?' },
  { category: 'Personal Growth', text: 'What did I learn from a mistake?' },
  { category: 'Personal Growth', text: 'What action can I take tomorrow?' },
  { category: 'Mindfulness', text: 'What am I noticing around me?' },
  { category: 'Mindfulness', text: 'What is something I need to let go of?' },
  { category: 'Mindfulness', text: 'What can I focus on in this moment?' },
  { category: 'Daily Reflection', text: 'What went well today?' },
  { category: 'Daily Reflection', text: 'What could have gone better?' },
  { category: 'Daily Reflection', text: 'What is one thing I want to remember?' },
  { category: 'Daily Reflection', text: 'What would you do differently tomorrow?' },
  { category: 'Future Self', text: 'What do I want my future self to know?' },
  { category: 'Future Self', text: 'What goals am I working toward?' },
  { category: 'Future Self', text: 'What kind of person do I want to become?' }
]

export const GUIDED_PROMPT_CATEGORIES = [
  'Self-Reflection',
  'Emotional Reflection',
  'Personal Growth',
  'Mindfulness',
  'Daily Reflection',
  'Future Self'
]
