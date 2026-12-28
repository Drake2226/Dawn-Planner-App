import { defineBoot } from '#q-app'
import { bootstrap } from 'src/services/startup'

export default defineBoot(({ store }) => {
  // Run startup in the background so the animated loading screen can show
  // while the local database opens. MainLayout gates the routes on ui.dbReady.
  void bootstrap(store)
})
