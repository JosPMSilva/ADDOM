import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  MAX_EARLIER_NOTES, MAX_NOTE_CHARS, MAX_NOTES, MAX_TASK_CHARS, MAX_TASKS, STALE_NOTE_TURNS, createTaskNotesReader, describeTaskList, readTaskList, readTaskListWithEarlierNotes,
  recordTaskListTurn, removeTaskNotes, renderTaskListForModel,
  writeTaskList,
} from '../../src/main/chat/task-list-state.mjs'
import {
  implementManagedPlan, planScopePath, readManagedPlanDocument, readPlanState, savePlanDirection, selectPlanAuthoringProfile, writeManagedPlanDocument,
} from '../../src/main/chat/plan-runtime-state.mjs'
import { createTurnStateRenderer, taskListIsStale, TURN_STATE_END_MARKER } from '../../src/main/chat/turn-state-block.mjs'
import { describeDroppedPlan, dropThreadPlan, implementThreadPlan } from '../../src/main/chat/plan-drop.mjs'
import Database from 'better-sqlite3'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { executeTool } from '../../src/main/tools/fs-tool-executor.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { resolveModeCapability } from '../../src/main/chat/turn-mode.mjs'
import { closeDb } from '../../src/main/memory/db.mjs'
import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'
import { isPlanInProgress } from '../../src/renderer/components/chat/chat-companion-plan.mjs'

// Turn State and the executor read the default store, so the whole file runs on a scratch one.
const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-task-list-'))
const previousUserData = process.env.ADDOM_USER_DATA_PATH
process.env.ADDOM_USER_DATA_PATH = userDataPath
const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-task-list-project-'))
after(() => {
  // Turn State reads the checkpoint store for the list's age, so the database is open.
  closeDb()
  if (previousUserData == null) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = previousUserData
  fs.rmSync(userDataPath, { recursive: true, force: true })
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

let threadCounter = 0
const nextThread = () => ({ threadId: `task-list-${++threadCounter}` })

const ledgerTasks = [
  { content: 'Read files 1 to 20', status: 'completed' },
  { content: 'Read files 21 to 40', status: 'in_progress' },
  { content: 'Write the SEALS line', status: 'pending' },
]

const texts = (state) => state.notes.map((note) => note.text)
const allDone = ledgerTasks.map((task) => ({ ...task, status: 'completed' }))

test('the list and its notes are stored whole and read back while open', () => {
  const scope = nextThread()
  const stored = writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['Nerys = brown from file 17'] }, scope)
  assert.deepEqual(stored.tasks, ledgerTasks)
  const read = readTaskList(projectRoot, scope)
  assert.equal(read.planId, '')
  assert.deepEqual(read.tasks, ledgerTasks)
  assert.deepEqual(read.notes.map(({ text, ageTurns }) => ({ text, ageTurns })), [{ text: 'Nerys = brown from file 17', ageTurns: 0 }])
})

// If the list vanished when it finished, the model would see only an older summary saying the work
// is outstanding, and plan it again.
test('a finished list stays in view, all done, for the rest of its turn; an empty list clears', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks }, { ...scope, turnId: 't1' })
  const finished = writeTaskList(projectRoot, { tasks: allDone }, { ...scope, turnId: 't1' })
  assert.deepEqual(finished.tasks, [], 'the dock reads tasks: a finished list is not open')
  assert.deepEqual(finished.finishedTasks, allDone)
  assert.equal(describeTaskList(finished), 'Task list finished: all 3 tasks done.')
  const block = createTurnStateRenderer(projectRoot, { ...scope, mode: 'execute', taskList: true })()
  assert.match(block, /Task list finished in this turn[^\n]*\n\[x\] Read files 1 to 20\n\[x\] Read files 21 to 40\n\[x\] Write the SEALS line\n/)
  // The next turn lets it go; a new list replaces it at once.
  recordTaskListTurn(projectRoot, { ...scope, turnId: 't2' })
  assert.equal(readTaskList(projectRoot, scope), null)
  writeTaskList(projectRoot, { tasks: allDone }, { ...scope, turnId: 't2' })
  assert.deepEqual(writeTaskList(projectRoot, { tasks: ledgerTasks }, { ...scope, turnId: 't2' }).finishedTasks, undefined)
  const cleared = writeTaskList(projectRoot, { tasks: [] }, { ...scope, turnId: 't2' })
  assert.equal(cleared, null)
  assert.equal(describeTaskList(cleared), 'Task list cleared.')
})

test('notes outlive the list: task writes never touch them; add_notes adds, remove_notes removes', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['Nerys = brown'] }, scope)
  // A finished list keeps the notes, and a second list in the same turn carries them over.
  const ended = writeTaskList(projectRoot, { tasks: allDone }, scope)
  assert.deepEqual(ended.tasks, [])
  assert.deepEqual(texts(ended), ['Nerys = brown'])
  assert.deepEqual(texts(writeTaskList(projectRoot, { tasks: ledgerTasks }, scope)), ['Nerys = brown'])
  assert.deepEqual(texts(writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['Ulric = black'] }, scope)), ['Nerys = brown', 'Ulric = black'])
  assert.deepEqual(texts(writeTaskList(projectRoot, { tasks: allDone, remove_notes: ['Nerys = brown', 'Ulric = black'] }, scope)), [])
})

// With tasks required, every note sent the list again, and the model often reworded its tasks as it
// did. Left out (or null on a strict route), the list stays.
test('tasks left out keep the list as it is, so notes can be written alone; a call with neither is refused', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['Nerys = brown'] }, { ...scope, turnId: 't1' })
  const noted = writeTaskList(projectRoot, { add_notes: ['Nerys = brown', 'Files 1–24 recorded'] }, { ...scope, turnId: 't1' })
  assert.deepEqual(noted.tasks, ledgerTasks)
  assert.deepEqual(texts(noted), ['Nerys = brown', 'Files 1–24 recorded'])
  // Empty note lists change nothing, so a call with nothing else is refused and saves nothing.
  assert.throws(() => writeTaskList(projectRoot, { tasks: null, add_notes: [], remove_notes: [] }, { ...scope, turnId: 't1' }), (error) => error.code === 'task_list_rejected')
  assert.deepEqual(readTaskList(projectRoot, scope).tasks, ledgerTasks)
  // Strict OpenAI schemas require every field, so the model keeps the list by sending tasks: null,
  // which the input check drops as if the field were left out (the description says so).
  assert.deepEqual(validateToolInput('task_list_write', { tasks: null, add_notes: ['Files 1–25 recorded'] }),
    { success: true, value: { add_notes: ['Files 1–25 recorded'] } })
  assert.throws(() => writeTaskList(projectRoot, {}, scope), (error) => error.code === 'task_list_rejected')
  assert.throws(() => writeTaskList(projectRoot, { tasks: null }, scope), (error) => error.code === 'task_list_rejected')
  // A list finished this turn stays finished when only notes follow.
  writeTaskList(projectRoot, { tasks: allDone }, { ...scope, turnId: 't1' })
  const later = writeTaskList(projectRoot, { add_notes: ['All 40 recorded'] }, { ...scope, turnId: 't1' })
  assert.deepEqual(later.tasks, [])
  assert.deepEqual(later.finishedTasks, allDone)
  assert.deepEqual(texts(later), ['Nerys = brown', 'Files 1–24 recorded', 'All 40 recorded'])
})

test('notes age by turns; an unchanged note keeps its age; finished-list notes get a prune reminder', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['old fact'] }, { ...scope, turnId: 't1' })
  recordTaskListTurn(projectRoot, { ...scope, turnId: 't2' })
  recordTaskListTurn(projectRoot, { ...scope, turnId: 't2' })
  writeTaskList(projectRoot, { tasks: allDone, add_notes: ['old fact', 'new fact'] }, { ...scope, turnId: 't2' })
  assert.deepEqual(readTaskList(projectRoot, scope).notes.map((note) => [note.text, note.ageTurns]), [['old fact', 1], ['new fact', 0]])
  const render = (turnId) => createTurnStateRenderer(projectRoot, { ...scope, turnId, mode: 'execute', taskList: true })()
  assert.match(render('t2'), /Notes \(yours[^\n]*\n- \[1 turn ago\] old fact\n- \[this turn\] new fact\nADDOM does not check notes: where a file or tool output you read says otherwise, the source is right; fix the note \(remove it and add the corrected one\)\./)
  // Each new turn ages the notes by one; the reminder comes once the newest is STALE_NOTE_TURNS old.
  for (let turn = 3; turn < 2 + STALE_NOTE_TURNS; turn += 1) assert.doesNotMatch(render(`t${turn}`), /finished task list/)
  const stale = render(`t${2 + STALE_NOTE_TURNS}`)
  assert.match(stale, new RegExp(`These notes are from a finished task list ${STALE_NOTE_TURNS} turns ago`))
})

test('the user deletes one note or clears them; the model reads the change next request', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['keep', 'drop'] }, scope)
  assert.deepEqual(texts(removeTaskNotes(projectRoot, { text: 'drop' }, scope)), ['keep'])
  assert.deepEqual(removeTaskNotes(projectRoot, { all: true }, scope).notes, [])
  writeTaskList(projectRoot, { tasks: [] }, scope)
  assert.equal(readTaskList(projectRoot, scope), null)
})

test('caps refuse oversized calls and keep the old list, while allowing multiple in-progress tasks', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks }, scope)
  const refusals = [
    { tasks: Array.from({ length: MAX_TASKS + 1 }, (_, index) => ({ content: `Task ${index}`, status: 'pending' })) },
    { tasks: ledgerTasks, add_notes: Array.from({ length: MAX_NOTES + 1 }, (_, index) => `Note ${index}`) },
    { tasks: [{ content: 'x'.repeat(MAX_TASK_CHARS + 1), status: 'pending' }] },
    { tasks: ledgerTasks, add_notes: ['y'.repeat(MAX_NOTE_CHARS + 1)] },
  ]
  for (const input of refusals) {
    assert.throws(() => writeTaskList(projectRoot, input, scope), (error) => error.code === 'task_list_rejected')
  }
  assert.deepEqual(readTaskList(projectRoot, scope).tasks, ledgerTasks)
  // Multiple tasks can be in_progress simultaneously (e.g. parallel delegated work).
  const multiActive = writeTaskList(projectRoot, {
    tasks: ledgerTasks.map((task) => ({ ...task, status: 'in_progress' })),
  }, scope)
  assert.equal(multiActive.tasks.filter((task) => task.status === 'in_progress').length, ledgerTasks.length)
  writeTaskList(projectRoot, { tasks: ledgerTasks }, scope)
  // The refusal gives the model what it needs to fix the call in one retry.
  assert.throws(() => writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['y'.repeat(MAX_NOTE_CHARS + 1)] }, scope), (error) => (
    error.message.includes(`${MAX_NOTE_CHARS + 1} characters and the limit is ${MAX_NOTE_CHARS}`)
    && error.message.includes('Nothing in this call was saved')
  ))
  // A note may be longer than a task.
  assert.ok(writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['z'.repeat(MAX_NOTE_CHARS)] }, scope))
  assert.ok(MAX_NOTE_CHARS > MAX_TASK_CHARS)
})

function approvedPlan(scope) {
  const direction = savePlanDirection(projectRoot, { summary: 'Ship the ledger.', expected_revision: 0 }, scope)
  const selected = selectPlanAuthoringProfile(projectRoot, {
    selected_profile: 'implementation',
    expected_revision: direction.plan.revision,
    expected_direction_revision: direction.plan.direction.revision,
  }, scope)
  const reviewed = writeManagedPlanDocument(projectRoot, {
    content: '# Accepted plan\n\n## Steps\n\n1. Read the files\n2. Report the seals', expected_revision: selected.plan.revision,
  }, scope)
  return implementManagedPlan(projectRoot, { expected_revision: reviewed.plan.revision }, scope).plan
}

const steps = (contents, statuses) => contents.map((content, index) => ({ content, status: statuses[index] }))
const planStatuses = (scope) => readPlanState(projectRoot, scope).plan.tasks.map((task) => task.status)

test('an approved plan starts with no steps and stays in progress until Execute writes its list', () => {
  const scope = nextThread()
  const plan = approvedPlan(scope)
  assert.deepEqual(plan.tasks, [])
  assert.equal(readTaskList(projectRoot, scope), null)
  const document = readManagedPlanDocument(projectRoot, scope)
  assert.equal(isPlanInProgress(document), true)
  // Execute is still on the plan: Turn State names the live plan document.
  assert.match(createTurnStateRenderer(projectRoot, { ...scope, mode: 'execute', taskList: true })(), /Accepted plan|Plan\.md|plan document/i)
})

test('Execute\'s list for an approved plan is copied onto the plan, in its own words, and kept once done', () => {
  const scope = nextThread()
  const plan = approvedPlan(scope)
  const read = ['Read files 1 to 40', 'Write the SEALS report']
  writeTaskList(projectRoot, { tasks: steps(read, ['in_progress', 'pending']), add_notes: ['Nerys = brown'] }, { ...scope, turnId: 't1' })
  assert.equal(readTaskList(projectRoot, scope).planId, plan.planId)
  assert.deepEqual(readPlanState(projectRoot, scope).plan.tasks.map((task) => task.content), read)
  // The plan view's progress card reads the plan document.
  assert.deepEqual(readManagedPlanDocument(projectRoot, scope).tasks.map((task) => task.status), ['in_progress', 'pending'])
  // Notes alone leave the plan's steps as they are; step_statuses moves them.
  writeTaskList(projectRoot, { add_notes: ['Nerys = brown', 'Ulric = black'] }, { ...scope, turnId: 't1' })
  assert.deepEqual(planStatuses(scope), ['in_progress', 'pending'])
  writeTaskList(projectRoot, { step_statuses: [{ step: 1, status: 'completed' }, { step: 2, status: 'completed' }] }, { ...scope, turnId: 't1' })
  assert.deepEqual(planStatuses(scope), ['completed', 'completed'])
  assert.equal(isPlanInProgress(readManagedPlanDocument(projectRoot, scope)), false)
  // The next turn lets the finished list go from the task list; the plan keeps its steps.
  recordTaskListTurn(projectRoot, { ...scope, turnId: 't2' })
  assert.equal(readTaskList(projectRoot, scope)?.finishedTasks, undefined)
  assert.deepEqual(planStatuses(scope), ['completed', 'completed'])
  // Clearing the working list does not wipe the plan's finished steps or reopen it.
  writeTaskList(projectRoot, { tasks: [] }, { ...scope, turnId: 't2' })
  assert.deepEqual(planStatuses(scope), ['completed', 'completed'])
})

test('a new direction that replaces an approved plan takes its open list with it, as plan_drop does', async () => {
  const scope = nextThread()
  const plan = approvedPlan(scope)
  writeTaskList(projectRoot, { tasks: steps(['Read the files', 'Report the seals'], ['in_progress', 'pending']), add_notes: ['Nerys = brown'] }, scope)
  const replaced = await executeTool(projectRoot, 'plan_direction_update', { summary: 'Ship a smaller ledger.', expected_revision: readPlanState(projectRoot, scope).plan.revision },
    { ...scope, mode: 'plan' })
  assert.equal(replaced.result.plan.supersedesPlanId, plan.planId)
  assert.deepEqual(readTaskList(projectRoot, scope)?.tasks || [], [])
  assert.deepEqual(texts(readTaskList(projectRoot, scope)), ['Nerys = brown'])
})

// A plan under review, with its document written: what Implement or plan_implement approves.
function reviewedPlan(scope) {
  const direction = savePlanDirection(projectRoot, { summary: 'Ship the ledger.', expected_revision: 0 }, scope)
  const selected = selectPlanAuthoringProfile(projectRoot, { selected_profile: 'implementation', expected_revision: direction.plan.revision,
    expected_direction_revision: direction.plan.direction.revision }, scope)
  return writeManagedPlanDocument(projectRoot, { content: '# Accepted plan\n\n## Steps\n\n1. Read the files', expected_revision: selected.plan.revision }, scope).plan
}

test('a list left open from earlier work leaves when the plan is approved, by Implement or by plan_implement; notes stay', async () => {
  const earlier = steps(['Old unrelated step', 'Old second step'], ['in_progress', 'pending'])
  // The Implement button.
  const button = nextThread()
  writeTaskList(projectRoot, { tasks: earlier, add_notes: ['Nerys = brown'] }, button)
  const reviewed = reviewedPlan(button)
  assert.equal(implementThreadPlan(projectRoot, { expected_revision: reviewed.revision }, button).alreadyApproved, false)
  assert.deepEqual(readTaskList(projectRoot, button)?.tasks || [], [])
  assert.deepEqual(texts(readTaskList(projectRoot, button)), ['Nerys = brown'])
  // A status write has no old list to copy onto the plan.
  assert.throws(() => writeTaskList(projectRoot, { step_statuses: [{ step: 1, status: 'completed' }] }, button), /no active steps/)
  assert.deepEqual(readPlanState(projectRoot, button).plan.tasks, [])
  // The order in chat.
  const chat = nextThread()
  writeTaskList(projectRoot, { tasks: earlier }, chat)
  reviewedPlan(chat)
  const implemented = await executeTool(projectRoot, 'plan_implement', {}, { ...chat, mode: 'execute' })
  assert.equal(implemented.result.plan.lifecycle, 'approved')
  assert.equal(readTaskList(projectRoot, chat), null)
  // A second click on the approved plan keeps the list Execute now keeps for it.
  writeTaskList(projectRoot, { tasks: steps(['Read the files'], ['in_progress']) }, chat)
  assert.equal(implementThreadPlan(projectRoot, { expected_revision: readPlanState(projectRoot, chat).plan.revision }, chat).alreadyApproved, true)
  assert.deepEqual(readTaskList(projectRoot, chat).tasks.map((task) => task.content), ['Read the files'])
})

test('clearing the list mid-build clears the open plan\'s steps; clearing after it finished leaves them', () => {
  const scope = nextThread()
  approvedPlan(scope)
  writeTaskList(projectRoot, { tasks: steps(['Phase 1', 'Phase 2'], ['completed', 'in_progress']) }, scope)
  writeTaskList(projectRoot, { tasks: [] }, scope)
  // No stale "In progress" step stays on the plan: it shows no recorded progress and is still under way.
  assert.deepEqual(readPlanState(projectRoot, scope).plan.tasks, [])
  assert.equal(isPlanInProgress(readManagedPlanDocument(projectRoot, scope)), true)
  // A new list reaches it again, up to the end; a later clear leaves the finished steps.
  writeTaskList(projectRoot, { tasks: steps(['Phase 1', 'Phase 2'], ['completed', 'completed']) }, scope)
  const finished = readPlanState(projectRoot, scope).plan
  writeTaskList(projectRoot, { tasks: [] }, scope)
  assert.equal(readPlanState(projectRoot, scope).plan.revision, finished.revision)
  assert.deepEqual(planStatuses(scope), ['completed', 'completed'])
})

test('dropping a finished plan keeps the thread\'s list and says so; dropping an open plan clears it and says so', async () => {
  const finished = nextThread()
  approvedPlan(finished)
  writeTaskList(projectRoot, { tasks: steps(['Only step'], ['completed']) }, finished)
  writeTaskList(projectRoot, { tasks: steps(['Add capitalize'], ['in_progress']) }, finished)
  const keep = await executeTool(projectRoot, 'plan_drop', {}, { ...finished, mode: 'execute' })
  assert.doesNotMatch(keep.result.note, /task list is cleared/)
  assert.match(keep.result.note, /your current task list stays/)
  assert.deepEqual(readTaskList(projectRoot, finished).tasks.map((task) => task.content), ['Add capitalize'])

  const open = nextThread()
  approvedPlan(open)
  writeTaskList(projectRoot, { tasks: steps(['Phase 1', 'Phase 2'], ['completed', 'in_progress']) }, open)
  const cleared = await executeTool(projectRoot, 'plan_drop', {}, { ...open, mode: 'execute' })
  assert.match(cleared.result.note, /the task list is cleared/)
  assert.deepEqual(readTaskList(projectRoot, open)?.tasks || [], [])
  // The side panel's Terminate gets the same answer from dropThreadPlan.
  const panel = nextThread()
  approvedPlan(panel)
  writeTaskList(projectRoot, { tasks: steps(['Only step'], ['completed']) }, panel)
  const dropped = dropThreadPlan(projectRoot, panel)
  assert.equal(dropped.taskListCleared, false)
  assert.equal(dropped.plan.lifecycle, 'superseded')
  assert.doesNotMatch(describeDroppedPlan(dropped.plan, { by: 'user', taskListCleared: dropped.taskListCleared }), /task list is cleared/)
})

test('a list over the cap is refused and leaves the approved plan as it is', () => {
  const scope = nextThread()
  const plan = approvedPlan(scope)
  const many = Array.from({ length: MAX_TASKS + 1 }, (_, index) => `Phase ${index + 1}`)
  assert.throws(() => writeTaskList(projectRoot, { tasks: steps(many, many.map((_, index) => (index ? 'pending' : 'in_progress'))) }, scope),
    new RegExp(`at most ${MAX_TASKS} tasks`))
  const after = readPlanState(projectRoot, scope).plan
  assert.equal(after.revision, plan.revision)
  assert.deepEqual(after.tasks, [])
})

test('a list written while the plan is still under review is not copied onto it', () => {
  const scope = nextThread()
  const reviewed = reviewedPlan(scope)
  writeTaskList(projectRoot, { tasks: steps(['Check the ledger'], ['in_progress']) }, scope)
  const plan = readPlanState(projectRoot, scope).plan
  assert.equal(plan.lifecycle, 'ready_for_review')
  assert.equal(plan.revision, reviewed.revision)
  assert.deepEqual(plan.tasks, [])
  assert.equal(readTaskList(projectRoot, scope).planId, '')
})

test('a helper\'s list leaves the thread\'s approved plan as it is', async () => {
  const root = nextThread()
  const plan = approvedPlan(root)
  await executeTool(projectRoot, 'task_list_write', { tasks: steps(['Helper step'], ['in_progress']) },
    { threadId: root.threadId, todoScopeKey: `moa:${root.threadId}:editor:task_1` })
  const after = readPlanState(projectRoot, root).plan
  assert.equal(after.revision, plan.revision)
  assert.deepEqual(after.tasks, [])
})

// While the plan is open, every write reaches it: a mid-build list change, a Stop and Continue, and
// the write that marks the last step done.
test('a list keeps reaching an open approved plan through stops and revisions, up to its last step', () => {
  const scope = nextThread()
  approvedPlan(scope)
  writeTaskList(projectRoot, { tasks: steps(['Phase 1', 'Phase 2'], ['in_progress', 'pending']) }, { ...scope, turnId: 't1' })
  // The turn is stopped after Phase 1; the next turn continues and revises the list.
  writeTaskList(projectRoot, { step_statuses: [{ step: 1, status: 'completed' }] }, { ...scope, turnId: 't1' })
  recordTaskListTurn(projectRoot, { ...scope, turnId: 't2' })
  writeTaskList(projectRoot, { tasks: steps(['Phase 1', 'Phase 2', 'Phase 3'], ['completed', 'in_progress', 'pending']) }, { ...scope, turnId: 't2' })
  assert.deepEqual(readPlanState(projectRoot, scope).plan.tasks.map((task) => task.content), ['Phase 1', 'Phase 2', 'Phase 3'])
  assert.equal(isPlanInProgress(readManagedPlanDocument(projectRoot, scope)), true)
  writeTaskList(projectRoot, { step_statuses: [{ step: 2, status: 'completed' }, { step: 3, status: 'completed' }] }, { ...scope, turnId: 't2' })
  assert.deepEqual(planStatuses(scope), ['completed', 'completed', 'completed'])
  assert.equal(isPlanInProgress(readManagedPlanDocument(projectRoot, scope)), false)
})

// A small follow-up task replaced a finished plan's three steps and brought the plan back to the
// header. A finished plan keeps its steps; a later list is the thread's own.
test('a finished plan keeps its steps: a later list is the thread\'s own and does not reopen it', async () => {
  const scope = nextThread()
  approvedPlan(scope)
  writeTaskList(projectRoot, { tasks: steps(['Milestone 1'], ['in_progress']) }, { ...scope, turnId: 't1' })
  writeTaskList(projectRoot, { step_statuses: [{ step: 1, status: 'completed' }] }, { ...scope, turnId: 't1' })
  const finished = readPlanState(projectRoot, scope).plan
  assert.deepEqual(finished.tasks.map((task) => [task.content, task.status]), [['Milestone 1', 'completed']])

  recordTaskListTurn(projectRoot, { ...scope, turnId: 't2' })
  const later = ['Add capitalize', 'Run the tests']
  writeTaskList(projectRoot, { tasks: steps(later, ['in_progress', 'pending']) }, { ...scope, turnId: 't2' })
  const after = readPlanState(projectRoot, scope).plan
  assert.equal(after.revision, finished.revision)
  assert.deepEqual(after.tasks, finished.tasks)
  assert.equal(isPlanInProgress(readManagedPlanDocument(projectRoot, scope)), false)
  // The dock and Turn State show it as the thread's list, not the plan's, and no plan line comes back.
  const list = readTaskList(projectRoot, scope)
  assert.equal(list.planId, '')
  assert.deepEqual(list.tasks.map((task) => task.content), later)
  const rendered = createTurnStateRenderer(projectRoot, { ...scope, mode: 'execute', taskList: true })()
  assert.match(rendered, /Task list \(yours, kept by ADDOM/)
  assert.doesNotMatch(rendered, /for the approved plan|Plan document:/)

  // Leaving the finished plan, by a new direction or a drop, keeps the thread's list.
  await executeTool(projectRoot, 'plan_direction_update', { summary: 'Plan the next release.', expected_revision: after.revision },
    { ...scope, mode: 'plan' })
  assert.deepEqual(readTaskList(projectRoot, scope).tasks.map((task) => task.content), later)
  const dropped = nextThread()
  approvedPlan(dropped)
  writeTaskList(projectRoot, { tasks: steps(['Only step'], ['completed']) }, dropped)
  writeTaskList(projectRoot, { tasks: steps(later, ['in_progress', 'pending']) }, dropped)
  assert.equal(dropThreadPlan(projectRoot, dropped).taskListCleared, false)
  assert.deepEqual(readTaskList(projectRoot, dropped).tasks.map((task) => task.content), later)
})

test('Turn State carries the open list in Execute, so a compacted history never has to', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['Nerys = brown from file 17'] }, scope)
  const block = createTurnStateRenderer(projectRoot, { ...scope, mode: 'execute', taskList: true })()
  assert.match(block, /1\. \[x\] Read files 1 to 20\n2\. \[>\] Read files 21 to 40\n3\. \[ \] Write the SEALS line\nKeep going until every task is completed[^\n]*\nNotes \([^\n]*\n- \[this turn\] Nerys = brown from file 17\n/)
  assert.ok(block.indexOf('Task list') < block.indexOf(TURN_STATE_END_MARKER))
  // Rendered from the store on each request: a later write shows on the next render.
  writeTaskList(projectRoot, { tasks: [] }, scope)
  assert.doesNotMatch(createTurnStateRenderer(projectRoot, { ...scope, mode: 'execute', taskList: true })(), /Task list/)
})

test('the switch off leaves the list out of Turn State and the tool off the list', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks }, scope)
  assert.doesNotMatch(createTurnStateRenderer(projectRoot, { ...scope, mode: 'execute', taskList: false })(), /Task list/)
  assert.doesNotMatch(createTurnStateRenderer(projectRoot, { ...scope, mode: 'plan', taskList: true })(), /Task list/)
  assert.equal(Boolean(toAISDKTools('ask', true, { taskList: false }).task_list_write), false)
  assert.equal(Boolean(toAISDKTools('ask', true).task_list_write), true)
})

test('task_list_write runs in Execute with a one-line answer; the plan workflow tools stay in Plan mode', async () => {
  const scope = nextThread()
  const outcome = await executeTool(projectRoot, 'task_list_write', { tasks: ledgerTasks, add_notes: ['a note'] }, scope)
  // One line back, not the list: the list rides in Turn State, never in the conversation.
  assert.deepEqual(outcome.result, { summary: 'Task list and notes updated. Task list: 1 of 3 done. In progress: Read files 21 to 40. 1 note.' })
  // The first sentence says what this write changed: nothing, only the notes, or the list.
  const again = await executeTool(projectRoot, 'task_list_write', { tasks: ledgerTasks }, scope)
  assert.equal(again.result.summary, 'No change: the list and notes were already like this. Task list: 1 of 3 done. In progress: Read files 21 to 40. 1 note.')
  const notesOnly = await executeTool(projectRoot, 'task_list_write', { tasks: null, add_notes: ['another note'] }, scope)
  assert.match(notesOnly.result.summary, /^Notes updated\. Task list: 1 of 3 done\./)
  const moved = ledgerTasks.map((task) => ({ ...task, status: 'completed' }))
  const done = await executeTool(projectRoot, 'task_list_write', { tasks: moved }, scope)
  assert.equal(done.result.summary, 'Task list updated. Task list finished: all 3 tasks done. 2 notes kept.')
  const doneAgain = await executeTool(projectRoot, 'task_list_write', { tasks: moved, add_notes: ['another note'] }, scope)
  assert.match(doneAgain.result.summary, /^No change: /, 'a list sent again after it ended in this turn is unchanged')
  assert.equal(resolveModeCapability('task_list_write', 'execute').allowed, true)
  assert.equal(resolveModeCapability('plan_read', 'execute').allowed, false)
})

test('a turn counts once, when its Turn State renderer is created; rendering only reads', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['fact'] }, { ...scope, turnId: 't1' })
  const render = createTurnStateRenderer(projectRoot, { ...scope, turnId: 't2', mode: 'execute', taskList: true })
  recordTaskListTurn(projectRoot, { ...scope, turnId: 't3' })
  // A render for an older turn does not count its turn again.
  assert.match(render(), /- \[2 turns ago\] fact/)
  assert.match(render(), /- \[2 turns ago\] fact/)
  // Without a turn id nothing is counted.
  createTurnStateRenderer(projectRoot, { ...scope, mode: 'execute', taskList: true })
  assert.equal(readTaskList(projectRoot, scope).notes[0].ageTurns, 2)
})

test('the same note written twice is stored once', () => {
  const scope = nextThread()
  const stored = writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['same', 'other', ' same '] }, scope)
  assert.deepEqual(texts(stored), ['same', 'other'])
})

test('the notes reader gives no notes when the plan store is unreadable', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['fact'] }, scope)
  // An invalid recovery journal makes every plan store read throw.
  fs.writeFileSync(path.join(planScopePath(projectRoot, scope), '.pending-plan-supersession.json'), '{}')
  assert.throws(() => readTaskList(projectRoot, scope))
  assert.deepEqual(createTaskNotesReader(projectRoot, scope)(), [])
})

test('the summary call reads the notes as they are when it runs', () => {
  const scope = nextThread()
  const readNotes = createTaskNotesReader(projectRoot, scope)
  assert.deepEqual(readNotes(), [])
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['Nerys = brown'] }, scope)
  assert.deepEqual(readNotes(), ['Nerys = brown'])
  writeTaskList(projectRoot, { tasks: allDone }, scope)
  assert.deepEqual(readNotes(), ['Nerys = brown'], 'an ended list keeps its notes for the summary')
})

// The user's Notes view keeps what the model replaced; the model never reads it.
test('notes the model replaces or drops are kept for the user, newest first, and never reach the model', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['Ulric = pink (file 21)', 'Nerys = brown'] }, scope)
  writeTaskList(projectRoot, { tasks: null, add_notes: ['Ulric = purple (file 8)'], remove_notes: ['Ulric = pink (file 21)'] }, scope)
  writeTaskList(projectRoot, { tasks: allDone, remove_notes: ['Nerys = brown', 'Ulric = purple (file 8)'] }, scope)
  assert.deepEqual(readTaskListWithEarlierNotes(projectRoot, scope).earlierNotes.map((note) => note.text), ['Nerys = brown', 'Ulric = purple (file 8)', 'Ulric = pink (file 21)'])
  assert.ok(readTaskListWithEarlierNotes(projectRoot, scope).earlierNotes.every((note) => note.replacedAt && note.at))
  // The model keeps only the finished list for this turn: no notes, and none of the replaced ones.
  assert.deepEqual(readTaskList(projectRoot, scope).notes, [])
  assert.doesNotMatch(createTurnStateRenderer(projectRoot, { ...scope, mode: 'execute', taskList: true })(), /Notes|Ulric|Nerys/)
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['Wenna = green'] }, scope)
  assert.doesNotMatch(createTurnStateRenderer(projectRoot, { ...scope, mode: 'execute', taskList: true })(), /Ulric|purple|pink/)
  // A note the user deletes is the user's choice, not the model's, and is not kept.
  removeTaskNotes(projectRoot, { text: 'Wenna = green' }, scope)
  assert.equal(readTaskListWithEarlierNotes(projectRoot, scope).earlierNotes.length, 3)
})

test('earlier notes keep the newest ${MAX_EARLIER_NOTES}', () => {
  const scope = nextThread()
  for (let index = 0; index <= MAX_EARLIER_NOTES + 1; index += 1) writeTaskList(projectRoot, { tasks: null, add_notes: [`note ${index}`], remove_notes: index ? [`note ${index - 1}`] : null }, scope)
  const earlier = readTaskListWithEarlierNotes(projectRoot, scope).earlierNotes
  assert.equal(earlier.length, MAX_EARLIER_NOTES)
  assert.equal(earlier[0].text, `note ${MAX_EARLIER_NOTES}`)
})

// A helper's list lives in its own scope: the tool call writes there, every request it sends shows
// it, and the root thread's list is untouched.
test('a helper keeps its own task list, shown on its requests and apart from the root thread', async () => {
  const { createHelperTaskListRenderer } = await import('../../src/main/moa/agent-task-list.mjs')
  const root = nextThread()
  writeTaskList(projectRoot, { tasks: [{ content: 'Root step', status: 'in_progress' }] }, root)
  const helperScope = `moa:${root.threadId}:reviewer:task_1`
  await executeTool(projectRoot, 'task_list_write', { tasks: [{ content: 'Read batch 1', status: 'completed' },
    { content: 'Read batch 2', status: 'in_progress' }], add_notes: ['Batch 1 codes: 01–05'] }, { threadId: root.threadId, todoScopeKey: helperScope })
  const rendered = createHelperTaskListRenderer(projectRoot, helperScope)()
  assert.match(rendered, /^\[ADDOM Turn State\]\n/)
  assert.ok(rendered.endsWith(TURN_STATE_END_MARKER))
  assert.match(rendered, /Read batch 2/)
  assert.match(rendered, /Batch 1 codes: 01–05/)
  assert.doesNotMatch(rendered, /Root step/)
  assert.deepEqual(readTaskList(projectRoot, root).tasks.map(task => task.content), ['Root step'])
  assert.equal(createHelperTaskListRenderer(projectRoot, `${helperScope}:empty`)(), '')
})

// The helper's own list reaches the next request it sends, as the root chat's does.
test('a helper that writes its task list sees it on its next request', async () => {
  const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
  const { runSingleAgent } = await import('../../src/main/moa/agent-runtime.mjs')
  const turnStates = []
  __setCreateStreamWithToolsForTests(async (_provider, _key, _messages, options) => {
    turnStates.push(String(options.requestContext?.turnState || ''))
    return turnStates.length === 1
      ? { text: '', toolCalls: [{ id: 'list', name: 'task_list_write', input: { tasks: [{ content: 'Read batch 1', status: 'in_progress' }] } }], usage: {} }
      : { text: 'Done.', toolCalls: [], usage: {} }
  })
  try {
    const result = await runSingleAgent({ task_id: 'helper_list', instruction: 'Read the batches.', outputPresentation: 'natural' },
      { providerId: 'anthropic', model: 'fixture' }, 'fixture-key', projectRoot, () => {}, undefined,
      { threadId: nextThread().threadId, delegationId: 'delegation_list', policy: { maxAgentCalls: 3 } })
    assert.equal(result.status, 'completed', result.error)
    assert.equal(turnStates[0], '')
    assert.match(turnStates[1], /\[ADDOM Turn State\][\s\S]*Read batch 1[\s\S]*\[ADDOM Turn State END\]/)
  } finally { __resetCreateStreamWithToolsForTests() }
})

// A follow-up runs the same agent conversation as a new task: its first request shows the list
// the earlier turn left, because the list belongs to the conversation.
test('a helper revived by a follow-up finds the task list its earlier turn wrote', async () => {
  const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
  const { runSingleAgent } = await import('../../src/main/moa/agent-runtime.mjs')
  const runtime = { threadId: nextThread().threadId, contextOwnerId: 'agent-context:conversation:fixture_revive', policy: { maxAgentCalls: 3 } }
  const turnStates = []
  __setCreateStreamWithToolsForTests(async (_provider, _key, _messages, options) => {
    turnStates.push(String(options.requestContext?.turnState || ''))
    return turnStates.length === 1
      ? { text: '', toolCalls: [{ id: 'list', name: 'task_list_write', input: { tasks: null, add_notes: ['Batch 1 codes: 01–05'] } }], usage: {} }
      : { text: 'Done.', toolCalls: [], usage: {} }
  })
  try {
    // Each turn runs in its own workspace view of the same project, as writing roles do.
    for (const [taskId, delegationId] of [['first_turn', 'delegation_a'], ['followup_turn', 'delegation_b']]) {
      const view = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-task-list-view-'))
      const result = await runSingleAgent({ task_id: taskId, instruction: 'Continue.', outputPresentation: 'natural' },
        { providerId: 'anthropic', model: 'fixture' }, 'fixture-key', view, () => {}, undefined,
        { ...runtime, delegationId, sourceProjectFolder: projectRoot })
      fs.rmSync(view, { recursive: true, force: true })
      assert.equal(result.status, 'completed', result.error)
    }
    assert.match(turnStates[2], /Batch 1 codes: 01–05/)
  } finally { __resetCreateStreamWithToolsForTests() }
})

test('an open list carries the closure rule; a finished one does not', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks }, scope)
  const rule = /Keep going until every task is completed, marking each one completed as it finishes\. End your turn with a task still open only when you are blocked \(name the blocker, with the question for the user\), runtime policy stops you, or the user asked you to stop there/
  const open = renderTaskListForModel(readTaskList(projectRoot, scope))
  assert.match(open, rule)
  // An open task is never offered "a later turn".
  assert.doesNotMatch(open, /later turn/)
  writeTaskList(projectRoot, { tasks: allDone }, scope)
  assert.doesNotMatch(renderTaskListForModel(readTaskList(projectRoot, scope)), rule)
})

test('the staleness reminder is one fixed sentence, shown only when the list is stale', () => {
  const scope = nextThread()
  const state = writeTaskList(projectRoot, { tasks: ledgerTasks }, scope)
  const reminder = 'You have taken 30 or more steps since you last changed this list. If it is behind your work, update it now.'
  assert.ok(!renderTaskListForModel(state).includes(reminder))
  assert.ok(renderTaskListForModel(state, { taskListStale: true }).includes(reminder))
  assert.equal(renderTaskListForModel(state, { taskListStale: true }), renderTaskListForModel(state, { taskListStale: true }))
})

test("only a task change moves the list task clock", async () => {
  const scope = nextThread()
  const first = writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['fact'] }, scope).tasksUpdatedAt
  assert.ok(first)
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.equal(writeTaskList(projectRoot, { tasks: null, add_notes: ['other fact'] }, scope).tasksUpdatedAt, first, 'a notes-only write')
  assert.equal(writeTaskList(projectRoot, { tasks: ledgerTasks }, scope).tasksUpdatedAt, first, 'the same tasks again')
  const moved = ledgerTasks.map((task, index) => (index === 1 ? { ...task, status: 'completed' } : task))
  assert.notEqual(writeTaskList(projectRoot, { tasks: moved }, scope).tasksUpdatedAt, first)
})

test('the reminder turns on at 30 tool calls after the last task change, and a task change clears it', () => {
  const db = new Database(':memory:')
  db.pragma('foreign_keys=ON')
  runMigrations(db)
  db.prepare("INSERT INTO workspace_projects (id, name, path, created_at, last_opened_at, last_worked_at) VALUES ('p', 'p', 'p', 1, 1, 1)").run()
  db.prepare("INSERT INTO chat_threads (id, project_id, title, created_at, updated_at) VALUES ('t', 'p', 'T', 1, 1)").run()
  const call = (at) => db.prepare("INSERT INTO chat_events (thread_id, kind, created_at) VALUES ('t', 'tool_pending', ?)").run(at)
  const changedAt = 10_000
  const list = { tasks: ledgerTasks, tasksUpdatedAt: new Date(changedAt).toISOString() }
  call(changedAt - 1)
  for (let index = 1; index <= 29; index += 1) call(changedAt + index)
  assert.equal(taskListIsStale('t', list, db), false, '29 calls')
  call(changedAt + 30)
  assert.equal(taskListIsStale('t', list, db), true, '30 calls')
  assert.equal(taskListIsStale('t', { ...list, tasksUpdatedAt: new Date(changedAt + 30).toISOString() }, db), false, 'after a task change')
  assert.equal(taskListIsStale('t', { ...list, tasksUpdatedAt: '' }, db), false, 'no clock, no reminder')
  db.close()
})

// Where earlier Turn State copies stay in the request, a task change alone needs no new copy:
// the task_list_write result reports it. The change key leaves the list out.
test('a task list change alone keeps the Turn State change key; the list still renders', () => {
  const scope = nextThread()
  const render = createTurnStateRenderer(projectRoot, { ...scope, turnId: 'k1', mode: 'execute', taskList: true })
  writeTaskList(projectRoot, { tasks: ledgerTasks }, { ...scope, turnId: 'k1' })
  const before = render()
  const key = render.lastChangeKey
  writeTaskList(projectRoot, { tasks: [{ ...ledgerTasks[0] }, { ...ledgerTasks[1], status: 'completed' }, { ...ledgerTasks[2], status: 'in_progress' }] }, { ...scope, turnId: 'k1' })
  const after = render()
  assert.notEqual(after, before, 'the block shows the new list')
  assert.equal(render.lastChangeKey, key)
  assert.ok(key && !key.includes('Read files 21 to 40'))
})

// A compaction can keep the row an earlier Turn State copy follows; a new checkpoint is a new
// epoch, so the copies start over with a fresh one (task list and read progress included).
test('a new checkpoint starts a new Turn State epoch and leaves the change key alone', async () => {
  const { getDb } = await import('../../src/main/memory/db.mjs')
  const scope = nextThread()
  const render = createTurnStateRenderer(projectRoot, { ...scope, turnId: 'c1', mode: 'execute', taskList: true })
  writeTaskList(projectRoot, { tasks: ledgerTasks }, { ...scope, turnId: 'c1' })
  render()
  const before = { key: render.lastChangeKey, epoch: render.lastEpoch }
  // The scratch thread has no row of its own; only the checkpoint id matters here.
  getDb().exec('PRAGMA foreign_keys = OFF')
  getDb().prepare('INSERT INTO continuity_checkpoints (id, thread_id, through_event_id, checkpoint_json, created_at) VALUES (?,?,?,?,?)')
    .run(`ckpt_${scope.threadId}`, scope.threadId, 1, '{}', Date.now())
  getDb().exec('PRAGMA foreign_keys = ON')
  render()
  assert.equal(render.lastChangeKey, before.key)
  assert.notEqual(render.lastEpoch, before.epoch)
  assert.equal(render.lastEpoch, `ckpt_${scope.threadId}`)
})

test('step_statuses updates progress by 1-based step number without retyping step wording', async () => {
  const scope = nextThread()
  approvedPlan(scope)
  writeTaskList(projectRoot, { tasks: steps(['Read the files', 'Report the seals'], ['pending', 'pending']) }, scope)
  const block = createTurnStateRenderer(projectRoot, { ...scope, mode: 'execute', taskList: true })()
  assert.match(block, /step_statuses/)
  assert.match(block, /1\. \[ \] Read the files\n2\. \[ \] Report the seals/)

  // Schema validator accepts step_statuses with null tasks/notes (strict-route convention).
  assert.deepEqual(
    validateToolInput('task_list_write', {
      tasks: null,
      step_statuses: [{ step: 1, status: 'completed' }, { step: 2, status: 'in_progress' }],
      add_notes: null,
      remove_notes: null,
    }),
    { success: true, value: { step_statuses: [{ step: 1, status: 'completed' }, { step: 2, status: 'in_progress' }] } },
  )

  // step_statuses updates approved plan progress cleanly and reports the real change via executeTool.
  const firstUpdate = await executeTool(projectRoot, 'task_list_write', {
    step_statuses: [{ step: 1, status: 'completed' }, { step: 2, status: 'in_progress' }],
    add_notes: ['Nerys = brown'],
  }, scope)
  assert.match(firstUpdate.result.summary, /^Task list and notes updated\. Task list: 1 of 2 done\. In progress: Report the seals\./)
  assert.deepEqual(readPlanState(projectRoot, scope).plan.tasks.map((task) => task.status), ['completed', 'in_progress'])

  // Repeating identical step_statuses reports No change.
  const unchanged = await executeTool(projectRoot, 'task_list_write', {
    step_statuses: [{ step: 1, status: 'completed' }],
  }, scope)
  assert.match(unchanged.result.summary, /^No change: /)

  // Out-of-range, duplicate, and disagreeing tasks+step_statuses are refused cleanly; multiple in_progress steps are allowed.
  assert.throws(
    () => writeTaskList(projectRoot, { step_statuses: [{ step: 3, status: 'completed' }] }, scope),
    (error) => error.code === 'task_list_rejected' && error.message.includes('out of range'),
  )
  assert.throws(
    () => writeTaskList(projectRoot, { step_statuses: [{ step: 1, status: 'completed' }, { step: 1, status: 'pending' }] }, scope),
    (error) => error.code === 'task_list_rejected' && error.message.includes('more than once'),
  )
  const parallel = writeTaskList(projectRoot, { step_statuses: [{ step: 1, status: 'in_progress' }, { step: 2, status: 'in_progress' }] }, scope)
  assert.deepEqual(parallel.tasks.map((task) => task.status), ['in_progress', 'in_progress'])
  writeTaskList(projectRoot, { step_statuses: [{ step: 1, status: 'completed' }, { step: 2, status: 'in_progress' }] }, scope)
  assert.throws(
    () => writeTaskList(projectRoot, {
      tasks: [{ content: 'Read the files', status: 'completed' }, { content: 'Report the seals', status: 'completed' }],
      step_statuses: [{ step: 2, status: 'in_progress' }],
    }, scope),
    (error) => error.code === 'task_list_rejected' && error.message.includes('disagree')
      && error.message.includes('never both'),
  )

  // Completing the final step via step_statuses finishes the approved plan cleanly.
  const finished = await executeTool(projectRoot, 'task_list_write', {
    step_statuses: [{ step: 2, status: 'completed' }],
  }, scope)
  assert.equal(finished.result.summary, 'Task list updated. Task list finished: all 2 tasks done. 1 note kept.')
  assert.deepEqual(readPlanState(projectRoot, scope).plan.tasks.map((task) => task.status), ['completed', 'completed'])
})

// Under strict schemas a model can send tasks and step_statuses together, in agreement.
test('a call with both tasks and step_statuses is taken when they agree and refused when they do not', async () => {
  const scope = nextThread()
  approvedPlan(scope)
  const names = ['Read the files', 'Report the seals', 'Write the summary']
  await executeTool(projectRoot, 'task_list_write', { tasks: steps(names, ['in_progress', 'pending', 'pending']) }, scope)

  // Agreeing, with the same task text: written from tasks, and the plan follows.
  const moved = await executeTool(projectRoot, 'task_list_write', {
    tasks: steps(names, ['completed', 'in_progress', 'pending']),
    step_statuses: [{ step: 1, status: 'completed' }, { step: 2, status: 'in_progress' }],
    add_notes: null,
    remove_notes: null,
  }, scope)
  assert.match(moved.result.summary, /^Task list updated\. Task list: 1 of 3 done\. In progress: Report the seals\./)
  assert.deepEqual(readPlanState(projectRoot, scope).plan.tasks.map((task) => task.status), ['completed', 'in_progress', 'pending'])

  // The same call again changes nothing and says so.
  const again = await executeTool(projectRoot, 'task_list_write', {
    tasks: steps(names, ['completed', 'in_progress', 'pending']),
    step_statuses: [{ step: 2, status: 'in_progress' }],
  }, scope)
  assert.match(again.result.summary, /^No change: /)

  // Agreeing, with a reworded and an added step: the change is reported from tasks, not "No change".
  const revised = ['Read the files', 'Report the seals by colour', 'Write the summary', 'Check the links']
  const reworded = await executeTool(projectRoot, 'task_list_write', {
    tasks: steps(revised, ['completed', 'in_progress', 'pending', 'pending']),
    step_statuses: [{ step: 2, status: 'in_progress' }],
  }, scope)
  assert.match(reworded.result.summary, /^Task list updated\. Task list: 1 of 4 done\. In progress: Report the seals by colour\./)
  assert.deepEqual(readTaskList(projectRoot, scope).tasks.map((task) => task.content), revised)

  // Disagreeing, out of range, a bad status or a step named twice: refused, nothing written.
  const before = JSON.stringify(readTaskList(projectRoot, scope).tasks)
  const refusedWith = (input, pattern) => assert.throws(() => writeTaskList(projectRoot, input, scope),
    (error) => error.code === 'task_list_rejected' && pattern.test(error.message))
  const sent = steps(revised, ['completed', 'completed', 'in_progress', 'pending'])
  refusedWith({ tasks: sent, step_statuses: [{ step: 2, status: 'in_progress' }] },
    /^tasks and step_statuses disagree: step_statuses marks step 2 in_progress, but tasks gives it completed\. Send tasks or step_statuses, never both/)
  refusedWith({ tasks: sent, step_statuses: [{ step: 5, status: 'pending' }] }, /^Step 5 is out of range: the list you sent has 4 steps \(1 to 4\)\.$/)
  refusedWith({ tasks: [], step_statuses: [{ step: 1, status: 'completed' }] }, /^Step 1 is out of range: the list you sent has no steps\.$/)
  refusedWith({ tasks: sent, step_statuses: [{ step: 3, status: 'done' }] }, /^Invalid status "done" for step 3/)
  refusedWith({ tasks: sent, step_statuses: [{ step: 2, status: 'completed' }, { step: 2, status: 'completed' }] }, /more than once/)
  assert.equal(JSON.stringify(readTaskList(projectRoot, scope).tasks), before)

  // The tool, its fields and Turn State all say to send one form or the other.
  const definition = toAISDKTools('ask', true).task_list_write
  const text = JSON.stringify(definition?.inputSchema?.jsonSchema ?? definition ?? {}) + String(definition?.description || '')
  assert.match(text, /Send tasks or step_statuses, never both/)
  assert.match(renderTaskListForModel(readTaskList(projectRoot, scope)), /send one or the other, never both, with null for the unused one/)
})

test('the dock and Notes view read the list file once, and a thread with no list reads no plan file', () => {
  const reads = []
  const readFileSync = fs.readFileSync
  const counting = (scope) => {
    reads.length = 0
    fs.readFileSync = (...args) => { reads.push(path.basename(String(args[0]))); return readFileSync(...args) }
    try { return readTaskListWithEarlierNotes(projectRoot, scope) } finally { fs.readFileSync = readFileSync }
  }

  const empty = counting(nextThread())
  assert.deepEqual(empty, { taskList: null, earlierNotes: [] })
  assert.deepEqual(reads, ['task-list.json'])

  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['Nerys = brown'] }, scope)
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: ['Nerys = brown from file 17'], remove_notes: ['Nerys = brown'] }, scope)
  const both = counting(scope)
  assert.deepEqual(both.taskList, readTaskList(projectRoot, scope))
  assert.deepEqual(both.earlierNotes.map((note) => note.text), ['Nerys = brown'])
  assert.equal(reads.filter((name) => name === 'task-list.json').length, 1)
})

// Notes change only by name, so a later turn's write cannot replace the notes of an earlier one: a
// write that does not name a note leaves it as it is.
test('a later list and its own notes keep the notes an earlier list saved', () => {
  const scope = nextThread()
  const build = ['Server on 127.0.0.1:3210', 'npm test runs 31 tests', 'Desktop app: npm run desktop']
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: build }, { ...scope, turnId: 't1' })
  writeTaskList(projectRoot, { tasks: allDone }, { ...scope, turnId: 't1' })
  // 21c: the follow-up wrote a new list with no note changes.
  const followUp = writeTaskList(projectRoot, { tasks: steps(['Run orbit doctor'], ['in_progress']), add_notes: null, remove_notes: null }, { ...scope, turnId: 't2' })
  assert.deepEqual(texts(followUp), build)
  // 21d: a closing turn saved one note of its own.
  const closing = writeTaskList(projectRoot, { tasks: steps(['Start Orbit'], ['in_progress']), add_notes: ['Started with Start-Process'] }, { ...scope, turnId: 't3' })
  assert.deepEqual(texts(closing), [...build, 'Started with Start-Process'])
  assert.deepEqual(closing.notes.slice(0, 3).map((note) => note.ageTurns), [2, 2, 2], 'kept notes keep their age')
})

test('a note change is checked as a whole: a refused call saves nothing, the list included', () => {
  const scope = nextThread()
  const full = Array.from({ length: MAX_NOTES }, (_, index) => `Note ${index}`)
  writeTaskList(projectRoot, { tasks: ledgerTasks, add_notes: full }, scope)
  const before = fs.readFileSync(path.join(planScopePath(projectRoot, scope), 'task-list.json'), 'utf8')
  const refused = (input, pattern) => {
    assert.throws(() => writeTaskList(projectRoot, input, scope), (error) => error.code === 'task_list_rejected' && pattern.test(error.message)
      && error.message.includes('Nothing in this call was saved'))
    assert.equal(fs.readFileSync(path.join(planScopePath(projectRoot, scope), 'task-list.json'), 'utf8'), before)
  }
  const moved = ledgerTasks.map((task) => ({ ...task, status: 'completed' }))
  // A thirteenth note, even with a list change in the same call.
  refused({ tasks: moved, add_notes: ['One more'] }, new RegExp(`at most ${MAX_NOTES} notes; this call would leave ${MAX_NOTES + 1}`))
  // An unknown removal, beside a valid one: the refusal lists the current notes so the model can retry.
  refused({ tasks: moved, add_notes: ['New'], remove_notes: ['Note 0', 'Note 99'] }, /does not have:\n- Note 99\n[\s\S]*The current notes are:\n- Note 0\n/)
  refused({ add_notes: ['Note 1'], remove_notes: ['Note 1'] }, /in both add_notes and remove_notes/)
  refused({ tasks: moved, add_notes: ['y'.repeat(MAX_NOTE_CHARS + 1)] }, /characters and the limit is/)
  // At the cap, a removal makes room for an addition in the same call; a note added again costs nothing.
  const swapped = writeTaskList(projectRoot, { add_notes: ['Note 1', 'Fresh'], remove_notes: ['Note 0'] }, scope)
  assert.equal(swapped.notes.length, MAX_NOTES)
  assert.deepEqual(texts(swapped).slice(-2), ['Note 11', 'Fresh'])
  assert.deepEqual(readTaskListWithEarlierNotes(projectRoot, scope).earlierNotes.map((note) => note.text), ['Note 0'])
})

test('the tool schema offers add_notes and remove_notes, not a notes set to replace', () => {
  const tool = toAISDKTools('ask', true).task_list_write
  const properties = Object.keys(tool.inputSchema?.jsonSchema?.properties || tool.parameters?.jsonSchema?.properties || tool.parameters?.properties || {})
  assert.ok(properties.includes('add_notes') && properties.includes('remove_notes'), properties.join(','))
})

test('a note is updated by removing the old text and adding the new one; a removal copied from Turn State finds its note', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: null, add_notes: ['Recorded through file 0', 'Port 3210'] }, { ...scope, turnId: 't1' })
  recordTaskListTurn(projectRoot, { ...scope, turnId: 't2' })
  recordTaskListTurn(projectRoot, { ...scope, turnId: 't3' })
  const updated = writeTaskList(projectRoot, { add_notes: ['Recorded through file 29'], remove_notes: ['- [2 turns ago] Recorded through file 0'] }, { ...scope, turnId: 't3' })
  assert.deepEqual(texts(updated), ['Port 3210', 'Recorded through file 29'])
  assert.deepEqual(texts(writeTaskList(projectRoot, { remove_notes: ['- Port 3210'] }, { ...scope, turnId: 't3' })), ['Recorded through file 29'])
})

test('a removal sent with only the age tag of its Turn State line finds its note', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: null, add_notes: ['Fetched the docs page', 'Build reached M4'] }, { ...scope, turnId: 't1' })
  recordTaskListTurn(projectRoot, { ...scope, turnId: 't2' })
  writeTaskList(projectRoot, { add_notes: ['Fresh note'] }, { ...scope, turnId: 't2' })
  const updated = writeTaskList(projectRoot, { remove_notes: ['[1 turn ago] Fetched the docs page', '[this turn] Fresh note'] }, { ...scope, turnId: 't2' })
  assert.deepEqual(texts(updated), ['Build reached M4'])
  assert.throws(() => writeTaskList(projectRoot, { remove_notes: ['[this turn] Build reached M5'] }, { ...scope, turnId: 't2' }), { code: 'task_list_rejected' })
})

test('a note whose own text starts like a Turn State line is removed by its exact text', () => {
  const scope = nextThread()
  writeTaskList(projectRoot, { tasks: null, add_notes: ['- [this turn] looks like a prefix', 'looks like a prefix'] }, scope)
  assert.deepEqual(texts(writeTaskList(projectRoot, { remove_notes: ['- [this turn] looks like a prefix'] }, scope)), ['looks like a prefix'])
})

test('taskListChange reports notes changed when remove_notes uses a Turn State prefix', async () => {
  const { taskListChange } = await import('../../src/main/chat/task-list-state.mjs')
  const before = { tasks: [], notes: [{ text: 'Recorded through file 0' }, { text: 'Port 3210' }] }
  assert.equal(taskListChange(before, { remove_notes: ['- [2 turns ago] Recorded through file 0'] }), 'notes')
  assert.equal(taskListChange(before, { remove_notes: ['- Port 3210'] }), 'notes')
  assert.equal(taskListChange(before, { remove_notes: ['- [this turn] Missing note'] }), 'none')
})
