import { defineStore } from 'pinia'
import { getDayTasks } from 'src/services/TaskService'
import { countCompletedTasks, listAllTasks, listCompletedTasks } from 'src/database/repositories/taskRepository'
import { addDays, todayISO } from 'src/utils/dates'
import { PAGE_SIZE } from 'src/utils/constants'

// Holds the task lists that pages share. Writes still go through TaskService;
// TaskService bumps ui.tick and the page asks this store to reload.
export const useTasksStore = defineStore('tasks', {
  state: () => ({
    today: todayISO(),
    selectedDate: todayISO(),
    dayTasks: [],
    overdueTasks: [],
    loadingDay: false,
    dayToken: 0,
    historyItems: [],
    historyTotal: 0,
    historyHasMore: false,
    historyLoading: false
  }),

  getters: {
    dayTotal: state => state.dayTasks.filter(task => task.status !== 'cancelled').length,
    dayDone: state => state.dayTasks.filter(task => task.status === 'completed').length,
    dayPercent(state) {
      const total = state.dayTasks.filter(task => task.status !== 'cancelled').length
      if (!total) return 0
      const done = state.dayTasks.filter(task => task.status === 'completed').length
      return Math.round((done / total) * 100)
    }
  },

  actions: {
    async loadDay(date = this.selectedDate) {
      const token = ++this.dayToken
      this.loadingDay = true
      try {
        this.today = todayISO()
        const [tasks, all] = await Promise.all([getDayTasks(date), listAllTasks()])
        if (token !== this.dayToken) return
        this.selectedDate = date
        this.dayTasks = tasks
        this.overdueTasks = all
          .filter(task => task.due_date < this.today && ['pending', 'in_progress'].includes(task.status))
          .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id - b.id)
      } finally {
        if (token === this.dayToken) this.loadingDay = false
      }
    },

    shiftDay(amount) {
      this.selectedDate = addDays(this.selectedDate || this.today, amount)
      return this.selectedDate
    },

    async loadHistory(reset = true) {
      this.historyLoading = true
      try {
        const offset = reset ? 0 : this.historyItems.length
        const [rows, total] = await Promise.all([
          listCompletedTasks(PAGE_SIZE, offset),
          countCompletedTasks()
        ])
        this.historyItems = reset ? rows : [...this.historyItems, ...rows]
        this.historyTotal = total
        this.historyHasMore = this.historyItems.length < total
      } finally {
        this.historyLoading = false
      }
    },

    resetHistory() {
      this.historyItems = []
      this.historyTotal = 0
      this.historyHasMore = false
    }
  }
})
