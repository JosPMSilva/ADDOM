import { normalizePermissionMode } from '../chat/permission-mode.mjs'
import { nextOccurrence, normalizeEndDate, normalizeSchedule } from './automation-schedule.mjs'

export const MAX_AUTOMATION_NAME = 80
const MAX_AUTOMATION_PROMPT = 4000
/** How long all automations together may work in one day. */
export const DAILY_LIMIT_HOURS = [1, 2, 4, 8]
export const normalizeAutomationDailyLimit = (value) => (DAILY_LIMIT_HOURS.includes(Number(value)) ? Number(value) : 2)
export const STOP_AFTER_MINUTES = Object.freeze([30, 60])

// Characters nobody can see could hide instructions from the user who allows them. The first part is what
// stays: line breaks, the joiners inside an emoji, the three flags spelled with tags, and those that Arabic and Indic scripts are written with.
const HIDDEN = /([\n\t]|(?<=\p{Emoji})\ufe0f|(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f])\u200d(?=\p{Extended_Pictographic})|(?<=\u{1f3f4})\u{e0067}\u{e0062}(?:\u{e0065}\u{e006e}\u{e0067}|\u{e0073}\u{e0063}\u{e0074}|\u{e0077}\u{e006c}\u{e0073})\u{e007f}|(?<=[\p{Script_Extensions=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}])[\u200c\u200d])|[\p{Cc}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}\u2800\ufff9-\ufffb]/gu
const visible = (value) => String(value ?? '').replace(/\r\n?/g, '\n').replace(HIDDEN, (_, kept = '') => kept).trim()

/**
 * Checks what the form or an agent wants to save. Returns { value } or { errors }, where each error names
 * its field: { field: 'schedule', code: 'interval_too_short' }.
 */
export function normalizeAutomationInput(raw, { now = Date.now() } = {}) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const errors = []
  const fail = (field, code) => errors.push({ field, code })

  const prompt = visible(source.prompt)
  if (!prompt) fail('prompt', 'prompt_empty')
  else if (prompt.length > MAX_AUTOMATION_PROMPT) fail('prompt', 'prompt_too_long')
  const name = (visible(source.name).replace(/\s+/g, ' ').trim() || prompt.replace(/\s+/g, ' ')).slice(0, MAX_AUTOMATION_NAME).trim()

  const projectId = String(source.projectId ?? '').trim()
  if (!projectId) fail('project', 'project_missing')
  const providerId = String(source.providerId ?? '').trim()
  const model = String(source.model ?? '').trim()
  if (!providerId || !model) fail('model', 'model_missing')

  const { schedule, error } = normalizeSchedule(source.schedule, { now })
  if (error) fail('schedule', error)
  const end = normalizeEndDate(source.schedule?.kind === 'once' ? '' : source.endsOn)
  if (end.error) fail('endsOn', end.error)
  if (schedule && !end.error && !nextOccurrence({ schedule, endsOn: end.endsOn }, now)) {
    if (schedule.kind === 'once') fail('schedule', 'time_passed')
    else fail('endsOn', 'ends_before_first_run')
  }

  const effort = String(source.effort ?? '').trim().toLowerCase()
  const stopAfterMinutes = Number(source.stopAfterMinutes ?? STOP_AFTER_MINUTES[0])
  if (!STOP_AFTER_MINUTES.includes(stopAfterMinutes)) fail('stopAfterMinutes', 'stop_after_invalid')
  if (errors.length > 0) return { errors }
  return {
    value: {
      name, prompt, projectId, providerId, model, schedule, stopAfterMinutes,
      endsOn: end.endsOn,
      // Only a chosen level is kept; empty means the provider's own default.
      effort: effort === 'provider_default' ? '' : effort,
      permissionMode: normalizePermissionMode(source.permissionMode),
    },
  }
}

/** The stop reason of a turn ADDOM ended for its automation: how the run ended, and why. */
export const automationStopReason = ({ status, reason }) => `automation:${status}:${reason}`

export function readAutomationStop(text) {
  const [, status, reason] = /^automation:(\w+):(\w+)$/.exec(String(text || '')) || []
  return status ? { status, reason } : null
}
