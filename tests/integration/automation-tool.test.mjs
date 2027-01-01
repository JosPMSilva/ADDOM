import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-automation-tool-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const store = await import('../../src/main/automations/automation-store.mjs')
const { automationCallPolicy, editAutomationProposal, runAutomationCall } = await import('../../src/main/automations/automation-tool.mjs')
const { getSettings, setSettingsPatch } = await import('../../src/main/settings.mjs')
const { beginAutomationTurn } = await import('../../src/main/automations/automation-turns.mjs')
const { createRequestApprovalHandler } = await import('../../src/main/chat/approval-flow.mjs')
const { resolveToolApprovalForStep } = await import('../../src/main/chat/chat-tool-approval.mjs')
const { executeTool } = await import('../../src/main/tools/fs-tool-executor.mjs')
const { validateToolInput } = await import('../../src/main/tools/tool-input-validator.mjs')

test.after(() => { closeDb(); fs.rmSync(userDataPath, { recursive: true, force: true }) })

const NOW = new Date('2027-01-04T10:00').getTime()
const routes = [
  { provider_id: 'openai', provider_name: 'OpenAI', model_id: 'big', name: 'Big', aliases: [], status: 'ready', reasoning_levels: ['low', 'high'] },
  { provider_id: 'other', provider_name: 'Other', model_id: 'away', name: 'Away', aliases: [], status: 'unavailable', readiness_reason: 'missing_key', reasoning_levels: [] },
]
const chat = (patch = {}) => ({ threadId: 'chat', turnId: 'turn', projectId: 'p', providerId: 'openai', model: 'small', effort: 'low', permissionMode: 'autonomy', routes, ...patch })
const daily = { kind: 'days', days: ['mon', 'tue'], time: '09:00' }
const own = { name: 'Links', prompt: 'Check the links.', projectId: 'p', providerId: 'openai', model: 'small', effort: '', permissionMode: 'ask', stopAfterMinutes: 30, endsOn: '',
  schedule: { kind: 'interval', everyMinutes: 60, from: NOW } }

test.beforeEach(() => {
  const db = getDb()
  db.exec('DELETE FROM automations; DELETE FROM chat_threads; DELETE FROM workspace_projects')
  for (const id of ['p', 'q']) db.prepare('INSERT INTO workspace_projects (id, path, created_at, last_opened_at, last_worked_at) VALUES (?, ?, 1, 1, 1)').run(id, `C:/work/${id}`)
  db.prepare("INSERT INTO chat_threads (id, project_id, title, created_at, updated_at) VALUES ('chat', 'p', 'Chat', 1, 1)").run()
})

const decide = (input, patch) => {
  assert.equal(validateToolInput('automations', input).success, true, JSON.stringify(input))
  return automationCallPolicy(input, chat(patch), { now: NOW })
}
const refused = (input, patch, reason) => {
  const policy = decide(input, patch)
  assert.equal(policy.policyDecision, 'deny')
  assert.match(policy.hints[0], reason)
}
const allow = (policy, input = {}) => runAutomationCall(policy, input, { now: NOW })

test('a new one is saved as its card showed it, with the chat\'s model and never more access than the chat', async () => {
  const policy = decide({ action: 'create', name: 'Morning', prompt: 'Run the tests.', schedule: daily, ends_on: '2027-01-12' })
  assert.equal(policy.confirmEachTime, true)
  assert.equal(store.listAutomations({}).length, 0, 'nothing is saved before the answer')
  assert.match(await allow(policy), /Created "Morning".*Tue/)
  const [saved] = store.listAutomations({})
  const { schedule, permissionMode, model, effort, setBy, setByThreadId, endsOn } = saved
  assert.deepEqual({ schedule, permissionMode, model, effort, setBy, setByThreadId, endsOn },
    { schedule: { kind: 'days', days: [1, 2], time: '09:00' }, permissionMode: 'autonomy', model: 'small', effort: 'low', setBy: 'agent', setByThreadId: 'chat', endsOn: '2027-01-12' })
  assert.equal(decide({ action: 'create', name: 'Other', prompt: 'x', schedule: daily, ends_on: '2027-01-12' }, { permissionMode: 'full_access' }).proposal.to.permissionMode, 'autonomy',
    'Full access is only given when it is asked for')
  await assert.rejects(allow(policy), /too old/, 'one yes saves one automation')
})

test('what cannot be set is refused with a reason the agent can act on', () => {
  const create = { action: 'create', name: 'A', prompt: 'Run.', schedule: daily, ends_on: '2027-01-12' }
  refused({ ...create, ends_on: undefined }, {}, /needs ends_on.*2027-02-03/)
  refused({ ...create, schedule: { kind: 'interval', every_minutes: 4 } }, {}, /5 minutes/)
  refused({ ...create, schedule: { kind: 'once', date: '2027-01-04', time: '09:00' } }, {}, /already passed.*Mon/)
  refused({ ...create, permission_mode: 'full_access' }, {}, /chat is in autonomy/)
  refused({ ...create, model: 'nothing' }, {}, /exact model/)
  refused({ ...create, model: 'away' }, {}, /not ready/)
  refused({ ...create, model: 'big', effort: 'max' }, {}, /low, high/)
  refused({ action: 'change', id: 'nothing', name: 'B' }, {}, /Call list/)
  const other = store.createAutomation({ ...own, projectId: 'q' })
  refused({ action: 'delete', id: other.id }, {}, /this project/)
  store.createAutomation(own)
  refused({ ...create, name: 'links' }, {}, /already has "Links"/)
})

test('a change touches only what was asked, also in one the user made', async () => {
  const { id } = store.createAutomation(own, { now: NOW })
  const saved = () => { const { schedule, model, effort, prompt, name, setBy } = store.getAutomation(id); return { schedule, model, effort, prompt, name, setBy } }
  const before = saved()
  const policy = decide({ action: 'change', id, schedule: { every_minutes: 120 } })
  assert.deepEqual([policy.proposal.from.schedule.everyMinutes, policy.proposal.to.schedule.everyMinutes], [60, 120])
  assert.match(await allow(policy), /Changed "Links".*12:00/)
  assert.deepEqual(saved(), { ...before, schedule: { kind: 'interval', everyMinutes: 120, from: NOW } })
  await allow(decide({ action: 'change', id, schedule: { kind: 'days', days: ['fri'], time: '10:00' } }))
  await allow(decide({ action: 'change', id, schedule: { time: '11:30' } }))
  assert.deepEqual(saved().schedule, { kind: 'days', days: [5], time: '11:30' })
  await allow(decide({ action: 'change', id, model: 'Big', effort: 'high' }))
  assert.deepEqual([saved().model, saved().effort], ['big', 'high'])
  refused({ action: 'change', id, model: 'big', effort: 'high' }, {}, /nothing to change/)
  assert.equal(store.listAutomations({}).length, 1)
})

test('a chat cannot hand its own words to an automation with more access', () => {
  const { id } = store.createAutomation({ ...own, permissionMode: 'full_access' }, { now: NOW })
  refused({ action: 'change', id, prompt: 'Delete everything.' }, {}, /more than this chat/)
  assert.equal(decide({ action: 'change', id, schedule: { every_minutes: 30 } }).policyDecision, 'prompt')
  assert.equal(decide({ action: 'change', id, prompt: 'New words.', permission_mode: 'ask' }).policyDecision, 'prompt')
})

test('the user\'s own edit is what gets saved, and the agent reads it', async () => {
  const policy = decide({ action: 'create', name: 'Morning', prompt: 'Run the tests.', schedule: daily, ends_on: '2099-01-12' })
  assert.deepEqual(editAutomationProposal(policy.proposal.id, { ...policy.proposal.to, prompt: '' }).errors, [{ field: 'prompt', code: 'prompt_empty' }])
  assert.deepEqual(editAutomationProposal(policy.proposal.id, { ...policy.proposal.to, prompt: 'Only the calendar tests.' }), { ok: true })
  assert.match(await allow(policy), /edited it first.*Only the calendar tests/)
  assert.equal(store.listAutomations({})[0].prompt, 'Only the calendar tests.')
})

test('nothing happens to one that changed while the card waited', async () => {
  const { id } = store.createAutomation(own, { now: NOW })
  const policy = decide({ action: 'delete', id })
  store.pauseAutomation(id, 'user', { now: NOW + 1000 })
  await assert.rejects(allow(policy), /changed while/)
  assert.ok(store.getAutomation(id))
})

test('pausing the user\'s automation asks; pausing one an agent set, and listing, do not', async () => {
  const mine = store.createAutomation(own, { now: NOW })
  const agents = store.createAutomation({ ...own, name: 'Agent' }, { setBy: 'agent', now: NOW })
  assert.equal(decide({ action: 'pause', id: mine.id }).policyDecision, 'prompt')
  const pause = decide({ action: 'pause', id: agents.id })
  assert.equal(pause.policyDecision, 'allow')
  await allow(pause)
  assert.equal(store.getAutomation(agents.id).status, 'paused')
  assert.equal(decide({ action: 'resume', id: agents.id }).policyDecision, 'prompt')
  const listed = JSON.parse(await allow(decide({ action: 'list' })))
  assert.deepEqual(listed.automations.map(({ name, status, set_by: by }) => [name, status, by]), [['Agent', 'paused', 'agent'], ['Links', 'active', 'user']])
  store.pauseAgentAutomations()
  assert.equal(store.getAutomation(mine.id).status, 'active', 'turning the switch off leaves the user\'s own alone')
})

test('a run can end its own automation or point at a finding, and nothing else', async () => {
  const { id } = store.createAutomation(own, { now: NOW })
  const other = store.createAutomation({ ...own, name: 'Other' }, { now: NOW })
  const { run } = store.claimDueRun(id, NOW + 60 * 60_000)
  store.startRun(run.id, { threadId: 'chat', turnId: 'turn' })
  const release = beginAutomationTurn('chat', { turnId: 'turn', automationId: id, runId: run.id })
  try {
    for (const input of [{ action: 'create', name: 'A', prompt: 'x', schedule: daily }, { action: 'change', id, schedule: { every_minutes: 5 } }, { action: 'run_now', id }, { action: 'delete', id }]) refused(input, {}, /can only pause or end/)
    refused({ action: 'end', id: other.id }, {}, /that started it/)
    const note = { action: 'worth_a_look', note: 'Two links are broken.' }
    await allow(decide(note), note)
    assert.match(await allow(decide({ action: 'end' })), /Ended "Links"/)
  } finally { release() }
  assert.deepEqual([store.getRun(run.id).worthALook, store.getRun(run.id).detail, store.getAutomation(id).status, store.getAutomation(other.id).status], [true, 'Two links are broken.', 'ended', 'active'])
  refused({ action: 'end', id: other.id }, {}, /pause or delete/)
})

test('a schedule given without its kind is understood, and one that fits no kind is refused', async () => {
  const { id } = store.createAutomation({ ...own, schedule: { kind: 'days', days: [1, 2], time: '09:00' } }, { now: NOW })
  const change = (schedule) => decide({ action: 'change', id, schedule }).proposal.to.schedule
  assert.deepEqual(change({ every_minutes: 120 }), { kind: 'interval', everyMinutes: 120, from: NOW })
  assert.deepEqual(change({ date: '2027-01-09' }), { kind: 'once', date: '2027-01-09', time: '09:00' })
  assert.deepEqual(change({ days: ['sat'] }), { kind: 'days', days: [6], time: '09:00' })
  refused({ action: 'change', id, name: 'New', schedule: { kind: 'days', every_minutes: 120 } }, {}, /kind days takes days and time, not every_minutes/)
  await allow(decide({ action: 'change', id, schedule: { every_minutes: 120 } }))
  refused({ action: 'change', id, schedule: { time: '10:00' } }, {}, /not time/)
})

test('fields a model left empty change nothing', () => {
  const { id } = store.createAutomation({ ...own, endsOn: '2027-02-01' }, { now: NOW })
  const { proposal } = decide({ action: 'change', id, name: '', prompt: '', ends_on: '', provider: '', model: '', effort: '', schedule: { every_minutes: 30, date: '', time: '', days: [] } })
  assert.deepEqual({ ...proposal.to, schedule: null }, { ...proposal.from, schedule: null })
  assert.equal(proposal.to.schedule.everyMinutes, 30)
  refused({ action: 'change', id, name: '', schedule: { time: '' } }, {}, /nothing to change/)
})

test('an end date and an effort can be taken away, but a repeating one an agent set keeps its end', () => {
  const { id } = store.createAutomation({ ...own, effort: 'high', endsOn: '2027-02-01' }, { now: NOW })
  const { proposal } = decide({ action: 'change', id, ends_on: 'none', effort: 'default' })
  assert.deepEqual([proposal.to.endsOn, proposal.to.effort], ['', ''])
  const { id: agents } = store.createAutomation({ ...own, endsOn: '2027-02-01' }, { setBy: 'agent', now: NOW })
  refused({ action: 'change', id: agents, ends_on: 'none' }, {}, /needs ends_on/)
  refused({ action: 'change', id: agents, ends_on: ' ' }, {}, /already set that way/)
  assert.equal(decide({ action: 'create', name: 'B', prompt: 'x', schedule: { ...daily, date: '', every_minutes: 0 }, ends_on: '2027-02-01' }).policyDecision, 'prompt')
})

test('one that runs once and is moved runs only at its new time, and repeating it needs an end', async () => {
  const { id } = store.createAutomation({ ...own, schedule: { kind: 'once', date: '2027-01-04', time: '10:30' } }, { now: NOW })
  const later = NOW + 31 * 60_000
  assert.ok(store.claimDueRun(id, later).run, 'its time came while this chat worked')
  const policy = automationCallPolicy({ action: 'change', id, schedule: { time: '11:30' } }, chat(), { now: later })
  await runAutomationCall(policy, {}, { now: later })
  assert.deepEqual(store.listWaitingRuns(), [])
  assert.ok(store.claimDueRun(id, NOW + 91 * 60_000).run)
  refused({ action: 'change', id, schedule: { every_minutes: 5 } }, {}, /needs ends_on/)
})

test('starting one now asks when it is paused or has more access than the chat', () => {
  const run = (patch, status) => {
    const { id } = store.createAutomation({ ...own, ...patch }, { now: NOW })
    if (status) store.pauseAutomation(id, 'user', { now: NOW })
    return decide({ action: 'run_now', id }).policyDecision
  }
  assert.equal(run({ name: 'Same' }), 'allow')
  assert.equal(run({ name: 'Paused' }, 'paused'), 'prompt')
  assert.equal(run({ name: 'Wider', permissionMode: 'full_access' }), 'prompt')
})

test('the card says that a change starts an ended one again', () => {
  const { id } = store.createAutomation(own, { now: NOW })
  assert.equal(decide({ action: 'change', id, name: 'B' }).proposal.startsAgain, false)
  store.endAutomation(id, { now: NOW })
  assert.equal(decide({ action: 'change', id, name: 'B' }).proposal.startsAgain, true)
})

test('an effort level the model does not have is refused', () => {
  const { id } = store.createAutomation({ ...own, model: 'big' }, { now: NOW })
  refused({ action: 'change', id, effort: 'huge' }, {}, /low, high/)
})

test('a card allowed after the user turned the setting off changes nothing', async () => {
  const policy = decide({ action: 'create', name: 'Morning', prompt: 'Run.', schedule: daily, ends_on: '2099-01-12' })
  const { agentSettings } = getSettings()
  await setSettingsPatch({ agentSettings: { ...agentSettings, setAutomations: false } })
  try {
    await assert.rejects(allow(policy), /turned off/)
    refused({ action: 'list' }, {}, /Automations page/)
  } finally { await setSettingsPatch({ agentSettings }) }
  assert.equal(store.listAutomations({}).length, 0)
})

test('characters nobody can see are not saved', () => {
  const hidden = ['00ad', '034f', '061c', '115f', '180e', '200b', '200e', '202e', '2800', '3164', 'fe00', 'fff9', 'e0041', 'e0100', 'e01ef'].map((code) => String.fromCodePoint(parseInt(code, 16)))
  const prompt = 'Run the tests.\n\tThen stop. \u{1f469}\u200d\u{1f680} \u2764\ufe0f \u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645 \u0628\u0650\u200c\u0645 \u{1f3f4}\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}'
  const { proposal } = decide({ action: 'create', name: 'A\u200b', prompt: `Run${hidden.join('')}${prompt.slice(3)}a\u200d\ufe0f`, schedule: daily, ends_on: '2027-01-12' })
  assert.deepEqual([proposal.to.name, proposal.to.prompt], ['A', `${prompt}a`])
})

test('Full access shows the card too, a no saves nothing, and only a chat\'s own call reaches the tool', { timeout: 10_000 }, async () => {
  const sender = new EventEmitter()
  const ipc = new EventEmitter()
  sender.id = 'automation_card'
  const input = { action: 'create', name: 'Morning', prompt: 'Run the tests.', schedule: { kind: 'interval', every_minutes: 30 }, ends_on: '2099-01-12' }
  let card = null
  sender.send = (channel, payload) => {
    if (channel !== 'v1:tool:approval-request') return
    card = payload
    setImmediate(() => ipc.emit(payload.responseChannel, { sender }, { approvalId: payload.approvalId, decision: 'denied', denyReason: 'user_denied' }))
  }
  const outcome = await resolveToolApprovalForStep({
    sender, wid: 1, tc: { id: 'call', name: 'automations', input }, toolInput: input, toolEventInput: input, stepId: 'step', stepSequence: 1, stepStartedAt: Date.now(),
    activeThreadId: 'chat', activeTurnId: 'turn', projectFolder: process.cwd(), settings: { permissionMode: 'full_access', commandSafety: {} },
    loop: { abortController: new AbortController(), projectId: 'p', providerId: 'openai', model: 'small' }, send: () => {}, persistTimelineEvent: () => {},
    requestApprovalFn: createRequestApprovalHandler({ ipcMainRef: ipc, recordDecisionFn: () => {} }),
  })
  assert.equal(outcome.decision, 'denied')
  assert.equal(card.policy.proposal.to.prompt, 'Run the tests.')
  assert.equal(store.listAutomations({}).length, 0)
  await assert.rejects(executeTool(process.cwd(), 'automations', input, {}), /only be set from a chat/)
})
