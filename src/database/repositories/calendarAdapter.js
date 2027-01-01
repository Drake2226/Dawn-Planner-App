// Adapter that exposes the app's SQLite connection with the minimal interface
// the calendar engine expects: { query, run, insert, transaction }.
import { appAdapter } from './gamificationAdapter'

export const calendarAdapter = appAdapter
export default appAdapter
