import { insert, query, run } from 'src/database/connection'
import { INTEGRATION_SEED_STATEMENTS } from 'src/database/schema/budgetSchema'
import { GROWTH_DEFAULT_LIFE_AREAS } from 'src/database/schema/growthBatch5Schema'
import {
  JOURNAL_DEFAULT_GRATITUDE_CATEGORIES,
  JOURNAL_DEFAULT_MOODS,
  JOURNAL_DEFAULT_PROMPTS
} from 'src/database/schema/journalSchema'

export const DEFAULT_CATEGORIES = {
  task: [
    ['Personal', '#FFC9B5', 'heart'],
    ['Work', '#C9E1FA', 'briefcase'],
    ['Health', '#C9EBD9', 'heart-pulse'],
    ['Home', '#FFE8A8', 'home'],
    ['Study', '#DCD2FF', 'book-open'],
    ['Errands', '#F5C9D9', 'shopping-bag']
  ],
  event: [
    ['Personal', '#FFC9B5', 'heart'],
    ['Work', '#C9E1FA', 'briefcase'],
    ['Birthday', '#F5C9D9', 'cake'],
    ['Appointment', '#C9EBD9', 'stethoscope'],
    ['Family', '#FFE8A8', 'users'],
    ['Holiday', '#DCD2FF', 'palmtree']
  ],
  journal: [
    ['Daily', '#FFC9B5', 'sun'],
    ['Gratitude', '#FFE8A8', 'heart'],
    ['Reflection', '#DCD2FF', 'brain'],
    ['Idea', '#C9E1FA', 'lightbulb'],
    ['Dream', '#F5C9D9', 'moon']
  ],
  habit: [
    ['Health', '#C9EBD9', 'heart-pulse'],
    ['Mind', '#DCD2FF', 'brain'],
    ['Fitness', '#FFC9B5', 'dumbbell'],
    ['Learning', '#C9E1FA', 'book-open'],
    ['Finance', '#FFE8A8', 'piggy-bank'],
    ['Home', '#F5C9D9', 'home']
  ],
  goal: [
    ['Personal', '#FFC9B5', 'heart'],
    ['Career', '#C9E1FA', 'briefcase'],
    ['Health', '#C9EBD9', 'heart-pulse'],
    ['Finance', '#FFE8A8', 'piggy-bank'],
    ['Learning', '#DCD2FF', 'graduation-cap'],
    ['Relationships', '#F5C9D9', 'users']
  ],
  finance_expense: [
    ['Food', '#FFC9B5', 'utensils'],
    ['Transport', '#C9E1FA', 'bus'],
    ['Bills', '#FFE8A8', 'receipt'],
    ['Shopping', '#F5C9D9', 'shopping-bag'],
    ['Health', '#C9EBD9', 'heart-pulse'],
    ['Fun', '#DCD2FF', 'party-popper'],
    ['Education', '#B8D8F0', 'book-open'],
    ['Other', '#D8D3D6', 'more-horizontal']
  ],
  finance_income: [
    ['Salary', '#C9EBD9', 'wallet'],
    ['Freelance', '#C9E1FA', 'laptop'],
    ['Gift', '#FFE8A8', 'gift'],
    ['Investment', '#DCD2FF', 'trending-up'],
    ['Other', '#D8D3D6', 'more-horizontal']
  ],
  book: [
    ['Fiction', '#F5C9D9', 'book-open'],
    ['Non-fiction', '#C9E1FA', 'book-open'],
    ['Self-growth', '#C9EBD9', 'sprout'],
    ['Business', '#FFE8A8', 'briefcase'],
    ['Biography', '#DCD2FF', 'user'],
    ['Other', '#D8D3D6', 'book']
  ]
}

export const ACHIEVEMENT_SEEDS = [
  ['first_task', 'First Step', 'Complete your first task.', 'check-circle-2', 15],
  ['task_10', 'Getting Things Done', 'Complete 10 tasks.', 'list-checks', 30],
  ['task_50', 'Task Master', 'Complete 50 tasks.', 'trophy', 80],
  ['first_habit', 'Habit Starter', 'Complete a habit for the first time.', 'sprout', 15],
  ['streak_3', 'Three in a Row', 'Reach a 3-day habit streak.', 'flame', 20],
  ['streak_7', 'Week of Wins', 'Reach a 7-day habit streak.', 'flame', 40],
  ['streak_14', 'Two Week Glow', 'Reach a 14-day habit streak.', 'flame', 70],
  ['streak_30', 'Unstoppable', 'Reach a 30-day habit streak.', 'crown', 120],
  ['first_journal', 'Dear Diary', 'Write your first journal entry.', 'notebook-pen', 15],
  ['journal_10', 'Reflective Mind', 'Write 10 journal entries.', 'feather', 40],
  ['first_goal', 'Dream Setter', 'Create your first goal.', 'target', 15],
  ['goal_complete', 'Goal Getter', 'Complete a personal goal.', 'flag', 50],
  ['first_book', 'Bookworm', 'Finish your first book.', 'book-open-check', 25],
  ['book_5', 'Shelf of Stars', 'Finish 5 books.', 'library', 80],
  ['first_budget', 'Budget Boss', 'Set your first monthly budget.', 'piggy-bank', 20],
  ['mindful_10', 'Mindful Moments', 'Meditate for 10 minutes in total.', 'brain', 25],
  ['hydrated_7', 'Well Hydrated', 'Reach your water goal on 7 days.', 'droplets', 40],
  ['level_5', 'Rising Star', 'Reach level 5.', 'star', 50]
]

export async function seedDefaults() {
  const now = new Date().toISOString()

  for (const [type, items] of Object.entries(DEFAULT_CATEGORIES)) {
    for (const [name, color, icon] of items) {
      await run(
        `INSERT OR IGNORE INTO categories (type, name, color, icon, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
        [type, name, color, icon, now, now]
      )
    }
  }

  for (const [code, title, description, icon, xpReward] of ACHIEVEMENT_SEEDS) {
    await run(
      `INSERT OR IGNORE INTO achievements (code, title, description, icon, xp_reward, unlocked_at, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?)`,
      [code, title, description, icon, xpReward, now]
    )
  }

  for (const item of INTEGRATION_SEED_STATEMENTS) {
    await run(item.statement, item.values)
  }

  for (const mood of JOURNAL_DEFAULT_MOODS) {
    await run(
      `INSERT OR IGNORE INTO mood_settings
        (mood_key, label, emoji, color, score, sentiment, is_custom, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [mood.key, mood.label, mood.emoji, mood.color, mood.score, mood.sentiment, mood.sort, now, now]
    )
  }
  for (const category of JOURNAL_DEFAULT_GRATITUDE_CATEGORIES) {
    await run(
      `INSERT OR IGNORE INTO gratitude_categories (name, color, icon, is_default, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`,
      [category.name, category.color, category.icon, now, now]
    )
  }
  for (const prompt of JOURNAL_DEFAULT_PROMPTS) {
    await run(
      `INSERT OR IGNORE INTO journal_prompts (category, prompt_text, is_default, is_favorite, is_active, created_at, updated_at)
       VALUES (?, ?, 1, 0, 1, ?, ?)`,
      [prompt.category, prompt.text, now, now]
    )
  }
  let lifeAreaOrder = 0
  for (const [name, icon, color] of GROWTH_DEFAULT_LIFE_AREAS) {
    await run(
      `INSERT OR IGNORE INTO life_areas (name, description, icon, color, sort_order, is_default, is_archived, created_at, updated_at)
       VALUES (?, '', ?, ?, ?, 1, 0, ?, ?)`,
      [name, icon, color, lifeAreaOrder, now, now]
    )
    lifeAreaOrder += 1
  }
  await run(
    `INSERT OR IGNORE INTO goal_review_schedules (id, review_type, interval_days, reminder_time, is_enabled, created_at, updated_at)
     VALUES (1, 'monthly', 30, '09:00', 0, ?, ?)`,
    [now, now]
  )

  const progress = await query('SELECT id FROM user_progress WHERE id = 1')
  if (!progress.length) {
    await insert(
      `INSERT INTO user_progress (id, xp, daily_bonus_date, tasks_completed, habits_completed, journals_written, created_at, updated_at)
       VALUES (1, 0, NULL, 0, 0, 0, ?, ?)`,
      [now, now]
    )
  }
}
