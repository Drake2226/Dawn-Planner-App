import { STEPS_PER_KM } from './constants.js'

// About 1,312 steps make one kilometer (a 0.76 m stride).
export function stepsToKm(steps) {
  return Math.max(0, Number(steps) || 0) / STEPS_PER_KM
}

export function formatStepsKm(steps, digits = 2) {
  return `${stepsToKm(steps).toFixed(digits)} km`
}
