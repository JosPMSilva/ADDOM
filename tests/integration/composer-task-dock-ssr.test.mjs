import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let TaskDockView = null
let NotesListView = null
let EarlierNotesView = null
let NoteText = null
let resolveCanonicalToolKind = null
let resolveExecutionToolLabelParts = null
let formatCountPart = null

before(async () => {
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })
  TaskDockView = (await ssrLoadRendererModule('/components/chat/ComposerTaskDock.jsx')).TaskDockView
  const notesModule = await ssrLoadRendererModule('/components/chat/NotesCompanionView.jsx')
  NotesListView = notesModule.NotesListView
  EarlierNotesView = notesModule.EarlierNotesView
  NoteText = notesModule.NoteText
  resolveCanonicalToolKind = (await ssrLoadRendererModule('/store/chat/live-execution-store-activity.mjs')).resolveCanonicalToolKind
  resolveExecutionToolLabelParts = (await ssrLoadRendererModule('/components/chat/live-execution-stream-labels.mjs')).resolveExecutionToolLabelParts
  formatCountPart = (await ssrLoadRendererModule('/components/chat/live-execution-stream-clusters.mjs')).formatCountPart
})

after(async () => {
  await closeViteSsrLoader()
})

const note = (text) => ({ text, ageTurns: 0, turn: 1, at: '' })
const ledger = {
  tasks: [
    { content: 'Read files 1 to 20', status: 'completed' },
    { content: 'Read files 21 to 40', status: 'in_progress' },
    { content: 'Write the SEALS line', status: 'pending' },
  ],
  notes: [note('Nerys = brown from file 17')],
}

const dock = (taskList, props = {}) => renderToStaticMarkup(React.createElement(TaskDockView, { taskList, ...props }))

test('the dock line reads "Tasks done/total · task in progress" with the notes count beside it', () => {
  const html = dock(ledger)
  assert.match(html, /data-ui="composer-task-dock" data-open="false"/)
  assert.match(html, /aria-expanded="false"[^>]*>.*animate-spin.*>Tasks 1\/3<\/span><span class="composer-task-dock-current[^"]*"><span aria-hidden="true">·<\/span><span class="min-w-0 truncate">Read files 21 to 40</)
  // The line's status icon and current task sit in their own wrappers, which fade out while the list is open.
  assert.match(html, /<span class="composer-task-dock-status[^"]*" aria-hidden="true"><svg[^>]*animate-spin/)
  assert.match(html, /data-ui="composer-task-notes" aria-label="Show notes \(1\)"/)
  // No chevron: the closed list is in the page (for the peek) but out of reach until opened.
  assert.doesNotMatch(html, /caret|chevron/)
  assert.match(html, /data-ui="composer-task-list" inert="">/)
})

test('the list rows keep their marks: done filled and muted, in progress turning, pending dashed', () => {
  const html = dock(ledger)
  assert.match(html, /text-text-tertiary" data-task-status="completed"><span class="[^"]*rounded-full bg-text-tertiary\/70[^"]*"[^>]*><svg[^>]*data-icon="check"/)
  assert.doesNotMatch(html, /line-through/)
  assert.match(html, /data-task-status="in_progress"><svg[^>]*class="[^"]*animate-spin[^"]*motion-reduce:animate-none/)
  assert.match(html, /data-task-status="pending"><svg [^>]*data-icon="circle-dashed"/)
  assert.match(html, /<span class="sr-only">In progress<\/span>/)
})

test('notes without a list leave only the count; nothing at all leaves no dock', () => {
  const html = dock({ tasks: [], notes: [note('a'), note('b')] })
  assert.doesNotMatch(html, /composer-task-dock-toggle|composer-task-list/)
  assert.match(html, /data-has-tasks="false"/)
  assert.match(html, /<span>Notes<\/span><span class="tabular-nums">2<\/span>/)
  assert.equal(dock(null), '')
  assert.equal(dock({ tasks: [], notes: [] }), '')
})

test('running commands and notes remain above the composer without an agent shortcut', () => {
  const html = dock({ tasks: [], notes: [note('a')] }, { commandCount: 2 })
  assert.match(html, /class="composer-task-dock-actions".*composer-activity-commands.*composer-task-notes/)
  assert.match(html, /data-ui="composer-activity-commands" aria-label="2 commands running"[^>]*><svg[^>]*data-icon="lucide:layout-grid"[^>]*>.*?<span>Commands<\/span><span class="tabular-nums">2<\/span>/)
  assert.doesNotMatch(html, /animate-spin|composer-activity-agents/)
  assert.match(dock(null, { commandCount: 1 }), /aria-label="1 command running"/)
})

const noteHtml = (text) => renderToStaticMarkup(React.createElement(NoteText, { text }))

test('the files a running turn changed are counted last above the composer, with or without tasks', () => {
  const files = { fileCount: 2, totalAdded: 12, totalRemoved: 0 }
  const alone = dock(null, { files })
  assert.match(alone, /data-ui="composer-turn-files".*2 files.*\+12/)
  assert.doesNotMatch(alone, /−0/)
  assert.ok(dock(ledger, { files }).indexOf('composer-turn-files') > dock(ledger, { files }).indexOf('composer-task-notes'))
  assert.equal(dock(null, { files: { fileCount: 0 } }), '')
})

test('a note renders inline code, bold, path:line links and fenced snippets; nothing else', () => {
  const html = noteHtml('Seal **brown** in `file-000017` at src/file-000017.txt:212 ("new wax") # not a heading')
  assert.match(html, /<strong[^>]*>brown<\/strong>/)
  assert.match(html, /<code class="[^"]*font-mono[^"]*">file-000017<\/code>/)
  // Outside a project the reference stays plain text, but it is cut out as a reference.
  assert.match(html, />src\/file-000017\.txt:212</)
  assert.match(html, /# not a heading/)
  assert.match(noteHtml('Fix:\n```js\nconst a = 1\n```\ndone'), /<pre[^>]*><code>const a = 1<\/code><\/pre>/)
})

test('the Notes view lists each note with a delete, and Clear notes; empty says so', () => {
  const html = renderToStaticMarkup(React.createElement(NotesListView, { notes: [note('keep'), note('drop')] }))
  assert.match(html, /This thread · 2/)
  assert.match(html, /data-ui="notes-clear"[^>]*>Clear notes</)
  assert.equal((html.match(/aria-label="Delete note"/g) || []).length, 2)
  assert.match(renderToStaticMarkup(React.createElement(NotesListView, { notes: [] })), /No notes in this thread\./)
})

test('task list writes are their own kind: never counted as file writes', () => {
  assert.equal(resolveCanonicalToolKind({ toolName: 'task_list_write' }), 'task_list')
  assert.equal(resolveExecutionToolLabelParts({ toolKind: 'task_list', state: 'active' }).label, 'Updating task list')
  assert.equal(resolveExecutionToolLabelParts({ toolKind: 'task_list', state: 'succeeded' }).label, 'Updated task list')
  assert.equal(formatCountPart('task_list', 3), 'Updated task list')
})

test('a task list write row says what the write changed, from its result', async () => {
  const { buildExecutionStreamItems } = await ssrLoadRendererModule('/components/chat/live-execution-stream-items.mjs')
  const row = (detail, state = 'succeeded') => buildExecutionStreamItems({ itemOrder: ['tool:w'],
    sessionsById: { w: { id: 'w', toolKind: 'task_list', toolName: 'task_list_write', state, detail } } }, { tools: true })[0].label
  const line = 'Task list: 0 of 6 done. In progress: Read logs 7-12. 1 note.'
  assert.equal(row(`Task list updated. ${line}`), 'Updated task list')
  assert.equal(row(`Notes updated. ${line}`), 'Updated notes')
  assert.equal(row(`Task list and notes updated. ${line}`), 'Updated task list and notes')
  assert.equal(row(`No change: the list and notes were already like this. ${line}`), 'Task list unchanged')
  assert.equal(row(`Notes updated. ${line}`, 'active'), 'Updating task list', 'a running write keeps the shared label')
})

test('earlier notes sit folded under the notes with their count, and show nothing when there are none', () => {
  const earlier = [{ text: 'Ulric = pink (file 21)', at: '', replacedAt: '' }, { text: 'Nerys = blue', at: '', replacedAt: '' }]
  const html = renderToStaticMarkup(React.createElement(EarlierNotesView, { notes: earlier }))
  assert.match(html, /aria-expanded="false"[^>]*data-ui="notes-earlier-toggle"/)
  assert.match(html, /Earlier notes<\/span><span class="tabular-nums">2<\/span>/)
  assert.doesNotMatch(html, /Ulric|notes-earlier-list/)
  assert.equal(renderToStaticMarkup(React.createElement(EarlierNotesView, { notes: [] })), '')
})

test('the task in progress spins only while a turn runs, and shows as paused after it', () => {
  const render = (running) => renderToStaticMarkup(React.createElement(TaskDockView, { taskList: ledger, running }))
  assert.match(render(true), /animate-spin/)
  // A stopped turn keeps its task "in progress" in the list, but nothing is working on it.
  assert.doesNotMatch(render(false), /animate-spin/)
  assert.doesNotMatch(render(false), /data-icon="circle-notch"/)
  assert.match(render(false), /data-icon="circle-pause"/)
})
