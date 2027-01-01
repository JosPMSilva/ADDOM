import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Database from 'better-sqlite3'

import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { excerptAroundMatch, searchThreadTextInDb } from '../../src/main/workspace/workspace-thread-text-search.mjs'
import { filterWorkspaceProjectTree, resolveProjectThreadLoadState } from '../../src/renderer/components/workspace/workspace-project-tree-state.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

test.after(closeViteSsrLoader)

function database() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  db.prepare(`
    INSERT INTO workspace_projects (id, path, name, created_at, last_opened_at, last_worked_at, last_provider, last_model, active_thread_id)
    VALUES ('project', 'C:/workspace/p', 'P', 1, 1, 1, '', '', '')
  `).run()
  const thread = db.prepare(`
    INSERT INTO chat_threads (id, project_id, title, created_at, updated_at, last_viewed_at, archived)
    VALUES (?, 'project', ?, 1, 1, 1, ?)
  `)
  thread.run('stars', 'Finder chart', 0)
  thread.run('other', 'Settings page', 0)
  thread.run('hidden', 'Old', 1)
  const event = db.prepare('INSERT INTO chat_events (thread_id, kind, content, created_at) VALUES (?, ?, ?, 1)')
  event.run('stars', 'user_message', 'Show the Pleiades first')
  event.run('stars', 'assistant_final', 'The route now starts at the pleiades and ends at 100% zoom.')
  event.run('other', 'user_message', 'Translate it: AÇÃO e reação')
  event.run('other', 'tool_result', 'pleiades in a file that was read')
  event.run('hidden', 'user_message', 'pleiades')
  return db
}

const ids = (rows) => rows.map((row) => row.threadId)

test('text search finds threads by what was said, newest matching message first', () => {
  const db = database()
  const rows = searchThreadTextInDb(db, ' PLEIADES ')
  assert.deepEqual(ids(rows), ['stars'])
  assert.equal(rows[0].projectId, 'project')
  assert.equal(rows[0].excerpt.match, 'pleiades')
  assert.match(rows[0].excerpt.after, /^ and ends at/)
  db.close()
})

test('text search ignores case in accented words and takes wildcard characters as text', () => {
  const db = database()
  assert.deepEqual(ids(searchThreadTextInDb(db, 'ação')), ['other'])
  assert.deepEqual(ids(searchThreadTextInDb(db, '100%')), ['stars'])
  assert.deepEqual(searchThreadTextInDb(db, '1%m'), [])
  assert.deepEqual(searchThreadTextInDb(db, 'show_the'), [])
  assert.deepEqual(searchThreadTextInDb(db, 'p'), [])
  assert.deepEqual(searchThreadTextInDb(db, ''), [])
  db.close()
})

test('an excerpt starts at a word and stays on one line', () => {
  const excerpt = excerptAroundMatch('A long opening sentence before\nthe   Moon\nrises late', 'moon')
  assert.deepEqual(excerpt, { before: '…before the ', match: 'Moon', after: ' rises late' })
  assert.equal(excerptAroundMatch('Moon first', 'moon').before, '')
  assert.deepEqual(excerptAroundMatch('- **Moon**: see `sky.ts`\n- next', 'moon'), { before: '', match: 'Moon', after: ': see sky.ts next' })
})

test('the project list shows name matches first, then threads that mention the text', () => {
  const threads = [{ id: 'said', title: 'Sky map' }, { id: 'named', title: 'Moon phase' }, { id: 'none', title: 'Login' }]
  const project = { id: 'p', name: 'Night', path: '/night' }
  const [result] = filterWorkspaceProjectTree([project], { p: { threads } }, 'moon', { said: { match: 'moon' } })
  assert.deepEqual(result.matchingThreads.map((thread) => thread.id), ['named', 'said'])
  assert.deepEqual(filterWorkspaceProjectTree([project], { p: { threads } }, 'pleiades', {}), [])
})

test('a quiet automation chat is not in the list, and a search finds it', () => {
  const state = resolveProjectThreadLoadState([{ id: 'run', title: 'Disk check', hasPrompt: true, quietAutomationRun: true }, { id: 'mine', title: 'Login', hasPrompt: true }])
  assert.deepEqual(state.threads.map((thread) => thread.id), ['mine'])
  const [result] = filterWorkspaceProjectTree([{ id: 'p', name: 'Night', path: '/night' }], { p: state }, 'disk')
  assert.deepEqual(result.matchingThreads.map((thread) => thread.id), ['run'])
})

test('a thread row shows the matching words under its name', async () => {
  const { default: ThreadRow } = await ssrLoadRendererModule('/components/workspace/WorkspaceThreadRow.jsx')
  const render = (excerpt) => renderToStaticMarkup(React.createElement(ThreadRow, { thread: { id: 't', title: 'Sky map' }, excerpt }))
  assert.match(render({ before: 'at the ', match: 'Pleiades', after: ' tonight' }), /at the <mark[^>]*>Pleiades<\/mark> tonight/)
  assert.doesNotMatch(render(undefined), /<mark/)
})
