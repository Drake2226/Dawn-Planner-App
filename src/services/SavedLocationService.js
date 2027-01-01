// Saved locations CRUD wrapper around the calendar engine with UI feedback.
import { calendarAdapter } from 'src/database/repositories/calendarAdapter'
import * as engine from 'src/services/calendarEngine'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'

function uiRef() {
  return useUiStore(piniaInstance)
}

export async function listSavedLocations() {
  return engine.listSavedLocations(calendarAdapter)
}

export async function getSavedLocation(id) {
  return engine.getSavedLocation(calendarAdapter, id)
}

export async function createSavedLocation(data) {
  const saved = await engine.createSavedLocation(calendarAdapter, data)
  uiRef().notify(`${saved.name} saved`)
  uiRef().bump()
  return saved
}

export async function updateSavedLocation(id, data) {
  const saved = await engine.updateSavedLocation(calendarAdapter, id, data)
  uiRef().notify('Location updated')
  uiRef().bump()
  return saved
}

export async function deleteSavedLocation(id) {
  const result = await engine.deleteSavedLocation(calendarAdapter, id)
  uiRef().notify('Saved location removed. Its reminders keep their address.', 'info', 3200)
  uiRef().bump()
  return result
}

export async function remindersForLocation(locationId) {
  return engine.listLocationReminders(calendarAdapter, { locationId })
}
