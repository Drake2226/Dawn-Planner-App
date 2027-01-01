<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Medication Reminders" subtitle="Your schedule and intake record, kept private on this device.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add medication" @click="openMedForm()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div v-if="loading" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Loading medications…</p>
    </div>

    <div v-else class="stack">
      <ClayCard tone="butter" padding="md">
        <p class="tiny strong">Personal tracking tool</p>
        <p class="tiny">Dawn Planner does not give medical advice, recommend doses, or tell you to change or stop a medication. Follow the instructions from your clinician. Reminders depend on this device and its notification permission.</p>
      </ClayCard>

      <SegmentedControl v-model="tab" :options="tabOptions" aria-label="Medication view" />

      <!-- TODAY -->
      <template v-if="tab === 'today'">
        <div class="row-between">
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous day" @click="shiftDay(-1)"><ChevronLeft :size="18" /></button>
          <div class="center-copy">
            <p class="strong">{{ prettyDate }}</p>
            <button type="button" class="text-link tiny" @click="selectedDate = today">Go to today</button>
          </div>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Next day" @click="shiftDay(1)"><ChevronRight :size="18" /></button>
        </div>
        <label class="field" style="margin-bottom: 0">
          <span class="field-label">Date</span>
          <input v-model="selectedDate" class="field-input" type="date" />
        </label>

        <ClayCard v-if="dayGroups.length" padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">Schedule status</h2>
          <div class="count-grid">
            <div v-for="item in statusCounts" :key="item.key" class="count-box">
              <p class="strong">{{ item.value }}</p>
              <p class="tiny">{{ item.label }}</p>
            </div>
          </div>
        </ClayCard>

        <ClayCard v-for="group in dayGroups" :key="group.medication.id" padding="md">
          <div class="row-between" style="margin-bottom: 6px">
            <div class="grow">
              <p class="strong">{{ group.medication.name }}<template v-if="group.medication.strength"> · {{ group.medication.strength }}</template></p>
              <p v-if="group.medication.dosage_instructions" class="tiny">{{ group.medication.dosage_instructions }}</p>
              <p v-if="group.medication.route" class="tiny">Route: {{ group.medication.route }}</p>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" @click="openMedForm(group.medication)">Edit</button>
          </div>
          <div class="stack-sm">
            <div v-for="dose in group.doses" :key="dose.time" class="dose-row">
              <div class="row-between">
                <div>
                  <span class="strong">{{ dose.time }}</span>
                  <span class="badge" :class="statusBadge(dose.status)" style="margin-left: 6px">{{ statusLabel(dose.status) }}</span>
                  <p v-if="dose.status === 'taken' && dose.intake?.taken_at" class="tiny">Recorded at {{ localTime(dose.intake.taken_at) }}</p>
                  <p v-if="dose.intake?.notes" class="tiny">Note: {{ dose.intake.notes }}</p>
                </div>
                <span v-if="busyDose === doseKey(group.medication.id, dose.time)" class="tiny">Saving…</span>
              </div>
              <div class="dose-actions">
                <button type="button" class="btn btn-soft btn-sm" :disabled="busyDose !== ''" @click="markDose(group.medication.id, dose.time, 'taken', dose.scheduleId)">Taken</button>
                <button type="button" class="btn btn-soft btn-sm" :disabled="busyDose !== ''" @click="markDose(group.medication.id, dose.time, 'skipped', dose.scheduleId)">Skip</button>
                <button v-if="selectedDate === today" type="button" class="btn btn-soft btn-sm" :disabled="busyDose !== ''" @click="snooze(group.medication.id, dose.time)">Snooze 10m</button>
                <button v-if="dose.intake" type="button" class="btn btn-ghost btn-sm" :disabled="busyDose !== ''" @click="markDose(group.medication.id, dose.time, 'upcoming', dose.scheduleId)">Reset</button>
              </div>
            </div>
          </div>
        </ClayCard>

        <ClayCard v-if="upcomingDoses.length" padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">Upcoming doses</h2>
          <div class="stack-sm">
            <div v-for="item in upcomingDoses" :key="`${item.medication.id}-${item.date}-${item.time}`" class="row-between">
              <div>
                <p class="tiny strong">{{ item.date === today ? 'Today' : item.date }} · {{ item.time }}</p>
                <p class="tiny">{{ item.medication.name }}<template v-if="item.medication.strength"> · {{ item.medication.strength }}</template></p>
              </div>
              <span class="badge" :class="statusBadge(item.status)">{{ statusLabel(item.status) }}</span>
            </div>
          </div>
        </ClayCard>

        <ClayCard v-if="!dayGroups.length" padding="lg">
          <EmptyState :icon="Pill" title="No doses scheduled" :text="medications.length ? 'No medication is scheduled for this date.' : 'Add a medication and its reminder times to get started.'" :action-label="medications.length ? '' : 'Add medication'" @action="openMedForm()" />
        </ClayCard>
      </template>

      <!-- MEDICATIONS -->
      <template v-else-if="tab === 'medications'">
        <button type="button" class="btn btn-primary btn-block" @click="openMedForm()"><Plus :size="16" /> New medication</button>
        <ClayCard v-for="med in medications" :key="med.id" padding="md">
          <div class="row-between">
            <div class="grow">
              <p class="strong">{{ med.name }}<template v-if="med.strength"> · {{ med.strength }}</template></p>
              <p class="tiny">{{ med.medication_type || 'Medication' }}<template v-if="med.route"> · {{ med.route }}</template></p>
              <p v-if="med.dosage_instructions" class="tiny" style="margin-top: 3px">{{ med.dosage_instructions }}</p>
              <p class="tiny" style="margin-top: 3px">{{ frequencyLabel(med.frequency) }} · {{ med.start_date }}<template v-if="med.end_date"> → {{ med.end_date }}</template></p>
              <div class="chip-row" style="margin-top: 6px">
                <span v-for="schedule in med.schedules" :key="schedule.id" class="badge badge--pastel">{{ schedule.reminder_time }}</span>
                <span class="badge" :class="Number(med.is_active) ? 'badge--mint' : ''">{{ Number(med.is_active) ? 'Active' : 'Inactive' }}</span>
                <span class="badge" :class="Number(med.reminder_enabled) && Number(med.is_active) ? 'badge--mint' : ''">{{ Number(med.reminder_enabled) ? 'Reminders on' : 'Reminders off' }}</span>
              </div>
            </div>
          </div>
          <div class="row" style="margin-top: 8px">
            <button type="button" class="btn btn-soft btn-sm" @click="openMedForm(med)">Edit</button>
            <button type="button" class="btn btn-soft btn-sm" @click="toggleActive(med)">{{ Number(med.is_active) ? 'Deactivate' : 'Activate' }}</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="askDeleteMed(med)">Delete</button>
          </div>
          <p v-if="Number(med.is_active) === 0" class="tiny" style="margin-top: 6px">Inactive medications have no reminders. Intake history is kept.</p>
        </ClayCard>
        <ClayCard v-if="!medications.length" padding="lg">
          <EmptyState :icon="Pill" title="No medications yet" text="Add a medication, its schedule and reminder times." action-label="Add medication" @action="openMedForm()" />
        </ClayCard>
      </template>

      <!-- HISTORY -->
      <template v-else-if="tab === 'history'">
        <ClayCard padding="md">
          <div class="stack-sm">
            <label class="field" style="margin-bottom: 0">
              <span class="field-label">Medication</span>
              <select v-model="historyFilters.medicationId" class="field-select">
                <option value="">All medications</option>
                <option v-for="med in medications" :key="med.id" :value="med.id">{{ med.name }}</option>
              </select>
            </label>
            <div class="field-row">
              <label class="field"><span class="field-label">From</span><input v-model="historyFilters.from" class="field-input" type="date" /></label>
              <label class="field"><span class="field-label">To</span><input v-model="historyFilters.to" class="field-input" type="date" /></label>
            </div>
          </div>
        </ClayCard>
        <p class="tiny">{{ history.length }} {{ history.length === 1 ? 'record' : 'records' }} · saved intake history is kept even if a medication is deleted.</p>
        <ClayCard v-for="row in history" :key="row.id" padding="md">
          <div class="row-between">
            <div class="grow">
              <p class="strong">{{ row.medication_name || 'Deleted medication' }}</p>
              <p class="tiny">{{ row.scheduled_date }} · {{ row.scheduled_time }}<template v-if="row.taken_at"> · taken at {{ localTime(row.taken_at) }}</template></p>
              <p v-if="row.notes" class="tiny" style="margin-top: 3px">{{ row.notes }}</p>
              <div class="chip-row" style="margin-top: 6px">
                <span class="badge" :class="statusBadge(row.status)">{{ statusLabel(row.status) }}</span>
                <button v-if="row.audit_count" type="button" class="badge badge--pastel" @click="openAudits(row)">Edited {{ row.audit_count }}× · view audit</button>
              </div>
            </div>
            <button type="button" class="icon-btn icon-btn--sm" :aria-label="`Edit record for ${row.medication_name || 'medication'}`" :disabled="!row.medication_id" @click="openRecordEdit(row)">
              <Pencil :size="15" />
            </button>
          </div>
        </ClayCard>
        <ClayCard v-if="!history.length" padding="lg">
          <EmptyState :icon="History" title="No intake records in this range" text="Mark doses as taken or skipped to build a history." />
        </ClayCard>
      </template>

      <!-- STATS -->
      <template v-else>
        <div class="chip-row" role="group" aria-label="Adherence period">
          <button type="button" class="chip" :class="{ 'chip--active': statsDays === 30 }" :aria-pressed="statsDays === 30" @click="setStatsDays(30)">Last 30 days</button>
          <button type="button" class="chip" :class="{ 'chip--active': statsDays === 90 }" :aria-pressed="statsDays === 90" @click="setStatsDays(90)">Last 90 days</button>
        </div>
        <template v-if="adherence">
          <ClayCard padding="md">
            <p class="tiny">Taken as recorded (tracking statistic only)</p>
            <p class="stat-value">{{ adherence.percent === null ? '–' : `${adherence.percent}%` }}</p>
            <p class="tiny">{{ adherence.startDate }} → {{ adherence.endDate }} · {{ adherence.taken }} of {{ adherence.taken + adherence.skipped + adherence.missed }} settled doses</p>
            <div class="count-grid" style="margin-top: 10px">
              <div class="count-box"><p class="strong">{{ adherence.taken }}</p><p class="tiny">Taken</p></div>
              <div class="count-box"><p class="strong">{{ adherence.skipped }}</p><p class="tiny">Skipped</p></div>
              <div class="count-box"><p class="strong">{{ adherence.missed }}</p><p class="tiny">Missed</p></div>
              <div class="count-box"><p class="strong">{{ adherence.upcoming }}</p><p class="tiny">Upcoming</p></div>
            </div>
            <p class="tiny" style="margin-top: 8px">“Missed” means a scheduled time passed with no recorded status. This is not a medical judgment.</p>
          </ClayCard>
          <ClayCard v-if="adherence.perMedication.length" padding="md">
            <h2 class="section-title" style="margin-bottom: 8px">By medication</h2>
            <div class="stack-sm">
              <div v-for="row in adherence.perMedication" :key="row.medication.id">
                <div class="row-between">
                  <span class="tiny strong">{{ row.medication.name }}</span>
                  <span class="tiny">{{ row.percent === null ? '–' : `${row.percent}%` }} · {{ row.taken }} taken · {{ row.skipped }} skipped · {{ row.missed }} missed</span>
                </div>
                <div class="meter meter--sm"><span :style="{ width: `${row.percent || 0}%` }"></span></div>
              </div>
            </div>
          </ClayCard>
        </template>
        <ClayCard v-else padding="lg">
          <EmptyState :icon="Pill" title="No adherence data yet" text="Add a medication with reminder times to see tracking statistics." />
        </ClayCard>
      </template>
    </div>

    <!-- Medication form -->
    <ClaySheet v-model="medFormOpen" :title="medForm.id ? 'Edit medication' : 'New medication'" subtitle="Enter the schedule given to you by your clinician.">
      <form id="med-form" novalidate class="stack-sm" @submit.prevent="saveMedForm">
        <p v-if="formError" class="form-error" role="alert"><CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" /><span>{{ formError }}</span></p>
        <label class="field"><span class="field-label">Medication name</span><input v-model.trim="medForm.name" class="field-input" type="text" maxlength="120" /></label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Type</span>
            <select v-model="medForm.medication_type" class="field-select">
              <option value="">Not set</option>
              <option v-for="type in MED_TYPES" :key="type" :value="type">{{ type }}</option>
            </select>
          </label>
          <label class="field"><span class="field-label">Strength</span><input v-model.trim="medForm.strength" class="field-input" type="text" maxlength="60" placeholder="As on the label" /></label>
        </div>
        <label class="field"><span class="field-label">Dosage instructions (your own notes)</span><textarea v-model.trim="medForm.dosage_instructions" class="field-textarea" style="min-height: 56px" maxlength="500" placeholder="e.g. Take with water and food"></textarea></label>
        <label class="field"><span class="field-label">Route (optional)</span><input v-model.trim="medForm.route" class="field-input" type="text" maxlength="60" placeholder="e.g. Oral, topical" /></label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Frequency</span>
            <select :value="medForm.frequency" class="field-select" @change="applyFrequency($event.target.value)">
              <option v-for="freq in MEDICATION_FREQUENCIES" :key="freq.value" :value="freq.value">{{ freq.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Reminders</span>
            <select v-model="medForm.reminder_enabled" class="field-select">
              <option :value="true">On</option>
              <option :value="false">Off</option>
            </select>
          </label>
        </div>
        <template v-if="medForm.frequency === 'every_hours'">
          <div class="field-row">
            <label class="field"><span class="field-label">Every (hours)</span><input :value="medForm.interval_hours" class="field-input" type="number" min="1" max="24" step="1" @input="setInterval('interval_hours', $event.target.value)" /></label>
            <label class="field"><span class="field-label">First time</span><input :value="medForm.interval_start_time" class="field-input" type="time" @input="setInterval('interval_start_time', $event.target.value)" /></label>
          </div>
          <p class="tiny">Generated times: {{ medForm.schedule_times || '–' }}</p>
        </template>
        <label class="field">
          <span class="field-label">Reminder times (HH:MM, comma or new line separated)</span>
          <textarea v-model.trim="medForm.schedule_times" class="field-textarea" style="min-height: 56px" placeholder="08:00, 20:00" :readonly="medForm.frequency === 'every_hours'"></textarea>
        </label>
        <div class="field">
          <span class="field-label">Days</span>
          <select v-model="medForm.weekdays_enabled" class="field-select" style="margin-bottom: 6px">
            <option :value="false">Every day</option>
            <option :value="true">Selected weekdays only</option>
          </select>
          <div v-if="medForm.weekdays_enabled" class="chip-row wrap" role="group" aria-label="Reminder weekdays">
            <button v-for="day in WEEKDAY_BUTTONS" :key="day.value" type="button" class="chip" :class="{ 'chip--active': medForm.weekdays.includes(day.value) }" :aria-pressed="medForm.weekdays.includes(day.value)" @click="toggleWeekday(day.value)">{{ day.label }}</button>
          </div>
        </div>
        <div class="field-row">
          <label class="field"><span class="field-label">Start date</span><input v-model="medForm.start_date" class="field-input" type="date" /></label>
          <label class="field"><span class="field-label">End date (optional)</span><input v-model="medForm.end_date" class="field-input" type="date" /></label>
        </div>
        <label class="field"><span class="field-label">Prescribing clinician (optional)</span><input v-model.trim="medForm.clinician" class="field-input" type="text" maxlength="120" /></label>
        <label class="field"><span class="field-label">Notes</span><textarea v-model.trim="medForm.notes" class="field-textarea" style="min-height: 56px" maxlength="800"></textarea></label>
        <label v-if="medForm.id" class="field">
          <span class="field-label">Status</span>
          <select v-model="medForm.is_active" class="field-select">
            <option :value="true">Active</option>
            <option :value="false">Inactive (reminders cancelled)</option>
          </select>
        </label>
        <div class="field">
          <span class="field-label">Medication image (optional, stored locally)</span>
          <div v-if="medForm.image_path" class="photo-preview">
            <img :src="medForm.image_path" alt="Medication" />
            <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" aria-label="Remove medication image" @click="medForm.image_path = ''"><X :size="15" /></button>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="pickMedImage"><ImagePlus :size="15" /> {{ medForm.image_path ? 'Change image' : 'Add image' }}</button>
        </div>
        <p class="tiny">Reminder times use this device's local timezone. Reminders replace old ones when you save changes.</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="medFormOpen = false">Cancel</button>
        <button type="submit" form="med-form" class="btn btn-primary" :disabled="saving">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          {{ saving ? 'Saving…' : medForm.id ? 'Save changes' : 'Add medication' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Edit intake record -->
    <ClaySheet v-model="recordEdit.open" title="Edit intake record" :subtitle="recordEdit.subtitle">
      <div class="stack-sm">
        <p v-if="!recordEdit.medicationId" class="notice"><span>This medication was deleted. The record is kept for history, but it cannot be edited.</span></p>
        <label class="field">
          <span class="field-label">Status</span>
          <select v-model="recordEdit.status" class="field-select" :disabled="!recordEdit.medicationId">
            <option value="taken">Taken</option>
            <option value="skipped">Skipped</option>
            <option value="snoozed">Snoozed</option>
            <option value="upcoming">Upcoming (clear status)</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Notes</span>
          <textarea v-model.trim="recordEdit.notes" class="field-textarea" style="min-height: 56px" maxlength="500" :disabled="!recordEdit.medicationId"></textarea>
        </label>
        <p class="tiny">Every change is saved with an audit trail of the previous values. This does not change any medical advice.</p>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="recordEdit.open = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving || !recordEdit.medicationId" @click="saveRecordEdit">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          Save record
        </button>
      </template>
    </ClaySheet>

    <!-- Audit trail -->
    <ClaySheet v-model="auditOpen" title="Audit trail" :subtitle="auditTitle">
      <div v-if="audits.length" class="stack-sm">
        <div v-for="audit in audits" :key="audit.id" class="audit-row">
          <p class="tiny strong">{{ formatDateTime(audit.created_at) }}</p>
          <p class="tiny">Status: {{ statusLabel(audit.old_status || 'upcoming') }} → {{ statusLabel(audit.new_status || 'upcoming') }}</p>
          <p class="tiny">Taken at: {{ audit.old_taken_at ? localTime(audit.old_taken_at) : '–' }} → {{ audit.new_taken_at ? localTime(audit.new_taken_at) : '–' }}</p>
          <p v-if="(audit.old_notes || '') !== (audit.new_notes || '')" class="tiny">Notes: “{{ audit.old_notes || '' }}” → “{{ audit.new_notes || '' }}”</p>
        </div>
      </div>
      <p v-else class="tiny">No edits recorded.</p>
    </ClaySheet>

    <ClaySheet v-model="confirmState.open" :title="confirmState.title" :subtitle="confirmState.text">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runConfirm">
          <LoaderCircle v-if="confirmBusy" :size="17" class="spin" />
          {{ confirmState.label }}
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import {
  Plus, Pill, ChevronLeft, ChevronRight, LoaderCircle, CircleAlert, X, ImagePlus, Pencil, History
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { addDays, isValidISO, todayISO } from 'src/utils/dates'
import {
  MEDICATION_FREQUENCIES,
  generateIntervalTimes,
  normalizeTimeHHMM,
  parseScheduleTimes
} from 'src/utils/wellness'
import { pickImageFile } from 'src/utils/files'
import {
  deleteMedication,
  getAdherence,
  getDoseAudits,
  getIntakeHistory,
  getMedicationDay,
  getMedicationsWithSchedules,
  getUpcomingDoses,
  recordDose,
  saveMedication,
  setMedicationActive,
  snoozeDose
} from 'src/services/MedicationService'

const route = useRoute()
const ui = useUiStore()

const tabOptions = [
  { value: 'today', label: 'Today' },
  { value: 'medications', label: 'Medications' },
  { value: 'history', label: 'History' },
  { value: 'stats', label: 'Stats' }
]
const MED_TYPES = ['Tablet', 'Capsule', 'Liquid', 'Injection', 'Inhaler', 'Cream / ointment', 'Drops', 'Other']
const WEEKDAY_BUTTONS = [
  { value: 1, label: 'Mon' }, { value: 2, label: 'Tue' }, { value: 3, label: 'Wed' }, { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' }, { value: 6, label: 'Sat' }, { value: 0, label: 'Sun' }
]

const loading = ref(true)
const saving = ref(false)
const tab = ref('today')
const today = todayISO()
const selectedDate = ref(today)
const medications = ref([])
const dayGroups = ref([])
const upcomingDoses = ref([])
const busyDose = ref('')
const formError = ref('')

const medFormOpen = ref(false)
const medForm = reactive(blankMed())

const historyFilters = reactive({ medicationId: '', from: addDays(today, -30), to: today })
const history = ref([])

const recordEdit = reactive({ open: false, subtitle: '', medicationId: null, scheduleId: null, scheduledDate: '', scheduledTime: '', status: 'taken', notes: '' })
const auditOpen = ref(false)
const auditTitle = ref('')
const audits = ref([])

const statsDays = ref(30)
const adherence = ref(null)

const confirmState = reactive({ open: false, title: '', text: '', label: 'Delete', action: null })
const confirmBusy = ref(false)

const prettyDate = computed(() => {
  const parsed = new Date(`${selectedDate.value}T12:00:00`)
  return parsed.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
})
const allDoses = computed(() => dayGroups.value.flatMap(group => group.doses))
const statusCounts = computed(() => ['taken', 'skipped', 'missed', 'upcoming', 'snoozed'].map(key => ({
  key,
  label: statusLabel(key),
  value: allDoses.value.filter(dose => dose.status === key).length
})))

function blankMed() {
  return {
    id: null, name: '', medication_type: '', strength: '', dosage_instructions: '', route: '',
    frequency: 'once_daily', interval_hours: 8, interval_start_time: '08:00', schedule_times: '08:00',
    weekdays_enabled: false, weekdays: [1, 2, 3, 4, 5], start_date: todayISO(), end_date: '',
    clinician: '', notes: '', image_path: '', reminder_enabled: true, is_active: true
  }
}

function statusLabel(status) {
  const match = { taken: 'Taken', skipped: 'Skipped', missed: 'Missed', upcoming: 'Upcoming', snoozed: 'Snoozed' }
  return match[status] || 'Upcoming'
}

function statusBadge(status) {
  if (status === 'taken') return 'badge--mint'
  if (status === 'missed') return 'badge--butter'
  if (status === 'snoozed') return 'badge--pastel'
  return ''
}

function frequencyLabel(value) {
  return (MEDICATION_FREQUENCIES.find(item => item.value === value) || MEDICATION_FREQUENCIES[5]).label
}

function localTime(iso) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
}

function formatDateTime(iso) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return String(iso)
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
}

function doseKey(medId, time) {
  return `${medId}|${time}`
}

function shiftDay(days) {
  const next = addDays(selectedDate.value, days)
  selectedDate.value = isValidISO(next) ? next : today
}

async function loadDay() {
  const [groups, upcoming] = await Promise.all([
    getMedicationDay(selectedDate.value),
    getUpcomingDoses(selectedDate.value, 6)
  ])
  dayGroups.value = groups
  upcomingDoses.value = upcoming
}

async function loadHistory() {
  try {
    const result = await getIntakeHistory({
      medicationId: historyFilters.medicationId || null,
      from: historyFilters.from,
      to: historyFilters.to
    })
    history.value = result.rows
  } catch (err) {
    ui.notify(err?.message || 'Medication history could not be loaded.', 'error')
  }
}

async function loadAdherence() {
  try {
    adherence.value = await getAdherence({ days: statsDays.value })
  } catch (err) {
    ui.notify(err?.message || 'Adherence statistics could not be loaded.', 'error')
  }
}

async function load() {
  try {
    medications.value = await getMedicationsWithSchedules()
    await loadDay()
    await loadHistory()
    if (tab.value === 'stats') await loadAdherence()
  } catch (err) {
    ui.notify(err?.message || 'Medications could not be loaded.', 'error')
  } finally {
    loading.value = false
  }
}

async function loadMedications() {
  medications.value = await getMedicationsWithSchedules()
}

function openMedForm(med = null) {
  formError.value = ''
  if (med) {
    const fresh = medications.value.find(item => item.id === med.id) || med
    const schedules = fresh.schedules || []
    const weekdaySchedule = schedules.find(schedule => schedule.recurrence_type === 'weekdays')
    let days = [1, 2, 3, 4, 5]
    if (weekdaySchedule) {
      let config = []
      try { config = JSON.parse(weekdaySchedule.recurrence_config || '[]') } catch { config = [] }
      if (Array.isArray(config.days)) days = config.days
      else if (Array.isArray(config)) days = config
    }
    const times = schedules.map(schedule => schedule.reminder_time).filter(Boolean)
    Object.assign(medForm, {
      id: fresh.id,
      name: fresh.name || '',
      medication_type: fresh.medication_type || '',
      strength: fresh.strength || '',
      dosage_instructions: fresh.dosage_instructions || '',
      route: fresh.route || '',
      frequency: fresh.frequency || 'custom',
      interval_hours: Number(fresh.interval_hours) || 8,
      interval_start_time: times[0] || '08:00',
      schedule_times: times.join(', '),
      weekdays_enabled: Boolean(weekdaySchedule),
      weekdays: days,
      start_date: fresh.start_date || todayISO(),
      end_date: fresh.end_date || '',
      clinician: fresh.clinician || '',
      notes: fresh.notes || '',
      image_path: fresh.image_path || '',
      reminder_enabled: Boolean(Number(fresh.reminder_enabled)),
      is_active: Boolean(Number(fresh.is_active))
    })
  } else {
    Object.assign(medForm, blankMed())
  }
  medFormOpen.value = true
}

function applyFrequency(frequency) {
  medForm.frequency = frequency
  if (frequency === 'once_daily') medForm.schedule_times = '08:00'
  else if (frequency === 'twice_daily') medForm.schedule_times = '08:00, 20:00'
  else if (frequency === 'three_times_daily') medForm.schedule_times = '08:00, 14:00, 20:00'
  else if (frequency === 'every_hours') refreshIntervalTimes()
  else if (frequency === 'specific_weekdays') {
    if (!parseScheduleTimes(medForm.schedule_times).length) medForm.schedule_times = '08:00'
    medForm.weekdays_enabled = true
  }
  if (frequency !== 'specific_weekdays' && frequency !== 'custom' && frequency !== 'every_hours') medForm.weekdays_enabled = false
}

function setInterval(field, value) {
  medForm[field] = field === 'interval_hours' ? Math.max(1, Math.min(24, Math.round(Number(value) || 8))) : value
  refreshIntervalTimes()
}

function refreshIntervalTimes() {
  const start = normalizeTimeHHMM(medForm.interval_start_time) || '08:00'
  medForm.schedule_times = generateIntervalTimes(start, medForm.interval_hours).join(', ')
}

function toggleWeekday(day) {
  if (medForm.weekdays.includes(day)) {
    if (medForm.weekdays.length > 1) medForm.weekdays = medForm.weekdays.filter(item => item !== day)
  } else {
    medForm.weekdays = [...medForm.weekdays, day].sort((a, b) => a - b)
  }
}

async function pickMedImage() {
  try {
    const dataUrl = await pickImageFile(700)
    if (dataUrl) medForm.image_path = dataUrl
  } catch (err) {
    formError.value = err?.message || 'The image could not be added.'
  }
}

async function saveMedForm() {
  if (saving.value) return
  formError.value = ''
  saving.value = true
  try {
    await saveMedication({
      ...medForm,
      weekdays_enabled: medForm.weekdays_enabled,
      weekdays: medForm.weekdays,
      is_active: medForm.is_active ? 1 : 0,
      reminder_enabled: medForm.reminder_enabled ? 1 : 0
    }, { id: medForm.id })
    medFormOpen.value = false
    await load()
  } catch (err) {
    formError.value = err?.message || 'The medication could not be saved.'
  } finally {
    saving.value = false
  }
}

async function toggleActive(med) {
  try {
    await setMedicationActive(med.id, !Number(med.is_active))
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The medication could not be updated.', 'error')
  }
}

function askDeleteMed(med) {
  Object.assign(confirmState, {
    open: true,
    title: 'Delete this medication?',
    text: `“${med.name}” and its reminders will be removed. Intake history is kept with the medication name.`,
    label: 'Delete medication',
    action: async () => {
      await deleteMedication(med.id)
      await load()
    }
  })
}

async function markDose(medicationId, scheduledTime, status, scheduleId = null) {
  if (busyDose.value) return
  busyDose.value = doseKey(medicationId, scheduledTime)
  try {
    await recordDose({ medicationId, scheduledDate: selectedDate.value, scheduledTime, status, scheduleId })
    await loadDay()
  } catch (err) {
    ui.notify(err?.message || 'The dose could not be recorded.', 'error')
  } finally {
    busyDose.value = ''
  }
}

async function snooze(medicationId, scheduledTime) {
  if (busyDose.value) return
  busyDose.value = doseKey(medicationId, scheduledTime)
  try {
    await snoozeDose({ medicationId, scheduledDate: selectedDate.value, scheduledTime, minutes: 10 })
    await loadDay()
  } catch (err) {
    ui.notify(err?.message || 'The reminder could not be snoozed.', 'error')
  } finally {
    busyDose.value = ''
  }
}

function openRecordEdit(row) {
  recordEdit.open = true
  recordEdit.subtitle = `${row.medication_name || 'Medication'} · ${row.scheduled_date} · ${row.scheduled_time}`
  recordEdit.medicationId = row.medication_id
  recordEdit.scheduleId = row.schedule_id ?? null
  recordEdit.scheduledDate = row.scheduled_date
  recordEdit.scheduledTime = row.scheduled_time
  recordEdit.status = row.status === 'missed' ? 'upcoming' : (row.status || 'taken')
  recordEdit.notes = row.notes || ''
}

async function saveRecordEdit() {
  if (saving.value || !recordEdit.medicationId) return
  saving.value = true
  try {
    await recordDose({
      medicationId: recordEdit.medicationId,
      scheduledDate: recordEdit.scheduledDate,
      scheduledTime: recordEdit.scheduledTime,
      status: recordEdit.status,
      notes: recordEdit.notes,
      scheduleId: recordEdit.scheduleId
    })
    recordEdit.open = false
    await load()
  } catch (err) {
    ui.notify(err?.message || 'The record could not be saved.', 'error')
  } finally {
    saving.value = false
  }
}

async function openAudits(row) {
  auditTitle.value = `${row.medication_name || 'Medication'} · ${row.scheduled_date} · ${row.scheduled_time}`
  audits.value = await getDoseAudits(row.id)
  auditOpen.value = true
}

async function setStatsDays(days) {
  statsDays.value = days
  await loadAdherence()
}

async function runConfirm() {
  if (confirmBusy.value || !confirmState.action) return
  confirmBusy.value = true
  try {
    await confirmState.action()
    confirmState.open = false
  } catch (err) {
    ui.notify(err?.message || 'That action could not be completed.', 'error')
  } finally {
    confirmBusy.value = false
  }
}

function applyQueryDate() {
  const date = route.query.date
  if (isValidISO(String(date || ''))) selectedDate.value = String(date)
}

watch(selectedDate, async () => {
  await loadDay()
})
watch(tab, async value => {
  if (value === 'stats') await loadAdherence()
  if (value === 'medications') await loadMedications()
})
watch(historyFilters, loadHistory, { deep: true })
watch(() => ui.tick, load)
watch(() => route.query.date, async () => {
  applyQueryDate()
  await loadDay()
})

onMounted(async () => {
  applyQueryDate()
  await load()
})
</script>

<style scoped>
.center-copy {
  text-align: center;
}

.count-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(70px, 1fr));
  gap: 8px;
}

.count-box {
  border-radius: 14px;
  padding: 8px;
  background: var(--surface-muted);
  text-align: center;
}

.dose-row {
  border-radius: 16px;
  padding: 10px;
  background: var(--surface-muted);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dose-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stat-value {
  font-family: 'Fredoka', 'Nunito', sans-serif;
  font-size: 34px;
  font-weight: 700;
  line-height: 1.1;
}

.meter {
  height: 10px;
  border-radius: 999px;
  background: var(--surface-muted);
  overflow: hidden;
  margin: 6px 0 10px;
}

.meter--sm {
  height: 6px;
  margin: 4px 0 6px;
}

.meter span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--lavender), var(--peach));
}

.audit-row {
  border-radius: 14px;
  padding: 10px;
  background: var(--surface-muted);
}

.notice {
  border-radius: 14px;
  padding: 10px 12px;
  background: var(--surface-muted);
  font-size: 12px;
}

.photo-preview {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.photo-preview img {
  width: 84px;
  height: 84px;
  object-fit: cover;
  border-radius: 16px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
