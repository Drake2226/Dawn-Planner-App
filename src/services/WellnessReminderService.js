import * as medRepo from 'src/database/repositories/medicationRepository'
import * as scRepo from 'src/database/repositories/selfCareRepository'
import * as mealRepo from 'src/database/repositories/mealPlanRepository'
import { syncMealReminder } from 'src/services/MealPlanService'
import { syncMedicationReminders } from 'src/services/MedicationService'
import { syncRoutineReminder } from 'src/services/SelfCareService'
import { addDays, todayISO } from 'src/utils/dates'

// Rebuilds repeating wellness reminders on launch. Existing records for each
// item are replaced, never duplicated. It does not prompt for permission.
export async function syncAllWellnessReminders() {
  const [medications, routines, upcomingMeals] = await Promise.all([
    medRepo.listMedications(),
    scRepo.listRoutines({ includeArchived: true }),
    mealRepo.listMealPlansInRange(todayISO(), addDays(todayISO(), 14))
  ])
  for (const medication of medications) {
    await syncMedicationReminders(medication, { requestPermission: false })
  }
  for (const routine of routines) {
    await syncRoutineReminder(routine, { requestPermission: false })
  }
  for (const plan of upcomingMeals) {
    if (Number(plan.reminder_enabled) && plan.status === 'planned') {
      await syncMealReminder(plan, { requestPermission: false })
    }
  }
}
