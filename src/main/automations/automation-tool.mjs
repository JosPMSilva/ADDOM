import crypto from 'node:crypto'
import { normalizeAutomationInput } from '../../common/automations/automation-record.mjs'
import { localDateKey } from '../../common/automations/automation-schedule.mjs'
import { normalizePermissionMode } from '../../common/chat/permission-mode.mjs'
import { resolveAgentCatalogRoute } from '../moa/agent-route-catalog.mjs'
import { getSettings } from '../settings.mjs'
import { WEEKDAYS } from '../tools/tool-definitions-automations.mjs'
import * as store from './automation-store.mjs'
import { automationTurn } from './automation-turns.mjs'
import { automationRunner, automationsChanged } from './automations.mjs'

const POLICY_TYPE = 'automation_call_v1'
const MODE_WIDTH = { ask: 0, autonomy: 1, full_access: 2 }
const RUN_ACTIONS = new Set(['list', 'pause', 'end', 'worth_a_look'])
const RUN_ONLY = new Set(['end', 'worth_a_look'])
const DAY_MS = 24 * 60 * 60 * 1000
const LISTED_PROMPT_CHARS = 200
const LISTED_RUNS = 5
const MAX_NOTE = 300
const MAX_PROPOSALS = 100

// What a card shows until it is answered. "Edit first" replaces the values here, in the main process.
const proposals = new Map()

class Refusal extends Error {}
const refuse = (message) => { throw new Refusal(message) }

const has = (input, key) => input[key] !== undefined && input[key] !== null

// Some models fill every field of a tool: an empty one says nothing.
const isEmpty = (value) => value === undefined || value === null || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && value.length === 0)
const withoutEmpty = (input) => Object.fromEntries(Object.entries(input).filter(([, value]) => !isEmpty(value)))
const givenValues = (input) => {
  const given = withoutEmpty(input)
  if (given.schedule) given.schedule = withoutEmpty({ ...given.schedule, every_minutes: given.schedule.every_minutes || null })
  if (given.schedule && Object.keys(given.schedule).length === 0) delete given.schedule
  return given
}
const when = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

const ERROR_TEXT = {
  prompt_empty: 'prompt is empty.',
  prompt_too_long: 'prompt is longer than 4,000 characters.',
  model_missing: 'provider and model are missing.',
  interval_invalid: 'schedule.every_minutes must be a whole number.',
  interval_too_short: 'The shortest interval is 5 minutes.',
  interval_too_long: 'The longest interval is 7 days (10080 minutes).',
  date_invalid: 'schedule.date must be a real date as YYYY-MM-DD.',
  time_invalid: 'schedule.time must be HH:MM, 24-hour.',
  days_invalid: 'schedule.days needs at least one of mon, tue, wed, thu, fri, sat, sun.',
  schedule_invalid: 'schedule.kind must be once, interval or days.',
  time_passed: 'That time has already passed.',
  end_date_invalid: 'ends_on must be a real date as YYYY-MM-DD.',
  ends_before_first_run: 'ends_on comes before the first run.',
  stop_after_invalid: 'stop_after_minutes must be 30 or 60.',
}

const SCHEDULE_FIELDS = { once: ['date', 'time'], interval: ['every_minutes'], days: ['days', 'time'] }
const KIND_OF_FIELD = { date: 'once', every_minutes: 'interval', days: 'days' }

// "Every 2 hours" for one that ran on days often comes without kind; the field says which kind is meant.
function readKind(schedule, current) {
  const meant = Object.keys(KIND_OF_FIELD).filter((key) => has(schedule, key)).map((key) => KIND_OF_FIELD[key])
  const kind = schedule.kind ?? (meant.length === 1 ? meant[0] : current?.kind)
  const fields = SCHEDULE_FIELDS[kind]
  if (!fields) return kind
  const other = Object.keys(schedule).filter((key) => key !== 'kind' && !fields.includes(key))
  if (other.length > 0) refuse(`A schedule of kind ${kind} takes ${fields.join(' and ')}, not ${other.join(' or ')}. Kinds: once (date, time), interval (every_minutes), days (days, time).`)
  return kind
}

function readSchedule(input, current = null) {
  if (!has(input, 'schedule')) return current
  const { date, time, days, every_minutes: everyMinutes } = input.schedule
  const kind = readKind(input.schedule, current)
  const next = { ...(kind === current?.kind ? current : {}), kind }
  if (has(input.schedule, 'date')) next.date = date
  // Moving from one kind to another keeps the time of day unless a new one is given.
  next.time = time ?? current?.time
  if (has(input.schedule, 'days')) next.days = days.map((day) => WEEKDAYS.indexOf(day) + 1)
  // A new interval counts from now; the same one keeps counting from where it did.
  if (has(input.schedule, 'every_minutes') && everyMinutes !== current?.everyMinutes) Object.assign(next, { everyMinutes, from: undefined })
  return next
}

function readEffort(input, route) {
  const given = has(input, 'effort') ? String(input.effort).trim().toLowerCase() : ''
  const effort = given === 'default' || given === 'provider_default' ? '' : given
  if (effort && route?.reasoning_levels?.length > 0 && !route.reasoning_levels.includes(effort)) refuse(`${route.name} has these effort levels: ${route.reasoning_levels.join(', ')}.`)
  return effort
}

function readRoute(input, current, { routes }) {
  if (!has(input, 'model') && !has(input, 'provider')) {
    if (!has(input, 'effort')) return current
    return { ...current, effort: readEffort(input, routes?.find((route) => route.provider_id === current.providerId && route.model_id === current.model)) }
  }
  if (!routes) refuse('Another model cannot be looked up in this chat. Leave provider and model out; the user can choose one with "Edit first" on the card.')
  const { route, reason } = resolveAgentCatalogRoute(routes, { providerId: input.provider, model: input.model })
  if (!route || reason) {
    refuse(reason === 'ambiguous_route' ? 'More than one provider has that model. Pass provider too, or ask the user which one.'
      : route ? `${route.name} on ${route.provider_name} is not ready to use (${route.readiness_reason}). Ask the user to choose another model.`
        : 'No such model is set up. Ask the user for the exact model.')
  }
  return { providerId: route.provider_id, model: route.model_id, effort: readEffort(input, route) }
}

function readMode(input, current, chatMode) {
  if (!has(input, 'permission_mode')) return current
  if (MODE_WIDTH[input.permission_mode] > MODE_WIDTH[chatMode]) refuse(`This chat is in ${chatMode}, so it cannot give an automation more than that. The user can on the Automations page.`)
  return input.permission_mode
}

function checkValue(value, now) {
  const { value: checked, errors } = normalizeAutomationInput(value, { now })
  if (errors) refuse(`${errors.map(({ code }) => ERROR_TEXT[code] || code).join(' ')} It is now ${when(now)} (${localDateKey(now)}).`)
  return checked
}

const valueOf = ({ name, prompt, projectId, providerId, model, effort, schedule, endsOn, permissionMode, stopAfterMinutes }) => (
  { name, prompt, projectId, providerId, model, effort, schedule, endsOn, permissionMode, stopAfterMinutes })

function findOwn(id, projectId) {
  const automation = store.getAutomation(id)
  if (!automation || automation.projectId !== projectId) refuse('No automation of this project has that id. Call list for the ids.')
  return automation
}

function proposeCreate(input, chat, now) {
  if (!has(input, 'prompt') || !has(input, 'schedule')) refuse('create needs prompt and schedule.')
  const name = String(input.name ?? '').trim()
  if (!name) refuse('create needs a short name.')
  const same = store.listAutomations({ projectId: chat.projectId }).find((automation) => automation.name.toLowerCase() === name.toLowerCase())
  if (same) refuse(`This project already has "${same.name}" (${same.id}). Change that one, or use another name if the user wants both.`)
  const schedule = readSchedule(input)
  if (schedule.kind !== 'once' && !String(input.ends_on ?? '').trim()) {
    refuse(`A repeating automation needs ends_on. If the user did not say until when, use ${localDateKey(now + 30 * DAY_MS)} and tell them.`)
  }
  const chatMode = normalizePermissionMode(chat.permissionMode)
  return { to: checkValue({
    name, prompt: input.prompt, projectId: chat.projectId, schedule, endsOn: input.ends_on,
    ...readRoute(input, { providerId: chat.providerId, model: chat.model, effort: chat.effort }, chat),
    permissionMode: readMode(input, chatMode === 'full_access' ? 'autonomy' : chatMode, chatMode),
    stopAfterMinutes: input.stop_after_minutes ?? undefined,
  }, now) }
}

function proposeChange(input, chat, now) {
  const current = findOwn(input.id, chat.projectId)
  const chatMode = normalizePermissionMode(chat.permissionMode)
  const permissionMode = readMode(input, current.permissionMode, chatMode)
  // Otherwise a chat could have work done with more access than it has itself.
  if (MODE_WIDTH[permissionMode] > MODE_WIDTH[chatMode] && ['prompt', 'provider', 'model'].some((key) => has(input, key))) {
    refuse(`This automation runs with ${permissionMode}, more than this chat has (${chatMode}), so this chat can change when it runs but not what it does. The user can edit it on the Automations page.`)
  }
  const schedule = readSchedule(input, current.schedule)
  const endsOn = has(input, 'ends_on') ? (String(input.ends_on).trim().toLowerCase() === 'none' ? '' : input.ends_on) : current.endsOn
  if ((current.setBy === 'agent' || current.schedule.kind === 'once') && schedule.kind !== 'once' && !endsOn) {
    refuse(`Making it repeat needs ends_on. If the user did not say until when, use ${localDateKey(now + 30 * DAY_MS)} and tell them.`)
  }
  const to = checkValue({
    ...valueOf(current), schedule, endsOn, permissionMode, ...readRoute(input, { providerId: current.providerId, model: current.model, effort: current.effort }, chat),
    ...(has(input, 'name') ? { name: input.name } : {}), ...(has(input, 'prompt') ? { prompt: input.prompt } : {}),
    ...(has(input, 'stop_after_minutes') ? { stopAfterMinutes: input.stop_after_minutes } : {}),
  }, now)
  if (current.status !== 'ended' && JSON.stringify(valueOf(current)) === JSON.stringify(valueOf(to))) refuse(`"${current.name}" is already set that way; nothing to change. To remove its end date pass ends_on "none"; for the model's own effort pass effort "default".`)
  return { current, to }
}

function propose(input, chat, now) {
  const { action } = input
  const run = automationTurn(chat.threadId, chat.turnId)
  if (run && !RUN_ACTIONS.has(action)) refuse('An automation started this chat. It can only pause or end that automation, or mark this run worth_a_look.')
  if (!run && RUN_ONLY.has(action)) refuse(`${action} is only for a chat an automation started. Here, use pause or delete.`)
  if (!run && getSettings().agentSettings?.setAutomations === false) {
    refuse('The user turned off "Agents can set automations" in Settings > Agents. Tell them; they can still make one on the Automations page.')
  }
  if (run && action !== 'list') {
    if (has(input, 'id') && input.id !== run.automationId) refuse('This chat can only pause or end the automation that started it. Leave id out.')
    if (action === 'worth_a_look' && !String(input.note ?? '').trim()) refuse('worth_a_look needs note: one sentence for the user.')
    return { id: run.automationId, runId: run.runId }
  }
  if (action === 'list') return has(input, 'id') ? { id: findOwn(input.id, chat.projectId).id } : {}
  if (action === 'create') return { ...proposeCreate(input, chat, now), card: true }
  if (action === 'change') return { ...proposeChange(input, chat, now), card: true }
  const current = findOwn(input.id, chat.projectId)
  if (action === 'pause' && current.status !== 'active') refuse(`"${current.name}" is already ${current.status}.`)
  if (action === 'resume' && current.status !== 'paused') {
    refuse(`"${current.name}" is not paused.${current.status === 'ended' ? ' It has ended; change its date or ends_on to start it again.' : ''}`)
  }
  // One the user paused, or with more access than this chat, starts only on the user's yes.
  const ownStart = current.status === 'active' && MODE_WIDTH[current.permissionMode] <= MODE_WIDTH[normalizePermissionMode(chat.permissionMode)]
  return { current, card: action === 'delete' || action === 'resume' || (action === 'pause' && current.setBy !== 'agent') || (action === 'run_now' && !ownStart) }
}

/**
 * Decides one call before anything runs: refused with a reason, done at once, or shown on a card. The tool
 * saves what is worked out here, so what the user allows is exactly what they saw.
 * `chat`: { threadId, turnId, projectId, providerId, model, effort, permissionMode, routes }.
 */
export function automationCallPolicy(input, chat, { now = Date.now() } = {}) {
  const base = { type: POLICY_TYPE, toolName: 'automations', action: String(input?.action || '') }
  let call
  try {
    call = propose(givenValues(input || {}), chat, now)
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    return { ...base, policyDecision: 'deny', hardRefusal: true, reason: 'automation_refused', code: 'invalid_input', hints: [error.message] }
  }
  const { current = null, to = null, card = false } = call
  const proposal = {
    id: `automation_call_${crypto.randomUUID()}`, action: base.action, automationId: current?.id || call.id || '', updatedAt: current?.updatedAt || 0,
    from: current ? valueOf(current) : null, to, edited: false, threadId: chat.threadId, projectId: chat.projectId, runId: call.runId || '',
    startsAgain: base.action === 'change' && current?.status === 'ended',
  }
  if (!card) return { ...base, proposal, policyDecision: 'allow' }
  proposals.set(proposal.id, proposal)
  if (proposals.size > MAX_PROPOSALS) proposals.delete(proposals.keys().next().value)
  return { ...base, proposal, policyDecision: 'prompt', confirmEachTime: true }
}

/** "Edit first": the user's own values take the place of the agent's until the card is answered. */
export function editAutomationProposal(id, raw) {
  const proposal = proposals.get(String(id || ''))
  if (!proposal?.to) return { errors: [{ field: '', code: 'automation_missing' }] }
  const { value, errors } = normalizeAutomationInput(raw)
  if (errors) return { errors }
  proposals.set(proposal.id, { ...proposal, to: value, edited: true })
  return { ok: true }
}

const describeSchedule = (schedule) => (schedule.kind === 'interval' ? { kind: 'interval', every_minutes: schedule.everyMinutes }
  : schedule.kind === 'once' ? { kind: 'once', date: schedule.date, time: schedule.time }
    : { kind: 'days', days: schedule.days.map((day) => WEEKDAYS[day - 1]), time: schedule.time })

function describe(automation, { full = false } = {}) {
  const { prompt } = automation
  return {
    id: automation.id, name: automation.name, status: automation.status, schedule: describeSchedule(automation.schedule),
    ...(automation.endsOn ? { ends_on: automation.endsOn } : {}),
    ...(automation.nextRunAt ? { next_run: when(automation.nextRunAt) } : {}),
    prompt: full || prompt.length <= LISTED_PROMPT_CHARS ? prompt : `${prompt.slice(0, LISTED_PROMPT_CHARS)}… (list with id shows all of it)`,
    provider: automation.providerId, model: automation.model, ...(automation.effort ? { effort: automation.effort } : {}),
    permission_mode: automation.permissionMode, stop_after_minutes: automation.stopAfterMinutes, set_by: automation.setBy,
  }
}

const describeRun = (run) => ({ when: when(run.startedAt || run.dueAt), status: run.status, ...(run.reason ? { reason: run.reason } : {}), ...(run.detail ? { detail: run.detail } : {}) })

function list({ projectId, automationId }, now) {
  const shown = automationId ? [store.getAutomation(automationId)].filter(Boolean) : store.listAutomations({ projectId })
  return JSON.stringify({
    now: `${when(now)} (${localDateKey(now)})`,
    automations: shown.map((automation) => ({
      ...describe(automation, { full: Boolean(automationId) }), last_runs: store.listRuns(automation.id, { limit: automationId ? LISTED_RUNS : 1 }).map(describeRun),
    })),
  }, null, 1)
}

const nextRunText = ({ status, nextRunAt }) => (status === 'paused' ? 'It is still paused.' : nextRunAt ? `Next run: ${when(nextRunAt)}.` : 'It has no further run.')
const editedText = (proposal, automation) => (proposal.edited ? ` The user edited it first; it is now: ${JSON.stringify(describe(automation, { full: true }))}` : '')

/** Does what the call decided on, once allowed. */
export async function runAutomationCall(policy, input = {}, { now = Date.now() } = {}) {
  if (policy?.type !== POLICY_TYPE || !policy.proposal) throw new Error('Automations can only be set from a chat.')
  const card = policy.confirmEachTime === true
  const proposal = card ? proposals.get(policy.proposal.id) : policy.proposal
  proposals.delete(policy.proposal.id)
  if (!proposal) throw new Error('This request is too old. Call the tool again.')
  const { action, automationId, to } = proposal
  if (card && getSettings().agentSettings?.setAutomations === false) throw new Error('The user turned off "Agents can set automations" while this was waiting. Nothing changed.')
  if (action === 'list') return list(proposal, now)
  if (action === 'create') {
    const automation = store.createAutomation(checkValue(to, now), { setBy: 'agent', setByThreadId: proposal.threadId, now })
    automationsChanged()
    return `Created "${automation.name}" (${automation.id}). ${nextRunText(automation)}${editedText(proposal, automation)}`
  }
  const current = store.getAutomation(automationId)
  if (!current) throw new Error('That automation no longer exists; the user may have deleted it. Nothing changed.')
  if (card && current.updatedAt !== proposal.updatedAt) throw new Error(`"${current.name}" changed while this was waiting, so nothing was done. List it and decide again.`)
  const result = await act(proposal, { current, input, now })
  automationsChanged()
  return result
}

async function act(proposal, { current, input, now }) {
  const { id, name } = current
  switch (proposal.action) {
    case 'change': {
      const automation = store.updateAutomation(id, checkValue(proposal.to, now), { now })
      return `Changed "${automation.name}". ${nextRunText(automation)}${editedText(proposal, automation)}`
    }
    case 'pause':
      store.pauseAutomation(id, 'user', { now })
      return `Paused "${name}".`
    case 'resume':
      return `Resumed "${name}". ${nextRunText(store.resumeAutomation(id, { now }))}`
    case 'end':
      store.endAutomation(id, { now })
      return `Ended "${name}". It does not run again. Say why in your answer.`
    case 'delete':
      await automationRunner()?.stop(id)
      store.deleteAutomation(id)
      return `Deleted "${name}". The chats of its runs stay.`
    case 'worth_a_look':
      store.markRunWorthALook(proposal.runId, String(input.note).replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE))
      return 'Marked. The user is told when this run ends.'
    default: {
      const run = automationRunner()?.runNow(id)
      if (!run) throw new Error(`"${name}" could not be started.`)
      if (run.status === 'running') return `"${name}" is already running.`
      return `"${name}" starts once no chat works in this project, so after this answer ends, unless automations have used up today's time. Do not wait for it.`
    }
  }
}
