import { defineStore } from 'pinia'
import {
  getDayTasks,
  getFilteredTasks,
  getOverdueTasks,
  getUpcomingTasks
} from 'src/services/TaskService'
import { countCompletedTasks, listCompletedTasks } from 'src/database/repositories/taskRepository'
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
    upcomingTasks: [],
    allTasks: [],
    loadingDay: false,
    loadingAll: false,
    dayToken: 0,
    allToken: 0,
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
        const [tasks, overdue] = await Promise.all([
          getDayTasks(date),
          getOverdueTasks(this.today)
        ])
        if (token !== this.dayToken) return
        this.selectedDate = date
        this.dayTasks = tasks
        this.overdueTasks = overdue
      } finally {
        if (token === this.dayToken) this.loadingDay = false
      }
    },

    async loadAll(filters = {}) {
      const token = ++this.allToken
      this.loadingAll = true
      try {
        this.today = todayISO()
        const rows = await getFilteredTasks({ ...filters, today: this.today })
        if (token !== this.allToken) return
        this.allTasks = rows
      } finally {
        if (token === this.allToken) this.loadingAll = false
      }
    },

    async loadUpcoming(limit = 20) {
      this.today = todayISO()
      this.upcomingTasks = await getUpcomingTasks(this.today, limit)
      return this.upcomingTasks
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
