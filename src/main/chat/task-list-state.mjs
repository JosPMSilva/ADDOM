import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { planScopePath, readPlanState, syncApprovedPlanTasks } from './plan-runtime-state.mjs'
import { isApprovedPlanFinished } from '../../common/chat/managed-plan-progress.mjs'
import { renameWithRetry } from '../tools/rename-with-retry.mjs'

// The thread's task list and notes: the steps the model is working through, and short facts it
// must not lose. ADDOM holds both outside the conversation and shows them to the model on every
// request (Turn State), so compaction never summarizes or drops them. Every change is still a
// recorded tool call, so earlier versions stay searchable in the conversation.
// Notes belong to the thread, not to one list: finishing or replacing a list keeps them, and they
// stay until the model removes them by name or the user deletes them. A write adds or removes notes;
// it never replaces the set, so a later list cannot drop the notes an earlier one saved.
export const MAX_TASKS = 20
export const MAX_NOTES = 12
export const MAX_TASK_CHARS = 200
export const MAX_NOTE_CHARS = 1_200
// Notes of a finished list left untouched this many turns get a reminder to prune them.
export const STALE_NOTE_TURNS = 3
// Notes the model removed, newest first, kept for the user's Notes view only. The model never reads
// them: superseded claims beside the current ones invite it to re-check them.
export const MAX_EARLIER_NOTES = 50
// Tool calls since the last task change after which the model is reminded to check its list.
export const STALE_TASK_LIST_STEPS = 30
const STATUSES = new Set(['pending', 'in_progress', 'completed'])
const FILE_NAME = 'task-list.json'

function filePath(projectRoot, options) {
  return path.join(planScopePath(projectRoot, options), FILE_NAME)
}

function readFile(projectRoot, options) {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath(projectRoot, options), 'utf8'))
    return raw && typeof raw === 'object' ? raw : null
  } catch {
    return null
  }
}

function writeFile(projectRoot, options, value) {
  const target = filePath(projectRoot, options)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const temporary = `${target}.${process.pid}.${crypto.randomUUID()}.tmp`
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    renameWithRetry(temporary, target)
  } finally {
    try { fs.rmSync(temporary, { force: true }) } catch { /* best effort */ }
  }
}

function removeFile(projectRoot, options) {
  try { fs.rmSync(filePath(projectRoot, options), { force: true }) } catch { /* best effort */ }
}

function cleanTasks(tasks = []) {
  return (Array.isArray(tasks) ? tasks : []).map((task) => ({
    content: String(task?.content || '').trim(),
    status: STATUSES.has(task?.status) ? task.status : 'pending',
  })).filter((task) => task.content)
}

// Exact duplicates collapse to the first: the Notes view keys rows by text, and a delete would remove both.
function cleanNoteTexts(notes = []) {
  return [...new Set((Array.isArray(notes) ? notes : []).map((note) => String(note || '').trim()).filter(Boolean))]
}

// Stored notes: { text, turn, at }. `turn` is the store's turn count when the note was last written.
function storedNotes(stored) {
  return (Array.isArray(stored?.notes) ? stored.notes : []).map((note) => ({
    text: String(note?.text || '').trim(),
    turn: Number.isInteger(note?.turn) ? note.turn : 1,
    at: String(note?.at || ''),
  })).filter((note) => note.text)
}

// Earlier notes: { text, at, replacedAt }. `at` is when the note was written, `replacedAt` when a write removed it.
function storedEarlierNotes(stored) {
  return (Array.isArray(stored?.earlierNotes) ? stored.earlierNotes : []).map((note) => ({
    text: String(note?.text || '').trim(),
    at: String(note?.at || ''),
    replacedAt: String(note?.replacedAt || ''),
  })).filter((note) => note.text)
}

function turnCount(stored) {
  return Number.isInteger(stored?.turn) && stored.turn > 0 ? stored.turn : 1
}

// A list whose every task is done has ended, as has an empty one.
function isOpen(tasks) {
  return tasks.length > 0 && tasks.some((task) => task.status !== 'completed')
}

// The thread's open approved plan, if any. Execute keeps the list for it, and each change to the list
// is copied onto the plan, which shows it as the plan's progress. Once the plan has finished, a later
// list is the thread's own: the plan keeps the steps it finished with.
function approvedPlan(projectRoot, options) {
  const { plan } = readPlanState(projectRoot, options)
  return plan?.lifecycle === 'approved' && !isApprovedPlanFinished(plan) ? plan : null
}

// A list finished in this turn stays in view for the model, all done, until the turn ends or a new
// list starts. Without it, the model may have only an older summary saying the work is outstanding,
// and plan it again.
function finishedThisTurn(stored) {
  return Number.isInteger(stored?.finishedTurn) && stored.finishedTurn === turnCount(stored) ? cleanTasks(stored.finishedTasks) : []
}

// `readPlan` runs only for a list or notes to show: a thread with neither never reads its plan files.
function shape(stored, readPlan) {
  const tasks = cleanTasks(stored?.tasks)
  const turn = turnCount(stored)
  const notes = storedNotes(stored).map((note) => ({ ...note, ageTurns: Math.max(0, turn - note.turn) }))
  const finishedTasks = isOpen(tasks) ? [] : finishedThisTurn(stored)
  if (!isOpen(tasks) && notes.length === 0 && finishedTasks.length === 0) return null
  return { planId: readPlan()?.planId || '', tasks: isOpen(tasks) ? tasks : [], notes, turn, updatedAt: String(stored?.updatedAt || ''), tasksUpdatedAt: String(stored?.tasksUpdatedAt || ''),
    ...(finishedTasks.length ? { finishedTasks } : {}) }
}

/**
 * The thread's open list and notes, or null when it has neither. `tasks` is empty once the list
 * has ended. `planId` names the approved plan the list is kept for. Each note carries `ageTurns`.
 * `finishedTasks` is the list that ended in this turn (for the model only; the dock shows `tasks`).
 */
export function readTaskList(projectRoot, options = {}) {
  return shape(readFile(projectRoot, options), () => approvedPlan(projectRoot, options))
}

/**
 * The list and the earlier notes, from one read of the thread's file, for the dock and the Notes view. Earlier
 * notes are the ones the model removed, newest first; they are never part of Turn State.
 */
export function readTaskListWithEarlierNotes(projectRoot, options = {}) {
  const stored = readFile(projectRoot, options)
  return { taskList: shape(stored, () => approvedPlan(projectRoot, options)), earlierNotes: storedEarlierNotes(stored) }
}

// The thread's note texts for a summary call, read when the summary runs, so a note written
// earlier in the same turn counts.
export function createTaskNotesReader(projectRoot, { threadId = '' } = {}) {
  return () => {
    try { return readTaskList(projectRoot, { threadId })?.notes.map((note) => note.text) || [] }
    // Notes are optional in a summary; an unreadable store must not fail the compaction and the turn.
    catch { return [] }
  }
}

function refuse(message) {
  const error = new Error(message)
  error.code = 'task_list_rejected'
  throw error
}

function check(tasks) {
  if (tasks.length > MAX_TASKS) refuse(`The task list holds at most ${MAX_TASKS} tasks; this call had ${tasks.length}. Merge or remove tasks and send the whole list again.`)
  const longTask = tasks.find((task) => task.content.length > MAX_TASK_CHARS)
  if (longTask) refuse(`Each task is at most ${MAX_TASK_CHARS} characters; shorten "${longTask.content.slice(0, 60)}…".`)
}

const quoteNotes = (texts) => texts.map((text) => `- ${text}`).join('\n')

// Turn State shows each note as "- [2 turns ago] text" and a refusal lists "- text". A removal
// copied with that line's prefix, or with only its age tag ("[this turn] text"), names the note
// after it: the prefix is ADDOM's own fixed format, not a guess.
const TURN_STATE_NOTE_PREFIX = /^(?:- (?:\[(?:this turn|\d+ turns? ago)\] )?|\[(?:this turn|\d+ turns? ago)\] )/
const withoutTurnStatePrefix = (text) => text.replace(TURN_STATE_NOTE_PREFIX, '').trim()

// The notes after this call's add_notes and remove_notes, checked as a whole before anything is saved:
// an unknown removal, a note in both lists, a long note or a result over the cap refuses the call.
// A note added again is kept as it is (with its age); removals are taken out before additions count.
function resolveNotes(previous, addTexts, removeTexts) {
  const before = previous.map((note) => note.text)
  const unknown = removeTexts.filter((text) => !before.includes(text))
  if (unknown.length) {
    refuse(`remove_notes names ${plural(unknown.length, 'note')} this thread does not have:\n${quoteNotes(unknown)}\n`
      + `Nothing in this call was saved. Remove a note by its exact text. ${before.length ? `The current notes are:\n${quoteNotes(before)}` : 'This thread has no notes.'}`)
  }
  const both = addTexts.filter((text) => removeTexts.includes(text))
  if (both.length) refuse(`This note is in both add_notes and remove_notes: "${both[0].slice(0, 80)}". Nothing in this call was saved. Keep it out of one of them.`)
  const longNote = addTexts.find((text) => text.length > MAX_NOTE_CHARS)
  if (longNote) refuse(`This note is ${longNote.length} characters and the limit is ${MAX_NOTE_CHARS}: "${longNote.slice(0, 60)}…". Nothing in this call was saved. Shorten or split it, then send the call again.`)
  const kept = before.filter((text) => !removeTexts.includes(text))
  const added = addTexts.filter((text) => !kept.includes(text))
  const total = kept.length + added.length
  if (total > MAX_NOTES) {
    refuse(`You can keep at most ${MAX_NOTES} notes; this call would leave ${total}. Nothing in this call was saved. `
      + `Remove notes that no longer hold (remove_notes, exact text) or merge some, in the same call. The current notes are:\n${quoteNotes(before)}`)
  }
  return { kept, added }
}

// A new turn ages every note by one and lets go of the list the last turn finished. Idempotent within a turn.
function advanceTurn(stored, turnId) {
  const id = String(turnId || '').trim()
  if (!id || stored.lastTurnId === id) return stored
  const turn = stored.lastTurnId ? turnCount(stored) + 1 : turnCount(stored)
  return { ...(stored.finishedTurn === turn ? stored : withoutFinished(stored)), turn, lastTurnId: id }
}

function withoutFinished(stored) {
  const rest = { ...stored }
  delete rest.finishedTasks
  delete rest.finishedTurn
  return rest
}

function persist(projectRoot, options, stored) {
  if (cleanTasks(stored.tasks).length > 0 || storedNotes(stored).length > 0 || finishedThisTurn(stored).length > 0
    || storedEarlierNotes(stored).length > 0) writeFile(projectRoot, options, stored)
  else removeFile(projectRoot, options)
}

const VALID_STEP_STATUSES = new Set(['pending', 'in_progress', 'completed'])

function applyStepStatusUpdates(baseTasks, stepStatuses, { strict = false, listName = 'this list' } = {}) {
  const next = baseTasks.map((task) => ({ ...task }))
  const seen = new Set()
  for (const entry of stepStatuses) {
    const step = Number(entry?.step)
    const status = String(entry?.status || '').trim()
    if (!Number.isInteger(step) || step < 1 || step > next.length) {
      if (strict) {
        refuse(next.length
          ? `Step ${entry?.step} is out of range: ${listName} has ${plural(next.length, 'step')} (1 to ${next.length}).`
          : `Step ${entry?.step} is out of range: ${listName} has no steps.`)
      }
      continue
    }
    if (!VALID_STEP_STATUSES.has(status)) {
      if (strict) refuse(`Invalid status "${status}" for step ${step}; use pending, in_progress, or completed.`)
      continue
    }
    if (seen.has(step)) {
      if (strict) refuse(`Step ${step} was listed more than once in step_statuses.`)
      continue
    }
    seen.add(step)
    next[step - 1] = { ...next[step - 1], status }
  }
  return next
}

// A call with both tasks and step_statuses: each entry must be valid against the tasks sent and name
// the status tasks already gives that step.
function checkStepStatusesMatch(tasks, stepStatuses) {
  const listName = 'the list you sent'
  applyStepStatusUpdates(tasks, stepStatuses, { strict: true, listName })
  for (const entry of stepStatuses) {
    const step = Number(entry.step)
    const status = String(entry.status).trim()
    if (tasks[step - 1].status !== status) {
      refuse(`tasks and step_statuses disagree: step_statuses marks step ${step} ${status}, but tasks gives it ${tasks[step - 1].status}. `
        + 'Send tasks or step_statuses, never both: send tasks alone to replace the list, or step_statuses alone to update statuses, and null for the other.')
    }
  }
}

/**
 * Replaces the list, and adds or removes notes; each is optional. Left out, the list stays as it is;
 * given, it replaces the old one ([] clears). add_notes adds notes (one already kept stays as it is,
 * with its age) and remove_notes removes notes by their exact text; no call replaces the whole set.
 * The call is checked as a whole first: a refusal saves nothing. step_statuses (1-based step numbers)
 * changes statuses without resending the steps. While a plan is approved, each change to the list is
 * copied onto it as its progress. Returns the state as stored (null when nothing is left).
 */
// A note's exact text wins; the Turn State prefix is stripped only when the text as sent names no note.
function resolveRemoveNoteTexts(rawNotes, held = []) {
  return cleanNoteTexts(rawNotes).map((text) => (held.includes(text) ? text : withoutTurnStatePrefix(text)))
}

export function writeTaskList(projectRoot, input = {}, options = {}) {
  const hasTasksInput = Array.isArray(input.tasks)
  const hasStepStatusesArg = Array.isArray(input.step_statuses)
  const hasStepStatuses = hasStepStatusesArg && input.step_statuses.length > 0
  // Under strict schemas the model sometimes fills both forms, in agreement. Such a call is clear, so
  // tasks is taken; step_statuses must then name the same statuses, or nothing is written.
  if (hasTasksInput && hasStepStatuses) checkStepStatusesMatch(cleanTasks(input.tasks), input.step_statuses)
  const keepTasks = !hasTasksInput && !hasStepStatuses
  const addTexts = cleanNoteTexts(input.add_notes)
  const held = storedNotes(readFile(projectRoot, options)).map((note) => note.text)
  const removeTexts = resolveRemoveNoteTexts(input.remove_notes, held)
  const changesNotes = addTexts.length > 0 || removeTexts.length > 0
  if (keepTasks && !changesNotes) {
    if (hasStepStatusesArg) refuse('step_statuses was empty; send at least one { step, status } entry, tasks, add_notes or remove_notes.')
    refuse('This call had no tasks and no note changes. Send tasks or step_statuses (never both), add_notes or remove_notes, or note changes with either.')
  }
  const plan = keepTasks ? null : approvedPlan(projectRoot, options)
  const tasksBefore = cleanTasks(readFile(projectRoot, options)?.tasks)
  let tasks = []
  if (hasTasksInput) {
    tasks = cleanTasks(input.tasks)
  } else if (hasStepStatuses) {
    if (tasksBefore.length === 0) {
      refuse('step_statuses updates statuses on the active task list, but this thread has no active steps. Send tasks to create a list.')
    }
    tasks = applyStepStatusUpdates(tasksBefore, input.step_statuses, { strict: true })
  }
  check(tasks)
  // Every check runs before the first write: the plan copy and the stored list change together or not at all.
  let stored = advanceTurn(readFile(projectRoot, options) || {}, options.turnId)
  const previous = storedNotes(stored)
  const { kept, added } = resolveNotes(previous, addTexts, removeTexts)
  // Every change to an open approved plan's list reaches the plan, an empty list included: the plan then
  // shows no recorded steps again rather than stale ones. A finished plan is never touched (approvedPlan is null).
  if (plan) syncApprovedPlanTasks(projectRoot, tasks, options)
  const turn = turnCount(stored)
  const updatedAt = new Date().toISOString()
  const notes = [...previous.filter((note) => kept.includes(note.text)), ...added.map((text) => ({ text, turn, at: updatedAt }))]
  const dropped = previous.filter((note) => removeTexts.includes(note.text))
  if (dropped.length) {
    stored = { ...stored, earlierNotes: [...dropped.map((note) => ({ text: note.text, at: note.at, replacedAt: updatedAt })),
      ...storedEarlierNotes(stored)].slice(0, MAX_EARLIER_NOTES) }
  }
  if (keepTasks) stored = { ...stored, notes, turn, updatedAt }
  else {
    // All done ends the list; it is kept as finished for the rest of this turn. An empty list keeps nothing.
    const finished = !isOpen(tasks) && tasks.length > 0 ? { finishedTasks: tasks, finishedTurn: turn } : {}
    const tasksChanged = JSON.stringify(tasksBefore) !== JSON.stringify(tasks)
    stored = { ...withoutFinished(stored), ...finished, tasks: !isOpen(tasks) ? [] : tasks, notes, turn, updatedAt,
      tasksUpdatedAt: tasksChanged ? updatedAt : stored.tasksUpdatedAt || updatedAt }
  }
  persist(projectRoot, options, stored)
  return readTaskList(projectRoot, options)
}

/** Counts a new turn for the notes' ages; the turn's Turn State renderer calls it once, as the turn starts. */
export function recordTaskListTurn(projectRoot, options = {}) {
  const stored = readFile(projectRoot, options)
  if (!stored) return
  const next = advanceTurn(stored, options.turnId)
  if (next !== stored) writeFile(projectRoot, options, next)
}

/** The plan was dropped: the list kept for it leaves with it. Notes stay with the thread. */
export function clearTaskListTasks(projectRoot, options = {}) {
  const stored = readFile(projectRoot, options)
  if (!stored) return
  persist(projectRoot, options, { ...withoutFinished(stored), tasks: [], updatedAt: new Date().toISOString() })
}

/** The user removes one note (by its text) or all of them. The model sees the change next request. */
export function removeTaskNotes(projectRoot, { text = null, all = false } = {}, options = {}) {
  const stored = readFile(projectRoot, options)
  if (!stored) return readTaskList(projectRoot, options)
  const target = String(text || '').trim()
  const notes = all ? [] : storedNotes(stored).filter((note) => note.text !== target)
  persist(projectRoot, options, { ...stored, notes })
  return readTaskList(projectRoot, options)
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

/**
 * What a write changed against the list and notes as they were before it: 'tasks', 'notes', 'both'
 * or 'none'. Its result and its row say so, so a write that sent the list and notes as they were
 * does not read as an update. A list sent again after it ended in this turn is unchanged.
 */
export function taskListChange(before, input = {}) {
  const pairs = (tasks) => JSON.stringify(cleanTasks(tasks).map((task) => [task.content, task.status]))
  const shown = before?.tasks?.length ? before.tasks : before?.finishedTasks || []
  // tasks first: a call that sends both is written from tasks, which may also add or reword steps.
  const resolvedTasks = Array.isArray(input?.tasks) ? input.tasks
    : Array.isArray(input?.step_statuses) && input.step_statuses.length > 0 && shown.length > 0
      ? applyStepStatusUpdates(cleanTasks(shown), input.step_statuses)
      : null
  const tasks = Array.isArray(resolvedTasks) && pairs(resolvedTasks) !== pairs(shown)
  const held = (before?.notes || []).map((note) => note.text)
  const notes = cleanNoteTexts(input?.add_notes).some((text) => !held.includes(text))
    || resolveRemoveNoteTexts(input?.remove_notes, held).some((text) => held.includes(text))
  return tasks && notes ? 'both' : tasks ? 'tasks' : notes ? 'notes' : 'none'
}

const CHANGE_LINES = {
  tasks: 'Task list updated.',
  notes: 'Notes updated.',
  both: 'Task list and notes updated.',
  none: 'No change: the list and notes were already like this.',
}

export function describeTaskList(state, change = '') {
  const line = describeTaskListState(state)
  return CHANGE_LINES[change] ? `${CHANGE_LINES[change]} ${line}` : line
}

function describeTaskListState(state) {
  if (!state?.tasks?.length) {
    const kept = state?.notes?.length ? ` ${plural(state.notes.length, 'note')} kept.` : ''
    return state?.finishedTasks?.length
      ? `Task list finished: all ${plural(state.finishedTasks.length, 'task')} done.${kept}`
      : `Task list cleared.${kept}`
  }
  const done = state.tasks.filter((task) => task.status === 'completed').length
  const active = state.tasks.find((task) => task.status === 'in_progress')
  return `Task list: ${done} of ${state.tasks.length} done.${active ? ` In progress: ${active.content}.` : ''} ${plural(state.notes.length, 'note')}.`
}

const MARK = { completed: '[x]', in_progress: '[>]', pending: '[ ]' }
const age = (turns) => (turns === 0 ? 'this turn' : `${plural(turns, 'turn')} ago`)

// The list and notes as the model reads them in Turn State, after the mode line. stepsSinceWrite:
// the model's steps after its last task_list_write that the newest checkpoint now holds.
// taskListStale: it has taken STALE_TASK_LIST_STEPS or more tool calls since it last changed a task.
export function renderTaskListForModel(state, { stepsSinceWrite = 0, taskListStale = false, helper = false } = {}) {
  if (!state) return ''
  const lines = []
  if (state.tasks.length) {
    lines.push(
      `Task list (yours${state.planId ? ', for the approved plan' : ''}, kept by ADDOM outside the conversation; compaction never changes it; update statuses with task_list_write step_statuses using these 1-based step numbers, or send tasks to revise it; send one or the other, never both, with null for the unused one):`,
      ...state.tasks.map((task, index) => `${index + 1}. ${MARK[task.status]} ${task.content}`),
      helper
        ? 'Before your final answer, mark finished tasks completed. If a task stays open, the answer says why.'
        // Offered "left for a later turn", the model ended builds with tasks it could still do.
        : 'Keep going until every task is completed, marking each one completed as it finishes. End your turn with a task still open only when you are blocked (name the blocker, with the question for the user), runtime policy stops you, or the user asked you to stop there; the answer then says which.',
      ...(taskListStale ? [`You have taken ${STALE_TASK_LIST_STEPS} or more steps since you last changed this list. If it is behind your work, update it now.`] : []))
  } else if (state.finishedTasks?.length) {
    lines.push('Task list finished in this turn: you marked every task done (kept by ADDOM; it is newer than any summary):',
      ...state.finishedTasks.map((task) => `${MARK.completed} ${task.content}`))
  }
  if (state.notes.length) {
    lines.push(state.tasks.length
      ? 'Notes (kept across task lists until you remove them; the age is when each was written):'
      : 'Notes (yours, kept by ADDOM outside the conversation; compaction never changes them; change them with task_list_write add_notes and remove_notes):',
    ...state.notes.map((note) => `- [${age(note.ageTurns)}] ${note.text}`),
    // A misread written into a note would otherwise hold for the rest of the work.
    'ADDOM does not check notes: where a file or tool output you read says otherwise, the source is right; fix the note (remove it and add the corrected one).')
    const youngest = Math.min(...state.notes.map((note) => note.ageTurns))
    if (!state.tasks.length && youngest >= STALE_NOTE_TURNS) {
      lines.push(`These notes are from a finished task list ${youngest} turns ago. Keep only what still holds; task_list_write remove_notes, with each note's exact text, removes the rest.`)
    }
  }
  // The list is the model's own record and can lag its work. It can say "Continue from file 20" while
  // the summary records files through 22, and the model then repeats work. The age, said as a fact,
  // lets the model weigh the two.
  const written = [state.tasks.length || state.finishedTasks?.length ? 'this list' : '', state.notes.length ? 'these notes' : ''].filter(Boolean).join(' and ')
  if (stepsSinceWrite > 0 && written) {
    lines.push(`${plural(stepsSinceWrite, 'step')} you took after last writing ${written} are now in <earlier-conversation>. Where they differ on progress, <earlier-conversation> is the newer record.`)
  }
  // How to write notes is in the task_list_write notes schema: it sits in the cached tool prefix,
  // where every Turn State copy would otherwise repeat it.
  return lines.join('\n')
}
