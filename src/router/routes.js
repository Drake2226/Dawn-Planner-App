const routes = [
  {
    path: '/',
    component: () => import('layouts/MainLayout.vue'),
    children: [
      { path: '', name: 'home', component: () => import('pages/DashboardPage.vue'), meta: { title: 'Home', nav: 'home' } },
      { path: 'planner', name: 'planner', component: () => import('pages/PlannerPage.vue'), meta: { title: 'Planner', nav: 'planner' } },
      { path: 'habits', name: 'habits', component: () => import('pages/HabitsPage.vue'), meta: { title: 'Habits', nav: 'habits' } },
      { path: 'journal', name: 'journal', component: () => import('pages/JournalHubPage.vue'), meta: { title: 'Journal', nav: 'journal' } },
      { path: 'journal/entries', name: 'journal-entries', component: () => import('pages/JournalPage.vue'), meta: { title: 'Journal Entries', nav: 'journal' } },
      { path: 'journal/year-in-pixels', name: 'journal-year-in-pixels', component: () => import('pages/YearInPixelsPage.vue'), meta: { title: 'Year in Pixels', nav: 'journal' } },
      { path: 'journal/mood-correlation', name: 'journal-mood-correlation', component: () => import('pages/MoodCorrelationPage.vue'), meta: { title: 'Mood Correlation', nav: 'journal' } },
      { path: 'journal/voice', name: 'journal-voice', component: () => import('pages/VoiceJournalPage.vue'), meta: { title: 'Voice Journal', nav: 'journal' } },
      { path: 'journal/photo', name: 'journal-photo', component: () => import('pages/PhotoJournalPage.vue'), meta: { title: 'Photo Journal', nav: 'journal' } },
      { path: 'journal/guided', name: 'journal-guided', component: () => import('pages/GuidedJournalPage.vue'), meta: { title: 'Guided Journaling', nav: 'journal' } },
      { path: 'journal/gratitude', name: 'journal-gratitude', component: () => import('pages/GratitudeJournalPage.vue'), meta: { title: 'Gratitude Journal', nav: 'journal' } },
      { path: 'more', name: 'more', component: () => import('pages/MorePage.vue'), meta: { title: 'More', nav: 'more' } },
      { path: 'calendar', name: 'calendar', component: () => import('pages/CalendarPage.vue'), meta: { title: 'Calendar', nav: 'more' } },
      { path: 'weekly', name: 'weekly', component: () => import('pages/WeeklyPage.vue'), meta: { title: 'Weekly Planner', nav: 'more' } },
      { path: 'finance', name: 'finance', component: () => import('pages/FinancePage.vue'), meta: { title: 'Finance', nav: 'more' } },
      { path: 'finance/accounts', name: 'finance-accounts', component: () => import('pages/AccountsPage.vue'), meta: { title: 'Accounts & Wallets', nav: 'more' } },
      { path: 'finance/debts', name: 'finance-debts', component: () => import('pages/DebtsPage.vue'), meta: { title: 'Debt Manager', nav: 'more' } },
      { path: 'finance/bills', name: 'finance-bills', component: () => import('pages/BillsPage.vue'), meta: { title: 'Recurring Bills', nav: 'more' } },
      { path: 'finance/subscriptions', name: 'finance-subscriptions', component: () => import('pages/SubscriptionsPage.vue'), meta: { title: 'Subscriptions', nav: 'more' } },
      { path: 'finance/net-worth', name: 'finance-net-worth', component: () => import('pages/NetWorthPage.vue'), meta: { title: 'Net Worth', nav: 'more' } },
      { path: 'finance/forecast', name: 'finance-forecast', component: () => import('pages/ForecastPage.vue'), meta: { title: 'Cash Flow Forecast', nav: 'more' } },
      { path: 'finance/receipts', name: 'finance-receipts', component: () => import('pages/ReceiptsPage.vue'), meta: { title: 'Receipt Scanner', nav: 'more' } },
      { path: 'finance/rollover', name: 'finance-rollover', component: () => import('pages/RolloverPage.vue'), meta: { title: 'Budget Rollover', nav: 'more' } },
      { path: 'finance/simulator', name: 'finance-simulator', component: () => import('pages/SimulatorPage.vue'), meta: { title: 'Financial Simulator', nav: 'more' } },
      { path: 'reading', name: 'reading', component: () => import('pages/ReadingPage.vue'), meta: { title: 'Reading', nav: 'more' } },
      { path: 'goals', name: 'goals', component: () => import('pages/GoalsPage.vue'), meta: { title: 'Goals', nav: 'more' } },
      { path: 'wellness', name: 'wellness', component: () => import('pages/WellnessPage.vue'), meta: { title: 'Wellness', nav: 'more' } },
      { path: 'wellness/workouts', name: 'wellness-workouts', component: () => import('pages/WorkoutsPage.vue'), meta: { title: 'Workout Tracker', nav: 'more' } },
      { path: 'wellness/meals', name: 'wellness-meals', component: () => import('pages/MealPlannerPage.vue'), meta: { title: 'Meal Planner', nav: 'more' } },
      { path: 'wellness/food-diary', name: 'wellness-food-diary', component: () => import('pages/FoodDiaryPage.vue'), meta: { title: 'Food Diary', nav: 'more' } },
      { path: 'wellness/medications', name: 'wellness-medications', component: () => import('pages/MedicationsPage.vue'), meta: { title: 'Medication Reminders', nav: 'more' } },
      { path: 'wellness/self-care', name: 'wellness-self-care', component: () => import('pages/SelfCarePage.vue'), meta: { title: 'Self-Care Routines', nav: 'more' } },
      { path: 'achievements', name: 'achievements', component: () => import('pages/AchievementsPage.vue'), meta: { title: 'Progress', nav: 'more' } },
      { path: 'reminders', name: 'reminders', component: () => import('pages/RemindersPage.vue'), meta: { title: 'Reminders', nav: 'more' } },
      { path: 'settings', name: 'settings', component: () => import('pages/SettingsPage.vue'), meta: { title: 'Settings', nav: 'more' } },
      { path: 'search', name: 'search', component: () => import('pages/SearchPage.vue'), meta: { title: 'Search', nav: 'more' } },
      { path: 'productivity', name: 'productivity', component: () => import('pages/ProductivityPage.vue'), meta: { title: 'Productivity Center', nav: 'more' } }
    ]
  },
  { path: '/:catchAll(.*)*', redirect: '/' }
]

export default routes
