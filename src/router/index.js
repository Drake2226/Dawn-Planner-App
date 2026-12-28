import { defineRouter } from '#q-app'
import { createRouter, createWebHashHistory } from 'vue-router'
import routes from './routes'

export default defineRouter(function () {
  const router = createRouter({
    scrollBehavior(to, from, savedPosition) {
      if (savedPosition) return savedPosition
      return { left: 0, top: 0 }
    },
    routes,
    history: createWebHashHistory()
  })

  return router
})
