import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import Database from 'better-sqlite3'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import * as store from '../../src/main/automations/automation-store.mjs'
import { ensureDefaultThreadInternal } from '../../src/main/workspace/workspace-store-utils.mjs'
import { listWorkspaceThreadsFromDb } from '../../src/main/workspace/workspace-thread-activity.mjs'
import { createAutomationNotices } from '../../src/renderer/components/automations/automation-notifications.mjs'
import { summarizePendingApproval } from '../../src/renderer/components/approval-attention-model.mjs'
import { pickResumeThread } from '../../src/renderer/components/project-entry-home-state.mjs'
import { automationState, dayTimeText, nextRunText, previewNextRun, runIsNew, runLabel, runsPerDayText, runSummary, scheduleText } from '../../src/renderer/components/automations/automation-text.mjs'
import useAutomationsStore from '../../src/renderer/store/useAutomationsStore.js'

const MINUTE = 60_000
const START = new Date('2026-12-28T10:00').getTime()
const english = JSON.parse(fs.readFileSync(new URL('../../src/renderer/i18n/locales/en/core.json', import.meta.url), 'utf8')).automations
const t = (key, values = {}) => {
  const text = key.replace('core:automations.', '').split('.').reduce((node, part) => node[part], english)
  assert.equal(typeof text, 'string', key)
  return text.replace(/\{\{(\w+)\}\}/g, (_, name) => values[name])
}
const say = (schedule, endsOn = '') => scheduleText({ schedule, endsOn }, t, 'en-GB')

function openStore() {
  const db = new Database(':memory:')
  runMigrations(db)
  db.prepare("INSERT INTO workspace_projects (id, path, created_at, last_opened_at, last_worked_at) VALUES ('p', 'C:/work/app', 1, 1, 1)").run()
  const { id } = store.createAutomation({ name: 'Check', prompt: 'Run the tests.', projectId: 'p', providerId: 'openai', model: 'm', effort: '', permissionMode: 'ask', stopAfterMinutes: 30, endsOn: '',
    schedule: { kind: 'interval', everyMinutes: 5, from: START } }, { now: START }, db)
  const run = (minute, chat) => {
    const { run: claimed } = store.claimDueRun(id, START + minute * MINUTE, db)
    db.prepare("INSERT INTO chat_threads (id, project_id, created_at, updated_at) VALUES (?, 'p', 1, 1)").run(chat)
    db.prepare("INSERT INTO chat_events (thread_id, turn_id, kind, content, created_at) VALUES (?, 'run', 'user_message', 'Run the tests.', 1)").run(chat)
    store.startRun(claimed.id, { threadId: chat, turnId: 'run', now: START + minute * MINUTE }, db)
    return claimed.id
  }
  const page = () => store.listAutomationsWithLastRun(db)[0]
  return { db, id, run, page }
}

test('the form previews the next valid time, respecting interval anchors, pauses and end dates', () => {
  const interval = { kind: 'interval', everyMinutes: 60 }
  const now = START + 13 * MINUTE
  assert.equal(previewNextRun({ schedule: interval }, now), now + 60 * MINUTE)
  assert.equal(previewNextRun({ schedule: { ...interval, from: START } }, now), START + 60 * MINUTE)
  assert.equal(previewNextRun({ schedule: interval, status: 'paused' }, now), null)
  assert.equal(previewNextRun({ schedule: { kind: 'days', days: [], time: '10:00' } }, now), null)
  assert.equal(previewNextRun({ schedule: { kind: 'once', date: '2026-12-28', time: '10:00' } }, now), null)
  assert.equal(previewNextRun({ schedule: { kind: 'days', days: [1], time: '10:00' }, endsOn: '2026-12-30' }, now), null)
})

test('a schedule reads as a sentence', () => {
  assert.equal(say({ kind: 'interval', everyMinutes: 5 }), 'Every 5 minutes')
  assert.equal(say({ kind: 'interval', everyMinutes: 60 }), 'Every hour')
  assert.equal(say({ kind: 'interval', everyMinutes: 120 }, '2030-01-03'), 'Every 2 hours, until 3 January 2030')
  assert.equal(say({ kind: 'interval', everyMinutes: 90 }), 'Every 90 minutes')
  assert.equal(say({ kind: 'interval', everyMinutes: 1440 }), 'Every 24 hours')
  assert.equal(say({ kind: 'interval', everyMinutes: 2880 }), 'Every 2 days')
  assert.equal(say({ kind: 'days', days: [1, 2, 3, 4, 5], time: '09:00' }), 'Weekdays at 09:00')
  assert.equal(say({ kind: 'days', days: [1, 2, 3, 4, 5, 6, 7], time: '09:00' }), 'Every day at 09:00')
  assert.equal(say({ kind: 'days', days: [6, 7], time: '18:30' }), 'Sat and Sun at 18:30')
})

test('a later day shows its hour as a time on its own does', () => {
  const later = new Date(2030, 0, 3, 8, 30).getTime()
  assert.match(nextRunText(later, t, 'de'), /\b08:30$/)
  assert.match(nextRunText(later, t, 'es'), / 8:30$/)
  assert.match(nextRunText(later, t, 'en-US'), / 8:30\sAM$/)
})

test('a row names the day beside the time while it is near, and the date once it is not', () => {
  const at = (days) => new Date(new Date().setHours(9, 0, 0, 0)).setDate(new Date().getDate() + days)
  assert.equal(dayTimeText(at(0), 'en-GB'), 'today, 09:00')
  assert.equal(dayTimeText(at(1), 'en-GB'), 'tomorrow, 09:00')
  assert.equal(dayTimeText(at(-1), 'en-GB'), 'yesterday, 09:00')
  assert.equal(dayTimeText(new Date(at(-1)).setHours(0, 0, 0, 0), 'en-GB'), 'yesterday, 00:00')
  assert.match(dayTimeText(at(3), 'en-GB'), /\d.* 09:00$/)
  assert.equal(dayTimeText(null, 'en-GB'), '')
})

test('runs a day are only told when there is more than one', () => {
  const often = (everyMinutes) => runsPerDayText({ kind: 'interval', everyMinutes }, t, 'en-GB')
  assert.equal(often(5), 'Up to 288 runs a day.')
  assert.equal(often(720), 'Up to 2 runs a day.')
  for (const minutes of [1440, 2880, 10080, NaN]) assert.equal(often(minutes), '')
})

test('a run\'s answer shows without its Markdown marks', () => {
  assert.equal(runSummary({ status: 'finished', manual: true, detail: 'The **build** command is `make`.' }, t, 'en-GB'), 'The build command is make.')
})

test('a run that is still working shows as running after a later time was skipped', () => {
  const { db, run, page } = openStore()
  const working = run(5, 'chat')
  store.claimDueRun(page().id, START + 10 * MINUTE, db)
  assert.equal(page().lastRun.status, 'skipped')
  assert.equal(page().openRun.id, working)
  assert.equal(automationState(page(), t, 'en-GB').text, 'Running now')
})

test('a one-time automation that waits for its project is not over yet', () => {
  const waiting = { status: 'ended', updatedAt: new Date(2026, 11, 29).getTime(), schedule: { kind: 'once', date: '2026-12-28', time: '10:00' }, endsOn: '', openRun: { status: 'waiting' } }
  assert.equal(automationState(waiting, t, 'en-GB').text, 'Waiting to start')
  assert.match(automationState({ ...waiting, openRun: null }, t, 'en-GB').text, /^Ended 28 December/)
  assert.equal(automationState({ status: 'ended', schedule: { kind: 'interval', everyMinutes: 5 }, endsOn: '', updatedAt: START }, t, 'en-GB').text, 'Ended')
})

test('an automation that ended early shows the day it ended, not the planned one', () => {
  const ended = { status: 'ended', schedule: { kind: 'interval', everyMinutes: 5 }, endsOn: '2027-01-31' }
  const text = (month, day) => automationState({ ...ended, updatedAt: new Date(2027, month, day, 12).getTime() }, t, 'en-GB').text
  assert.match(text(0, 5), /^Ended 5 January/)
  assert.match(text(1, 3), /^Ended 31 January/, 'ADDOM can notice it later')
})

test('a deleted chat takes its warning along', () => {
  const { db, run, page } = openStore()
  store.finishRun(run(5, 'chat'), { status: 'needs_you', reason: 'question', now: START + 6 * MINUTE }, db)
  assert.equal(page().attention.reason, 'question')
  db.prepare("DELETE FROM chat_events").run()
  db.prepare("DELETE FROM chat_threads WHERE id = 'chat'").run()
  assert.equal(page().attention, null)
})

test('marking an automation as read clears its older runs too, and leaves the one still working', () => {
  const { db, id, run, page } = openStore()
  store.finishRun(run(5, 'first'), { status: 'needs_you', reason: 'question' }, db)
  store.finishRun(run(10, 'second'), { status: 'needs_you', reason: 'question' }, db)
  const working = run(15, 'third')
  store.markRunsOpened({ threadId: 'second' }, db)
  assert.equal(page().attention.threadId, 'first', 'reading one chat brings up the one before it')
  assert.equal(store.markRunsOpened({ automationId: id }, db), true)
  assert.equal(page().attention, null)
  store.finishRun(working, { status: 'needs_you', reason: 'question' }, db)
  assert.equal(page().attention.threadId, 'third')
})

test('an automation names the project of the chat it was set in, while that chat exists', () => {
  const { db, page } = openStore()
  db.prepare("INSERT INTO chat_threads (id, project_id, created_at, updated_at) VALUES ('origin', 'p', 1, 1)").run()
  store.createAutomation({ ...page(), name: 'Asked for' }, { setBy: 'agent', setByThreadId: 'origin', now: START }, db)
  const asked = () => store.listAutomationsWithLastRun(db).find(({ name }) => name === 'Asked for')
  assert.deepEqual([asked().setByThreadId, asked().setByProjectId], ['origin', 'p'])
  db.prepare("DELETE FROM chat_threads WHERE id = 'origin'").run()
  assert.deepEqual([asked().setByThreadId, asked().setByProjectId], ['', ''])
})

test('a failure stays a failure when the run was marked worth a look', () => {
  const run = { status: 'failed', reason: 'network_unreachable', worthALook: true, detail: 'A test broke.' }
  assert.equal(runLabel(run, t).text, 'Failed')
  assert.match(runSummary(run, t, 'en-GB'), /internet/)
  assert.equal(runLabel({ ...run, status: 'finished' }, t).text, 'Worth a look')
})

test('a run stops standing out once its chat was opened or a newer run finished', () => {
  const failed = { status: 'failed', threadId: 'chat', opened: false }
  assert.equal(runIsNew(failed, []), true)
  assert.equal(runIsNew({ ...failed, opened: true }, []), false)
  assert.equal(runIsNew(failed, [{ status: 'finished' }]), false)
  assert.equal(runIsNew(failed, [{ status: 'failed' }]), true)
  assert.equal(runIsNew({ ...failed, status: 'needs_you' }, [{ status: 'finished' }]), true, 'a question still waits')
})

test('the chat list leaves out runs that ask nothing, until the user writes in one', () => {
  const { db, run } = openStore()
  store.finishRun(run(5, 'quiet'), { status: 'finished' }, db)
  store.finishRun(run(10, 'asks'), { status: 'needs_you', reason: 'question' }, db)
  store.finishRun(run(15, 'mine'), { status: 'finished' }, db)
  db.prepare("INSERT INTO chat_events (thread_id, turn_id, kind, content, created_at) VALUES ('mine', 'later', 'user_message', 'Go on.', 2)").run()
  const quiet = Object.fromEntries(listWorkspaceThreadsFromDb(db, 'p').map((thread) => [thread.id, thread.quietAutomationRun]))
  assert.deepEqual(quiet, { quiet: true, asks: false, mine: false })
})

test('a run\'s chat stays out of the list without its automation, and is in it once the user wrote while it worked', () => {
  const { db, id, run } = openStore()
  store.finishRun(run(5, 'quiet'), { status: 'finished' }, db)
  const working = run(10, 'mine')
  db.prepare("INSERT INTO chat_events (thread_id, turn_id, kind, content, created_at) VALUES ('mine', 'run', 'midturn_user_message', 'Also the docs.', 2)").run()
  store.finishRun(working, { status: 'finished' }, db)
  store.deleteAutomation(id, db)
  const quiet = Object.fromEntries(listWorkspaceThreadsFromDb(db, 'p').map((thread) => [thread.id, thread.quietAutomationRun]))
  assert.deepEqual(quiet, { quiet: true, mine: false })
  assert.notEqual(ensureDefaultThreadInternal(db, 'p').id, 'quiet')
})

test('notices: never for a normal end, and once for an outage', () => {
  const notice = createAutomationNotices()
  const ended = (run, paused = false) => notice({ automation: { providerId: 'openai' }, run, paused })
  assert.equal(ended({ status: 'finished' }), '')
  assert.equal(ended({ status: 'stopped', reason: 'user' }), '')
  assert.equal(ended({ status: 'needs_you' }), 'needsYou')
  assert.equal(ended({ status: 'failed', reason: 'error' }), 'failed')
  assert.equal(ended({ status: 'failed', reason: 'error' }, true), 'paused')
  assert.equal(ended({ status: 'finished', worthALook: true }), 'worthALook')
  assert.equal(ended({ status: 'missed' }), 'missed')
  assert.equal(ended({ status: 'failed', reason: 'account_plan_limit' }), 'failed')
  assert.equal(ended({ status: 'failed', reason: 'account_plan_limit' }), '')
  ended({ status: 'finished' })
  assert.equal(ended({ status: 'failed', reason: 'account_plan_limit' }), 'failed')
})

test('opening a project never opens a chat an automation started', () => {
  const { db, run } = openStore()
  store.finishRun(run(5, 'run-chat'), { status: 'finished' }, db)
  assert.notEqual(ensureDefaultThreadInternal(db, 'p').id, 'run-chat')
  const chats = [{ id: 'run-chat', hasPrompt: true, quietAutomationRun: true }, { id: 'mine', hasPrompt: true }]
  assert.equal(pickResumeThread({ id: 'p' }, chats).id, 'mine')
})

test('a one-time automation that never ran asks for a look until its page was read', () => {
  const { db, page } = openStore()
  const { id } = page()
  store.updateAutomation(id, { ...page(), schedule: { kind: 'once', date: '2026-12-28', time: '10:30' } }, { now: START }, db)
  const { run } = store.claimDueRun(id, START + 30 * MINUTE, db)
  store.skipRun(run.id, 'waited_too_long', { now: START + 90 * MINUTE }, db)
  assert.equal(page().attention.id, run.id)
  store.markRunsOpened({ runId: run.id }, db)
  assert.equal(page().attention, null)
  store.skipRun(store.claimManualRun(id, START + 100 * MINUTE, db).id, 'daily_limit', { now: START + 100 * MINUTE }, db)
  assert.equal(page().attention, null, 'starting it by hand is not its one time')
})

test('a waiting request about an automation is summed up by what it asks', () => {
  const policy = { type: 'automation_call_v1', action: 'change', proposal: { from: { name: 'Check' }, to: { name: 'Checks' } } }
  assert.equal(summarizePendingApproval({ toolName: 'automations', toolInput: { action: 'change' }, policy }, t), 'Change the automation “Check”?')
})

test('a run that started late names the day only when it is another one', () => {
  const at = (day, hour, minute) => new Date(2026, 11, day, hour, minute).getTime()
  const text = (startedAt) => runSummary({ status: 'finished', dueAt: at(29, 14, 26), startedAt, detail: 'Done.' }, t, 'en-GB')
  assert.match(text(at(29, 15, 9)), /^Started late, 15:09\. Done\.$/)
  assert.match(text(at(30, 8, 0)), /30 Dec.*8:00/)
})

test('the older runs stay open until another automation or view is chosen', () => {
  const { select, show, setOlderRuns } = useAutomationsStore.getState()
  const older = () => useAutomationsStore.getState().olderRuns
  select('a')
  setOlderRuns({ scrollTop: 120 })
  assert.deepEqual(older(), { scrollTop: 120 })
  select('b')
  assert.equal(older(), null)
  setOlderRuns({ scrollTop: 0 })
  show('scheduled')
  assert.equal(older(), null)
})
