import { defineStore } from 'pinia'

export const useUiStore = defineStore('ui', {
  state: () => ({
    quickAddOpen: false,
    quickAddType: 'task',
    commandCenterOpen: false,
    quickCaptureInboxPulse: 0,
    toasts: [],
    toastSeq: 0,
    tick: 0,
    dbReady: false,
    dbError: null,
    booting: true,
    bootStep: '',
    bootProgress: 0,
    locked: false,
    lockStartedAt: 0,
    sessionExpired: false
  }),

  actions: {
    quickAdd(type = 'task') {
      this.quickAddType = type || 'task'
      this.quickAddOpen = true
    },

    closeQuickAdd() {
      this.quickAddOpen = false
    },

    openCommandCenter() {
      this.commandCenterOpen = true
    },

    closeCommandCenter() {
      this.commandCenterOpen = false
    },

    toggleCommandCenter() {
      this.commandCenterOpen = !this.commandCenterOpen
    },

    bump() {
      this.tick += 1
    },

    notify(message, type = 'success', duration = 2600) {
      if (!message) return
      const id = ++this.toastSeq
      this.toasts.push({ id, message: String(message), type })
      if (this.toasts.length > 4) this.toasts.shift()
      setTimeout(() => this.dismissToast(id), duration)
    },

    dismissToast(id) {
      this.toasts = this.toasts.filter(toast => toast.id !== id)
    },

    lock() {
      this.locked = true
      // Preserve the grace-period start so the lock screen can decide expiry.
      if (!this.lockStartedAt) this.lockStartedAt = Date.now()
      this.sessionExpired = Date.now() - this.lockStartedAt >= 30000
    },

    unlock() {
      this.locked = false
      this.lockStartedAt = 0
      this.sessionExpired = false
    }
  }
})
