import { defineStore } from '#q-app'
import { createPinia } from 'pinia'

// The active Pinia instance is exported so services can read settings outside components.
export let piniaInstance = null

export default defineStore(() => {
  piniaInstance = createPinia()
  return piniaInstance
})
