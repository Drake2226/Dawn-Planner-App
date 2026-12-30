const routes = [
  {
    path: '/',
    component: () => import('layouts/MainLayout.vue'),
    children: [
      { path: '', name: 'home', component: () => import('pages/DashboardPage.vue'), meta: { title: 'Home', nav: 'home' } },
      { path: 'planner', name: 'planner', component: () => import('pages/PlannerPage.vue'), meta: { title: 'Planner', nav: 'planner' } },
      { path: 'habits', name: 'habits', component: () => import('pages/HabitsPage.vue'), meta: { title: 'Habits', nav: 'habits' } },
      { path: 'journal', name: 'journal', component: () => import('pages/JournalPage.vue'), meta: { title: 'Journal', nav: 'journal' } },
      { path: 'more', name: 'more', component: () => import('pages/MorePage.vue'), meta: { title: 'More', nav: 'more' } },
      { path: 'calendar', name: 'calendar', component: () => import('pages/CalendarPage.vue'), meta: { title: 'Calendar', nav: 'more' } },
      { path: 'weekly', name: 'weekly', component: () => import('pages/WeeklyPage.vue'), meta: { title: 'Weekly Planner', nav: 'more' } },
      { path: 'finance', name: 'finance', component: () => import('pages/FinancePage.vue'), meta: { title: 'Finance', nav: 'more' } },
      { path: 'reading', name: 'reading', component: () => import('pages/ReadingPage.vue'), meta: { title: 'Reading', nav: 'more' } },
      { path: 'goals', name: 'goals', component: () => import('pages/GoalsPage.vue'), meta: { title: 'Goals', nav: 'more' } },
      { path: 'wellness', name: 'wellness', component: () => import('pages/WellnessPage.vue'), meta: { title: 'Wellness', nav: 'more' } },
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
