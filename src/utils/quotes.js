export const QUOTES = [
  { text: 'Small steps every day add up to big changes.', author: 'Dawn Planner' },
  { text: 'You do not need a new day to start over. You only need a new mindset.', author: 'Hazel Grace' },
  { text: 'Well done is better than well said.', author: 'Benjamin Franklin' },
  { text: 'The secret of getting ahead is getting started.', author: 'Mark Twain' },
  { text: 'Care for your body. It is the only place you have to live.', author: 'Jim Rohn' },
  { text: 'What you do today can improve all your tomorrows.', author: 'Ralph Marston' },
  { text: 'Almost everything will work again if you unplug it for a few minutes, including you.', author: 'Anne Lamott' },
  { text: 'A little progress each day adds up to big results.', author: 'Satya Nani' },
  { text: 'Your future is created by what you do today, not tomorrow.', author: 'Robert Kiyosaki' },
  { text: 'Rest is not a reward. It is part of the work.', author: 'Dawn Planner' },
  { text: 'It always seems impossible until it is done.', author: 'Nelson Mandela' },
  { text: 'Do what you can, with what you have, where you are.', author: 'Theodore Roosevelt' },
  { text: 'You are allowed to be a work in progress and a masterpiece at the same time.', author: 'Unknown' },
  { text: 'Joy is found when you slow down enough to notice it.', author: 'Dawn Planner' },
  { text: 'Discipline is choosing between what you want now and what you want most.', author: 'Abraham Lincoln' },
  { text: 'One kind thought before you sleep can change your whole tomorrow.', author: 'Dawn Planner' },
  { text: 'The best way to predict the future is to create it.', author: 'Peter Drucker' },
  { text: 'Breathe in calm. Breathe out tension.', author: 'Dawn Planner' },
  { text: 'A goal without a plan is only a wish.', author: 'Antoine de Saint-Exupéry' },
  { text: 'Start where you are. Use what you have. Do what you can.', author: 'Arthur Ashe' },
  { text: 'Progress, not perfection.', author: 'Unknown' },
  { text: 'Your pace is the right pace.', author: 'Dawn Planner' },
  { text: 'Kindness to yourself is the first habit.', author: 'Dawn Planner' },
  { text: 'Energy flows where attention goes.', author: 'Tony Robbins' },
  { text: 'Make space for what matters most.', author: 'Dawn Planner' },
  { text: 'The days are long, but the years are short.', author: 'Gretchen Rubin' },
  { text: 'Little by little, a little becomes a lot.', author: 'Tanzanian Proverb' },
  { text: 'You have power over your mind, not outside events. Realize this, and you will find strength.', author: 'Marcus Aurelius' },
  { text: 'Write it down. Make it real.', author: 'Dawn Planner' },
  { text: 'Celebrate the quiet wins.', author: 'Dawn Planner' },
  { text: 'Tomorrow is fresh, with no mistakes in it yet.', author: 'L. M. Montgomery' }
]

export function quoteForDate(iso) {
  const [year, month, day] = String(iso).split('-').map(Number)
  const start = new Date(year, 0, 0, 12)
  const current = new Date(year, (month || 1) - 1, day || 1, 12)
  const dayOfYear = Math.round((current - start) / 86400000)
  return QUOTES[((dayOfYear % QUOTES.length) + QUOTES.length) % QUOTES.length]
}
