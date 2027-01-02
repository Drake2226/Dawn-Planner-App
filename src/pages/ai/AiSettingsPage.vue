<template>
  <q-page class="page">
    <PageHeader eyebrow="Dawn AI" title="AI Settings" subtitle="Providers, sharing, consent and data controls — all stored on this device." />

    <div class="stack">
      <AiSectionNav />

      <!-- Status hero -->
      <ClayCard :tone="statusTone" padding="md">
        <div class="row-start" style="gap: 11px">
          <span class="icon-bubble" style="background: rgba(255,255,255,0.45); color: var(--tone-ink); flex-shrink: 0">
            <component :is="statusIcon" :size="20" />
          </span>
          <div class="grow">
            <p class="eyebrow">Current mode</p>
            <h2 class="ai-status-title">{{ statusTitle }}</h2>
            <p class="ai-status-text">{{ statusText }}</p>
          </div>
          <button type="button" class="icon-btn" style="background: rgba(255,255,255,0.45); color: var(--tone-ink)" aria-label="Refresh AI status" :disabled="ai.loading" @click="refresh">
            <RefreshCw :size="17" :class="{ spin: ai.loading }" />
          </button>
        </div>
        <div v-if="ai.error" class="form-error" role="alert" style="margin-top: 10px">
          <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>{{ ai.error }}</span>
        </div>
      </ClayCard>

      <!-- Master controls -->
      <ClayCard padding="md">
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Enable Dawn AI</span>
            <span class="tiny">When off, every AI feature still works with deterministic local analysis. No request is sent to any gateway.</span>
          </div>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="pref('ai_enabled')"
            aria-label="Toggle Dawn AI"
            :disabled="prefBusy === 'ai_enabled'"
            @click="togglePref('ai_enabled', !pref('ai_enabled'))"
          ></button>
        </div>
        <div class="divider" style="margin: 10px 0 6px"></div>
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Save assistant conversations</span>
            <span class="tiny">Stores chat questions and answers in your local database. Never stored on the gateway. Action previews and confirmations are always recorded in AI actions for safety.</span>
          </div>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="pref('save_conversations')"
            aria-label="Toggle saving conversations"
            :disabled="prefBusy === 'save_conversations'"
            @click="togglePref('save_conversations', !pref('save_conversations'))"
          ></button>
        </div>
      </ClayCard>

      <!-- Sharing -->
      <section>
        <div class="section-head" style="margin: 4px 2px 9px">
          <h2 class="section-title">What AI may use</h2>
        </div>
        <ClayCard padding="md">
          <p class="tiny" style="line-height: 1.5; margin-bottom: 8px">
            These switches control which real app data may be included in requests to your configured AI gateway. Local deterministic features always work on-device. Only compact, task-relevant context is sent — never your full database.
          </p>
          <div v-for="row in sharingRows" :key="row.key" class="switch-row">
            <div class="switch-copy">
              <span class="switch-title">{{ row.title }}</span>
              <span class="tiny">{{ row.desc }}</span>
            </div>
            <button
              type="button"
              class="switch"
              role="switch"
              :aria-checked="row.effective ? pref(row.key) : false"
              :aria-label="`Toggle ${row.title}`"
              :disabled="prefBusy === row.key"
              @click="togglePref(row.key, !pref(row.key))"
            ></button>
          </div>
          <div class="divider" style="margin: 10px 0 6px"></div>
          <p class="tiny" style="line-height: 1.45">
            Sharing journal is part of the journal opt-in below. Turning it off also turns off journal analysis and emotion consent.
          </p>
        </ClayCard>
      </section>

      <!-- Journal consent -->
      <section>
        <div class="section-head" style="margin: 4px 2px 9px">
          <h2 class="section-title">Journal privacy &amp; consent</h2>
          <button type="button" class="text-link" @click="router.push('/ai/journal')">Open journal page</button>
        </div>
        <ClayCard tone="rose" padding="md">
          <div class="switch-row">
            <div class="switch-copy">
              <span class="switch-title">Allow journal analysis (explicit opt-in)</span>
              <span class="tiny">
                Off by default. When on, Dawn AI may count and reflect on your journal entries that are not excluded, locally and — if a gateway is active — through your configured provider. Turning this off deletes generated journal insights.
              </span>
            </div>
            <button
              type="button"
              class="switch"
              role="switch"
              :aria-checked="pref('journal_analysis_enabled')"
              aria-label="Toggle journal analysis"
              :disabled="prefBusy === 'journal_analysis_enabled'"
              @click="togglePref('journal_analysis_enabled', !pref('journal_analysis_enabled'))"
            ></button>
          </div>
          <div class="divider" style="margin: 10px 0 6px"></div>
          <div class="switch-row">
            <div class="switch-copy">
              <span class="switch-title">Allow emotion &amp; theme analysis (separate consent)</span>
              <span class="tiny">
                Allows keyword theme extraction and non-clinical mood summaries from included entries. Requires journal analysis. Turning this off withdraws theme/emotion consent and deletes generated journal insights. Never used for diagnosis.
              </span>
            </div>
            <button
              type="button"
              class="switch"
              role="switch"
              :aria-checked="pref('journal_emotion_analysis_enabled')"
              :aria-label="`Toggle emotion and theme analysis`"
              :disabled="!pref('journal_analysis_enabled') || prefBusy === 'journal_emotion_analysis_enabled'"
              @click="togglePref('journal_emotion_analysis_enabled', !pref('journal_emotion_analysis_enabled'))"
            ></button>
          </div>
          <p class="ai-privacy-note">
            <ShieldCheck :size="14" />
            <span>Journal text is never logged, sent to analytics or used for training. Excluded entries are removed before any counting, local analysis or AI context build. At most 14 entries / 7,000 characters are sent when AI is enabled.</span>
          </p>
          <button type="button" class="btn btn-soft btn-sm" style="margin-top: 10px" @click="router.push('/ai/journal')">
            <NotebookPen :size="15" /> Manage per-entry exclusions
          </button>
        </ClayCard>
      </section>

      <!-- Daily plan & reminders -->
      <section>
        <div class="section-head" style="margin: 4px 2px 9px">
          <h2 class="section-title">Daily planning &amp; reminders</h2>
        </div>
        <ClayCard padding="md">
          <div class="field-row">
            <label class="field">
              <span class="field-label">Preferred focus window</span>
              <select v-model="planDraft.focus_window" class="field-select" @change="planDirty = true">
                <option value="morning">Morning</option>
                <option value="afternoon">Afternoon</option>
                <option value="evening">Evening</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Break minutes (0–60)</span>
              <input v-model.number="planDraft.break_minutes" class="field-input" type="number" min="0" max="60" step="5" @input="planDirty = true" />
            </label>
          </div>
          <label class="field">
            <span class="field-label">Start-of-day routine (optional)</span>
            <input v-model="planDraft.start_routine" class="field-input" type="text" maxlength="160" placeholder="e.g. Water, stretch, review top 3" @input="planDirty = true" />
          </label>
          <label class="field">
            <span class="field-label">End-of-day routine (optional)</span>
            <input v-model="planDraft.end_routine" class="field-input" type="text" maxlength="160" placeholder="e.g. Clear desk, plan tomorrow" @input="planDirty = true" />
          </label>

          <div class="divider" style="margin: 4px 0 8px"></div>
          <div class="switch-row">
            <div class="switch-copy">
              <span class="switch-title">Morning plan reminder</span>
              <span class="tiny">A local notification reminds you to open Dawn AI. It does not generate a plan automatically.</span>
            </div>
            <button type="button" class="switch" role="switch" :aria-checked="Boolean(planDraft.notify_morning_plan)" aria-label="Toggle morning plan reminder" @click="togglePlanBool('notify_morning_plan')"></button>
          </div>
          <label class="field" style="margin-top: 8px">
            <span class="field-label">Morning reminder time</span>
            <input v-model="planDraft.morning_plan_time" class="field-input" type="time" :disabled="!planDraft.notify_morning_plan" @input="planDirty = true" />
          </label>
          <div class="switch-row" style="margin-top: 6px">
            <div class="switch-copy">
              <span class="switch-title">Evening review reminder</span>
              <span class="tiny">A gentle local reminder to review the day and prepare tomorrow.</span>
            </div>
            <button type="button" class="switch" role="switch" :aria-checked="Boolean(planDraft.notify_evening_review)" aria-label="Toggle evening review reminder" @click="togglePlanBool('notify_evening_review')"></button>
          </div>
          <label class="field" style="margin-top: 8px">
            <span class="field-label">Evening reminder time</span>
            <input v-model="planDraft.evening_review_time" class="field-input" type="time" :disabled="!planDraft.notify_evening_review" @input="planDirty = true" />
          </label>
          <p class="tiny" style="line-height: 1.45; margin-top: 4px">
            Reminders use the app's local notification system. Make sure global reminders are on in Settings → Notifications.
          </p>
          <div class="row-end" style="margin-top: 10px; gap: 8px">
            <button type="button" class="btn btn-ghost btn-sm" :disabled="!planDirty || savingPlan" @click="resetPlanDraft">Reset</button>
            <button type="button" class="btn btn-primary btn-sm" :disabled="!planDirty || savingPlan" @click="savePlanPrefs">
              <LoaderCircle v-if="savingPlan" :size="15" class="spin" />
              <Check v-else :size="15" />
              {{ savingPlan ? 'Saving…' : 'Save plan preferences' }}
            </button>
          </div>
        </ClayCard>
      </section>

      <!-- Providers -->
      <section>
        <div class="section-head" style="margin: 4px 2px 9px">
          <h2 class="section-title">AI gateway providers</h2>
          <button type="button" class="text-link" @click="openProvider()"><Plus :size="14" /> Add gateway</button>
        </div>
        <ClayCard padding="md">
          <p class="tiny" style="line-height: 1.5">
            Dawn AI talks only to a server-side gateway that holds provider API keys. Add the gateway URL here — never paste provider API keys into this app. If no gateway is configured, all features use local deterministic analysis.
          </p>
          <div v-if="!providers.length" class="ai-provider-empty">
            <p class="strong" style="font-size: 0.84rem">No gateway configured yet</p>
            <p class="tiny" style="margin-top: 3px; line-height: 1.45">Run the reference gateway in <code>server/ai-gateway</code> (see <code>docs/dawn-ai.md</code>), then add its URL, for example <code>https://your-gateway.example.com</code>.</p>
            <button type="button" class="btn btn-primary btn-sm" style="margin-top: 10px" @click="openProvider()">
              <Plus :size="15" /> Add gateway
            </button>
          </div>
          <div v-else class="stack-sm" style="margin-top: 10px">
            <div v-for="provider in providers" :key="provider.id" class="ai-provider-card">
              <div class="row-between" style="align-items: flex-start; gap: 8px; flex-wrap: wrap">
                <div class="grow" style="min-width: 0">
                  <div class="row-center" style="gap: 5px; flex-wrap: wrap">
                    <p class="ai-provider-name">{{ provider.name }}</p>
                    <span v-if="provider.is_default" class="badge badge--mint">Default</span>
                    <span v-if="!provider.enabled" class="badge badge--pastel">Disabled</span>
                    <span class="badge" :class="testBadge(provider)">{{ testLabel(provider) }}</span>
                  </div>
                  <p class="tiny ai-provider-endpoint">{{ provider.endpoint || 'No gateway URL yet' }}</p>
                  <p class="tiny">Model: {{ provider.model || 'default' }} · timeout {{ Math.round((provider.timeout_ms || 20000) / 1000) }}s · retries {{ provider.max_retries ?? 0 }}</p>
                  <p v-if="provider.last_tested_at" class="tiny">Last tested {{ formatWhen(provider.last_tested_at) }}<template v-if="provider.test_error"> · {{ provider.test_error }}</template></p>
                </div>
                <button
                  type="button"
                  class="switch"
                  role="switch"
                  :aria-checked="Boolean(provider.enabled)"
                  :aria-label="`Toggle provider ${provider.name}`"
                  :disabled="providerBusyId === provider.id"
                  @click="toggleProvider(provider)"
                ></button>
              </div>
              <p v-if="providerTests[provider.id]?.message" class="tiny ai-provider-test" :class="{ 'ai-provider-test--ok': providerTests[provider.id].ok }" role="status">
                <component :is="providerTests[provider.id].ok ? CheckCircle2 : CircleAlert" :size="14" />
                <span>{{ providerTests[provider.id].message }}</span>
              </p>
              <div class="ai-provider-actions">
                <button type="button" class="btn btn-soft btn-sm" :disabled="testBusyId === provider.id || !provider.endpoint" @click="testProvider(provider.id)">
                  <LoaderCircle v-if="testBusyId === provider.id" :size="14" class="spin" />
                  <PlugZap v-else :size="14" />
                  {{ testBusyId === provider.id ? 'Testing…' : 'Test connection' }}
                </button>
                <button type="button" class="btn btn-ghost btn-sm" :disabled="providerBusyId === provider.id" @click="openProvider(provider)">
                  <Pencil :size="14" /> Edit
                </button>
                <button v-if="!provider.is_default && provider.endpoint" type="button" class="btn btn-ghost btn-sm" :disabled="providerBusyId === provider.id" @click="makeDefault(provider)">
                  Make default
                </button>
                <button type="button" class="btn btn-sm" :class="deleteConfirmId === provider.id ? 'btn-danger' : 'btn-ghost'" :disabled="providerBusyId === provider.id" @click="removeProvider(provider)">
                  <Trash2 :size="14" /> {{ deleteConfirmId === provider.id ? 'Tap again to delete' : 'Delete' }}
                </button>
              </div>
            </div>
          </div>
        </ClayCard>
      </section>

      <!-- Gateway token -->
      <section>
        <div class="section-head" style="margin: 4px 2px 9px">
          <h2 class="section-title">Gateway access token (optional)</h2>
        </div>
        <ClayCard padding="md">
          <p class="tiny" style="line-height: 1.5">
            If your gateway sets <code>DAWN_AI_GATEWAY_TOKEN</code>, enter the same value here. It is stored only in device Preferences encrypted with the local vault key, or kept in memory for this session if encryption is unavailable. It is never written to the database and never shown again.
          </p>
          <div class="row-center" style="gap: 6px; flex-wrap: wrap; margin-top: 8px">
            <span class="badge" :class="ai.status?.tokenStored ? 'badge--mint' : 'badge--pastel'">
              {{ ai.status?.tokenStored ? 'Token saved (encrypted)' : 'No stored token' }}
            </span>
            <span class="tiny">Leave empty if your gateway is only reachable from your device or does not require a token.</span>
          </div>
          <div class="ai-token-row">
            <input
              v-model="tokenInput"
              class="field-input"
              type="password"
              autocomplete="new-password"
              maxlength="300"
              placeholder="Paste gateway token"
              aria-label="Gateway access token"
              @keydown.enter.prevent="saveToken"
            />
            <button type="button" class="btn btn-primary btn-sm" :disabled="tokenBusy || !tokenInput.trim()" @click="saveToken">
              <LoaderCircle v-if="tokenBusy" :size="14" class="spin" />
              <KeyRound v-else :size="14" />
              Save token
            </button>
            <button v-if="ai.status?.tokenStored" type="button" class="btn btn-ghost btn-sm" :disabled="tokenBusy" @click="clearToken">Remove</button>
          </div>
          <p v-if="tokenMessage" class="tiny ai-token-message" role="status">
            <Info :size="14" /> {{ tokenMessage }}
          </p>
        </ClayCard>
      </section>

      <!-- Data & usage -->
      <section>
        <div class="section-head" style="margin: 4px 2px 9px">
          <h2 class="section-title">Usage &amp; AI data</h2>
          <button type="button" class="text-link" @click="refresh">Refresh</button>
        </div>
        <ClayCard padding="md">
          <div class="ai-usage-grid">
            <div class="ai-usage-tile">
              <span class="ai-usage-value">{{ usage.requests || 0 }}</span>
              <span class="ai-usage-label">Requests</span>
            </div>
            <div class="ai-usage-tile">
              <span class="ai-usage-value">{{ ai.hasProvider && pref('ai_enabled') ? (usage.success || 0) : 0 }}</span>
              <span class="ai-usage-label">Provider successes</span>
            </div>
            <div class="ai-usage-tile">
              <span class="ai-usage-value">{{ usage.fallbacks || 0 }}</span>
              <span class="ai-usage-label">Local fallbacks</span>
            </div>
            <div class="ai-usage-tile">
              <span class="ai-usage-value">{{ usage.failures || 0 }}</span>
              <span class="ai-usage-label">Errors</span>
            </div>
          </div>
          <p class="tiny" style="margin-top: 8px; line-height: 1.45">
            Usage metadata stores feature name, provider/model label, token counts, latency and status. It never stores prompt or response text. Average latency: {{ usage.avg_latency_ms || 0 }} ms.
          </p>

          <div class="ai-danger-zone">
            <div class="row-between" style="gap: 8px; flex-wrap: wrap">
              <div class="grow" style="min-width: 0">
                <p class="strong" style="font-size: 0.82rem">Clear usage history</p>
                <p class="tiny">Removes the local usage metadata list above.</p>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" :disabled="usageBusy" @click="clearUsage">
                <LoaderCircle v-if="usageBusy" :size="14" class="spin" />
                <Eraser v-else :size="14" /> Clear usage
              </button>
            </div>
            <div class="divider" style="margin: 10px 0 8px"></div>
            <div class="row-between" style="gap: 8px; flex-wrap: wrap">
              <div class="grow" style="min-width: 0">
                <p class="strong" style="font-size: 0.82rem">Delete all AI-generated data</p>
                <p class="tiny" style="line-height: 1.45">
                  Permanently deletes AI conversations, messages, action previews, insights, recommendations, daily plans, weekly reviews and usage history. Your tasks, habits, budget records, journal entries, AI preferences, providers and journal exclusions are NOT deleted.
                </p>
              </div>
              <button v-if="!confirmDelete" type="button" class="btn btn-ghost btn-sm" :disabled="deletingData" @click="confirmDelete = true">
                <Trash2 :size="14" /> Delete AI data
              </button>
            </div>
            <div v-if="confirmDelete" class="ai-confirm-box" role="alertdialog" aria-label="Confirm deleting AI-generated data">
              <p class="strong" style="font-size: 0.8rem">Delete all generated plans, reviews, insights, conversations and action history?</p>
              <p class="tiny" style="margin-top: 3px; line-height: 1.45">This cannot be undone. Normal app records and journal exclusions stay intact.</p>
              <div class="row-end" style="gap: 8px; margin-top: 9px">
                <button type="button" class="btn btn-ghost btn-sm" :disabled="deletingData" @click="confirmDelete = false">Cancel</button>
                <button type="button" class="btn btn-danger btn-sm" :disabled="deletingData" @click="deleteGeneratedData">
                  <LoaderCircle v-if="deletingData" :size="14" class="spin" />
                  <Trash2 v-else :size="14" />
                  {{ deletingData ? 'Deleting…' : 'Yes, delete AI data' }}
                </button>
              </div>
            </div>
          </div>
        </ClayCard>
      </section>

      <p class="tiny ai-footnote">
        Provider keys belong only in the gateway server environment. Tests with mock gateways verify transport and fallbacks; live provider validation must be done with your own credentials in the gateway. See <code>docs/dawn-ai.md</code>.
      </p>
    </div>

    <!-- Provider editor sheet -->
    <ClaySheet v-model="providerSheetOpen" :title="editingProviderId ? 'Edit gateway' : 'Add AI gateway'" subtitle="Only non-secret gateway metadata is stored.">
      <p v-if="providerError" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ providerError }}</span>
      </p>
      <label class="field">
        <span class="field-label">Display name</span>
        <input v-model.trim="providerForm.name" class="field-input" type="text" maxlength="80" placeholder="Dawn AI Gateway" />
      </label>
      <label class="field">
        <span class="field-label">Gateway URL</span>
        <input v-model.trim="providerForm.endpoint" class="field-input" type="url" inputmode="url" maxlength="300" placeholder="https://ai-gateway.example.com" autocomplete="off" spellcheck="false" />
        <span class="field-hint">HTTPS is required (http://localhost is allowed for local development only). Do not include credentials in the URL.</span>
      </label>
      <div class="field-row">
        <label class="field">
          <span class="field-label">Model override</span>
          <input v-model.trim="providerForm.model" class="field-input" type="text" maxlength="80" placeholder="default" />
          <span class="field-hint">"default" lets the gateway choose.</span>
        </label>
        <label class="field">
          <span class="field-label">Priority (lower first)</span>
          <input v-model.number="providerForm.priority" class="field-input" type="number" min="0" max="99" step="1" />
        </label>
      </div>
      <div class="field-row">
        <label class="field">
          <span class="field-label">Timeout (ms)</span>
          <input v-model.number="providerForm.timeout_ms" class="field-input" type="number" min="3000" max="120000" step="1000" />
        </label>
        <label class="field">
          <span class="field-label">Retries (0–3)</span>
          <input v-model.number="providerForm.max_retries" class="field-input" type="number" min="0" max="3" step="1" />
        </label>
      </div>
      <div class="switch-row">
        <div class="switch-copy">
          <span class="switch-title">Enabled</span>
          <span class="tiny">Disabled gateways are skipped without error; local analysis is used instead.</span>
        </div>
        <button type="button" class="switch" role="switch" :aria-checked="Boolean(providerForm.enabled)" aria-label="Toggle gateway enabled" @click="providerForm.enabled = !providerForm.enabled"></button>
      </div>
      <div class="switch-row">
        <div class="switch-copy">
          <span class="switch-title">Use as default gateway</span>
          <span class="tiny">The default gateway is tried first. Disabled fallback gateways are skipped.</span>
        </div>
        <button type="button" class="switch" role="switch" :aria-checked="Boolean(providerForm.is_default)" :disabled="editingProviderIsDefault" aria-label="Toggle default gateway" @click="providerForm.is_default = !providerForm.is_default"></button>
      </div>
      <p class="ai-provider-warning">
        <ShieldCheck :size="15" />
        <span>Never enter provider API keys, passwords or secrets here. Put provider keys only in the gateway server's environment. This form stores only the gateway URL, model label and non-secret options.</span>
      </p>
      <template #footer>
        <button type="button" class="btn btn-ghost btn-sm" :disabled="providerSaving" @click="providerSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary btn-sm" :disabled="providerSaving" @click="saveProvider">
          <LoaderCircle v-if="providerSaving" :size="15" class="spin" />
          <Check v-else :size="15" />
          {{ providerSaving ? 'Saving…' : editingProviderId ? 'Save changes' : 'Add gateway' }}
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import {
  ShieldCheck, RefreshCw, CircleAlert, NotebookPen, Check, LoaderCircle, Plus, CheckCircle2,
  PlugZap, Pencil, Trash2, KeyRound, Info, Eraser, Cpu, Sparkles
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import AiSectionNav from 'src/components/ai/AiSectionNav.vue'
import { useAiStore } from 'src/stores/ai'
import { useUiStore } from 'src/stores/ui'
import {
  clearAiUsage, clearGatewayToken, deleteAiProvider, deleteAllAiGeneratedData, saveAiProvider,
  setDefaultAiProvider, setGatewayToken, testAiProvider
} from 'src/services/ai/gatewayService'

const router = useRouter()
const ai = useAiStore()
const ui = useUiStore()

const prefBusy = ref('')
const savingPlan = ref(false)
const planDirty = ref(false)
const tokenInput = ref('')
const tokenBusy = ref(false)
const tokenMessage = ref('')
const providerSheetOpen = ref(false)
const editingProviderId = ref(null)
const editingProviderIsDefault = ref(false)
const providerSaving = ref(false)
const providerError = ref('')
const providerBusyId = ref(null)
const testBusyId = ref(null)
const deleteConfirmId = ref(null)
const providerTests = reactive({})
const usageBusy = ref(false)
const confirmDelete = ref(false)
const deletingData = ref(false)

function blankPlanDraft(prefs = {}) {
  return {
    focus_window: prefs.focus_window || 'morning',
    break_minutes: Number(prefs.break_minutes ?? 10),
    start_routine: prefs.start_routine || '',
    end_routine: prefs.end_routine || '',
    notify_morning_plan: Boolean(prefs.notify_morning_plan),
    morning_plan_time: String(prefs.morning_plan_time || '07:30').slice(0, 5),
    notify_evening_review: Boolean(prefs.notify_evening_review),
    evening_review_time: String(prefs.evening_review_time || '20:30').slice(0, 5)
  }
}
const planDraft = reactive(blankPlanDraft())

function blankProviderForm() {
  return {
    name: 'Dawn AI Gateway',
    endpoint: '',
    model: 'default',
    priority: 0,
    timeout_ms: 20000,
    max_retries: 1,
    enabled: false,
    is_default: false
  }
}
const providerForm = reactive(blankProviderForm())

const sharingRows = [
  { key: 'share_tasks', title: 'Tasks', desc: 'Task titles, due dates, priorities and notes for planning and answers.', effective: true },
  { key: 'share_calendar', title: 'Calendar events', desc: 'Event titles and times so plans avoid conflicts with fixed commitments.', effective: true },
  { key: 'share_finance', title: 'Finance & budget', desc: 'Recorded transaction totals, budgets, anomalies and forecast labels for budget intelligence.', effective: true },
  { key: 'share_habits', title: 'Habits', desc: 'Habit names, schedules, completion rates and streaks for habit intelligence.', effective: true },
  { key: 'share_goals', title: 'Goals', desc: 'Goal titles, progress and target dates for planning and reviews. Never includes private journal text.', effective: true },
  { key: 'share_wellness', title: 'Wellness & focus', desc: 'Focus session durations in weekly reviews. No medical or journal content.', effective: true },
  { key: 'share_journal', title: 'Journal entries', desc: 'Controlled by journal consent below. Turning this off disables journal analysis and emotion consent.', effective: true }
]

const providers = computed(() => ai.status?.providers || [])
const usage = computed(() => ai.usage || {})
const statusTone = computed(() => {
  if (!ai.preferences) return 'surface'
  if (ai.localOnly) return 'sky'
  return 'mint'
})
const statusIcon = computed(() => ai.localOnly ? Cpu : Sparkles)
const statusTitle = computed(() => {
  if (!ai.preferences) return 'Loading Dawn AI status…'
  if (!ai.preferences.ai_enabled) return 'Local-only mode'
  if (!ai.hasProvider) return 'AI enabled, but no gateway ready'
  const provider = ai.status?.defaultProvider
  return provider ? `AI gateway ready · ${provider.name}` : 'AI gateway ready'
})
const statusText = computed(() => {
  if (!ai.preferences) return ''
  if (!ai.preferences.ai_enabled) return 'AI gateway requests are off. Every feature uses deterministic local analysis on this device.'
  if (!ai.hasProvider) return 'Add and enable a gateway below to get AI wording. Until then, local deterministic analysis is used for every feature.'
  const provider = ai.status?.defaultProvider
  return `Default gateway: ${provider?.endpoint || ''}${provider?.model && provider.model !== 'default' ? ` · model ${provider.model}` : ''}. Requests include only what your sharing switches allow.`
})

function pref(key) {
  return Boolean(ai.preferences?.[key])
}

function syncPlanDraft() {
  Object.assign(planDraft, blankPlanDraft(ai.preferences || {}))
  planDirty.value = false
}

watch(() => ai.preferences, prefs => {
  if (prefs && !planDirty.value) syncPlanDraft()
}, { deep: true })

async function refresh() {
  await ai.refresh(true)
  if (!planDirty.value) syncPlanDraft()
}

function resetPlanDraft() {
  syncPlanDraft()
}

function togglePlanBool(key) {
  planDraft[key] = !planDraft[key]
  planDirty.value = true
}

async function togglePref(key, value) {
  if (prefBusy.value) return
  prefBusy.value = key
  const before = { ...(ai.preferences || {}) }
  try {
    await ai.savePreferences({ [key]: value })
    if (key === 'journal_analysis_enabled' && before.journal_analysis_enabled && !value) {
      ui.notify('Journal analysis turned off. Emotion consent was cleared and generated journal insights were deleted.', 'info')
    } else if (key === 'journal_emotion_analysis_enabled' && before.journal_emotion_analysis_enabled && !value) {
      ui.notify('Emotion/theme consent withdrawn and journal insights were deleted.', 'info')
    } else if (key === 'share_journal' && before.share_journal && !value) {
      ui.notify('Journal sharing turned off. Journal analysis was disabled and generated journal insights were deleted.', 'info')
    } else if (key === 'journal_analysis_enabled' && value) {
      ui.notify('Journal analysis enabled. Per-entry exclusions still apply.', 'success')
    } else if (key === 'journal_emotion_analysis_enabled' && value) {
      ui.notify('Emotion and theme consent enabled.', 'success')
    }
  } catch (error) {
    ui.notify(String(error?.message || 'Could not save AI setting.'), 'error')
  } finally {
    prefBusy.value = ''
  }
}

async function savePlanPrefs() {
  if (savingPlan.value) return
  savingPlan.value = true
  try {
    const minutes = Number(planDraft.break_minutes)
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 60) throw new Error('Break minutes must be between 0 and 60.')
    await ai.savePreferences({
      focus_window: ['morning', 'afternoon', 'evening'].includes(planDraft.focus_window) ? planDraft.focus_window : 'morning',
      break_minutes: Math.round(minutes),
      start_routine: String(planDraft.start_routine || '').slice(0, 160),
      end_routine: String(planDraft.end_routine || '').slice(0, 160),
      notify_morning_plan: Boolean(planDraft.notify_morning_plan),
      morning_plan_time: planDraft.morning_plan_time || '07:30',
      notify_evening_review: Boolean(planDraft.notify_evening_review),
      evening_review_time: planDraft.evening_review_time || '20:30'
    })
    planDirty.value = false
    syncPlanDraft()
    ui.notify('Daily planning preferences saved', 'success')
  } catch (error) {
    ui.notify(String(error?.message || 'Could not save plan preferences.'), 'error')
  } finally {
    savingPlan.value = false
  }
}

// ---------- Providers ----------

function openProvider(provider = null) {
  providerError.value = ''
  if (provider) {
    editingProviderId.value = provider.id
    editingProviderIsDefault.value = Boolean(provider.is_default)
    Object.assign(providerForm, {
      name: provider.name || 'Dawn AI Gateway',
      endpoint: provider.endpoint || '',
      model: provider.model || 'default',
      priority: Number(provider.priority) || 0,
      timeout_ms: Number(provider.timeout_ms) || 20000,
      max_retries: Number(provider.max_retries) || 0,
      enabled: Boolean(provider.enabled),
      is_default: Boolean(provider.is_default)
    })
  } else {
    editingProviderId.value = null
    editingProviderIsDefault.value = false
    Object.assign(providerForm, blankProviderForm(), { is_default: providers.value.length === 0 })
  }
  providerSheetOpen.value = true
}

async function saveProvider() {
  if (providerSaving.value) return
  providerError.value = ''
  const endpoint = String(providerForm.endpoint || '').trim()
  if (!endpoint) {
    providerError.value = 'Add the gateway URL (for example https://your-gateway.example.com).'
    return
  }
  if (!/^https:\/\//i.test(endpoint) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(endpoint)) {
    providerError.value = 'Gateway URL must use https:// (http://localhost is allowed for local development only).'
    return
  }
  if (providerForm.enabled === false && providerForm.is_default && !editingProviderId.value) {
    // Allowed: default row is created disabled by the migration; keeping it is fine.
  }
  providerSaving.value = true
  try {
    await saveAiProvider({
      name: providerForm.name || 'Dawn AI Gateway',
      endpoint,
      model: providerForm.model || 'default',
      priority: Number(providerForm.priority) || 0,
      timeout_ms: Number(providerForm.timeout_ms) || 20000,
      max_retries: Number(providerForm.max_retries ?? 1),
      enabled: Boolean(providerForm.enabled),
      is_default: editingProviderId.value ? (Boolean(providerForm.is_default) || editingProviderIsDefault.value) : Boolean(providerForm.is_default)
    }, { id: editingProviderId.value })
    providerSheetOpen.value = false
    await ai.refresh(true)
    ui.notify(editingProviderId.value ? 'Gateway updated' : 'Gateway added', 'success')
  } catch (error) {
    providerError.value = String(error?.message || 'Could not save the gateway.')
  } finally {
    providerSaving.value = false
  }
}

async function toggleProvider(provider) {
  if (providerBusyId.value) return
  providerBusyId.value = provider.id
  providerError.value = ''
  try {
    await saveAiProvider({
      name: provider.name,
      endpoint: provider.endpoint,
      model: provider.model,
      priority: provider.priority,
      timeout_ms: provider.timeout_ms,
      max_retries: provider.max_retries,
      enabled: !provider.enabled,
      is_default: Boolean(provider.is_default)
    }, { id: provider.id })
    await ai.refresh(true)
  } catch (error) {
    ui.notify(String(error?.message || 'Could not update the gateway.'), 'error')
  } finally {
    providerBusyId.value = null
  }
}

async function makeDefault(provider) {
  if (providerBusyId.value) return
  providerBusyId.value = provider.id
  try {
    await setDefaultAiProvider(provider.id)
    await ai.refresh(true)
    ui.notify(`${provider.name} is now the default gateway`, 'success')
  } catch (error) {
    ui.notify(String(error?.message || 'Could not set the default gateway.'), 'error')
  } finally {
    providerBusyId.value = null
  }
}

async function testProvider(id) {
  if (testBusyId.value) return
  testBusyId.value = id
  try {
    const result = await testAiProvider(id)
    providerTests[id] = result
    await ai.refresh(true)
    ui.notify(result.ok ? 'Gateway reachable' : result.message, result.ok ? 'success' : 'error')
  } catch (error) {
    const message = String(error?.message || 'Could not test the gateway.')
    providerTests[id] = { ok: false, message }
    ui.notify(message, 'error')
  } finally {
    testBusyId.value = null
  }
}

async function removeProvider(provider) {
  if (providerBusyId.value) return
  if (deleteConfirmId.value !== provider.id) {
    deleteConfirmId.value = provider.id
    return
  }
  providerBusyId.value = provider.id
  try {
    await deleteAiProvider(provider.id)
    deleteConfirmId.value = null
    delete providerTests[provider.id]
    await ai.refresh(true)
    ui.notify('Gateway removed', 'info')
  } catch (error) {
    ui.notify(String(error?.message || 'Could not remove the gateway.'), 'error')
  } finally {
    providerBusyId.value = null
  }
}

function testBadge(provider) {
  if (provider.test_status === 'ok') return 'badge--mint'
  if (provider.test_status === 'error') return 'badge--peach'
  return 'badge--pastel'
}
function testLabel(provider) {
  if (provider.test_status === 'ok') return 'Connection OK'
  if (provider.test_status === 'error') return 'Connection failed'
  return 'Not tested'
}
function formatWhen(value) {
  if (!value) return ''
  try {
    const date = new Date(value)
    return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
  } catch {
    return ''
  }
}

// ---------- Token ----------

async function saveToken() {
  const value = tokenInput.value.trim()
  if (!value || tokenBusy.value) return
  tokenBusy.value = true
  tokenMessage.value = ''
  try {
    const result = await setGatewayToken(value)
    tokenInput.value = ''
    tokenMessage.value = result.stored
      ? 'Token saved encrypted on this device.'
      : 'Secure persistent storage is unavailable here, so the token is kept in memory for this session only and is not written to disk.'
    await ai.refresh(true)
    ui.notify(result.stored ? 'Gateway token saved' : 'Token kept for this session only', result.stored ? 'success' : 'info')
  } catch (error) {
    ui.notify(String(error?.message || 'Could not save the token.'), 'error')
  } finally {
    tokenBusy.value = false
  }
}

async function clearToken() {
  if (tokenBusy.value) return
  tokenBusy.value = true
  try {
    await clearGatewayToken()
    tokenInput.value = ''
    tokenMessage.value = 'Gateway token removed.'
    await ai.refresh(true)
    ui.notify('Gateway token removed', 'info')
  } catch (error) {
    ui.notify(String(error?.message || 'Could not remove the token.'), 'error')
  } finally {
    tokenBusy.value = false
  }
}

// ---------- Data ----------

async function clearUsage() {
  if (usageBusy.value) return
  usageBusy.value = true
  try {
    await clearAiUsage()
    await ai.refresh(true)
    ui.notify('Usage history cleared', 'info')
  } catch (error) {
    ui.notify(String(error?.message || 'Could not clear usage history.'), 'error')
  } finally {
    usageBusy.value = false
  }
}

async function deleteGeneratedData() {
  if (deletingData.value) return
  deletingData.value = true
  try {
    await deleteAllAiGeneratedData()
    confirmDelete.value = false
    await ai.refresh(true)
    ui.notify('All AI-generated data deleted. Normal records, preferences and journal exclusions were kept.', 'success')
  } catch (error) {
    ui.notify(String(error?.message || 'Could not delete AI-generated data.'), 'error')
  } finally {
    deletingData.value = false
  }
}

onMounted(() => {
  refresh()
})
</script>

<style scoped>
.ai-status-title {
  font-size: 1.02rem;
  font-weight: 800;
  line-height: 1.3;
  color: var(--tone-ink, var(--text));
  margin-top: 2px;
  overflow-wrap: anywhere;
}
.ai-status-text {
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.5;
  color: var(--tone-ink-soft, var(--text-soft));
  margin-top: 3px;
  overflow-wrap: anywhere;
}
.ai-privacy-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 10px;
  font-size: 0.71rem;
  line-height: 1.45;
  color: var(--tone-ink-soft, var(--text-soft));
  background: rgba(255, 255, 255, 0.32);
  padding: 8px 10px;
  border-radius: 12px;
}
.row-end {
  display: flex;
  justify-content: flex-end;
}
.ai-provider-empty {
  margin-top: 10px;
  padding: 12px;
  border-radius: 16px;
  background: var(--surface-muted);
}
.ai-provider-card {
  padding: 11px;
  border-radius: 18px;
  background: var(--surface-muted);
}
.ai-provider-name {
  font-size: 0.86rem;
  font-weight: 800;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.ai-provider-endpoint {
  margin-top: 3px;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.ai-provider-test {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  margin-top: 8px;
  line-height: 1.45;
  padding: 7px 9px;
  border-radius: 11px;
  background: var(--surface);
}
.ai-provider-test--ok {
  color: var(--mint-strong);
}
.ai-provider-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 9px;
}
.ai-provider-actions .btn {
  flex-shrink: 0;
}
.ai-token-row {
  display: flex;
  gap: 7px;
  align-items: center;
  flex-wrap: wrap;
  margin-top: 9px;
}
.ai-token-row .field-input {
  flex: 1;
  min-width: 160px;
}
.ai-token-message {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 8px;
  line-height: 1.45;
}
.ai-usage-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 7px;
}
.ai-usage-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 9px 4px;
  border-radius: 14px;
  background: var(--surface-muted);
  text-align: center;
}
.ai-usage-value {
  font-size: 1rem;
  font-weight: 800;
  line-height: 1.1;
}
.ai-usage-label {
  font-size: 0.6rem;
  font-weight: 700;
  line-height: 1.25;
  color: var(--text-soft);
}
.ai-danger-zone {
  margin-top: 12px;
  padding-top: 11px;
  border-top: 1px solid var(--surface-muted);
}
.ai-confirm-box {
  margin-top: 10px;
  padding: 11px;
  border-radius: 15px;
  background: var(--surface-muted);
  box-shadow: inset 0 0 0 1.5px var(--clay);
}
.ai-provider-warning {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 11px;
  font-size: 0.71rem;
  line-height: 1.45;
  color: var(--text-soft);
  background: var(--surface-muted);
  padding: 8px 10px;
  border-radius: 12px;
}
.ai-footnote {
  line-height: 1.5;
  padding: 0 2px 8px;
}
@media (max-width: 380px) {
  .ai-usage-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
