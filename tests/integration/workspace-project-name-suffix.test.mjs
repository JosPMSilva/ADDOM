import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { resolveProjectNameSuffixes } from '../../src/renderer/components/workspace/workspace-project-tree-state.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let WorkspaceProjectGroup = null

before(async () => {
  WorkspaceProjectGroup = (await ssrLoadRendererModule('/components/workspace/WorkspaceProjectTree.jsx'))?.WorkspaceProjectGroup || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('unique project names get no suffix', () => {
  const suffixes = resolveProjectNameSuffixes([
    { id: 'a', name: 'addom', path: 'C:\\work\\addom' },
    { id: 'b', name: 'site', path: 'C:\\work\\site' },
  ])
  assert.equal(suffixes.size, 0)
})

test('colliding names get their parent folder, on Windows and POSIX paths, ignoring case', () => {
  const suffixes = resolveProjectNameSuffixes([
    { id: 'a', name: 'app', path: 'C:\\Users\\me\\clients\\acme\\app' },
    { id: 'b', name: 'App', path: '/home/me/side/app/' },
    { id: 'c', name: 'other', path: '/home/me/other' },
  ])
  assert.deepEqual([...suffixes], [['a', 'acme'], ['b', 'side']])
})

test('names that still collide with the same parent folder name gain more of the path', () => {
  const suffixes = resolveProjectNameSuffixes([
    { id: 'a', name: 'app', path: '/work/one/src/app' },
    { id: 'b', name: 'app', path: '/work/two/src/app' },
  ])
  assert.deepEqual([...suffixes], [['a', 'one/src'], ['b', 'two/src']])
})

test('a project with no parent folder, a nameless project or bad input adds no suffix', () => {
  assert.equal(resolveProjectNameSuffixes([{ id: 'a', name: 'app', path: 'app' }, { id: 'b', name: 'app', path: '/x/app' }]).has('a'), false)
  assert.equal(resolveProjectNameSuffixes([{ id: 'a', name: '', path: '/x/a' }, { id: 'b', name: '', path: '/y/a' }]).size, 0)
  assert.equal(resolveProjectNameSuffixes(null).size, 0)
  assert.equal(resolveProjectNameSuffixes([null, {}, { id: 'a' }]).size, 0)
})

const render = (props) => renderToStaticMarkup(React.createElement(WorkspaceProjectGroup, {
  activeProjectId: '',
  activeThreadId: '',
  activityByThreadId: {},
  expanded: false,
  locale: 'en',
  matchingThreads: [],
  menuOpen: false,
  query: '',
  threadState: null,
  visibleCount: 3,
  project: { id: 'p1', name: 'app', path: 'C:\\clients\\acme\\app', lastWorkedAt: 0 },
  ...props,
}))

test('a colliding project row shows the dim parent folder after the name and keeps the full path as its tooltip', () => {
  const html = render({ nameSuffix: 'acme' })
  assert.match(html, /<span class="ml-1\.5 text-\[10px\] font-normal text-text-tertiary" data-ui="project-entry-name-suffix">acme<\/span>/)
  assert.ok(html.includes('title="C:\\clients\\acme\\app"'))
  assert.match(html, /aria-label="Expand app \(acme\)"/)
})

test('project time lives in the tooltip and duplicate titles stay distinguishable after sorting', () => {
  const threads = [{ id: 'later', createdAt: 20, title: 'Review' }, { id: 'first', createdAt: 10, title: 'Review' }, { id: 'other', title: 'Build' }]
  const html = render({ project: { id: 'p1', name: 'app', path: '/app', lastWorkedAt: 1700000000000 },
    expanded: true, threadState: { threads }, activityByThreadId: { later: 'completed', first: 'failed' } })
  assert.match(html, /title="\/app[^"]*2023/)
  assert.match(html, /title="Review #2".*title="Review #1"/)
  assert.match(html, /title="Build"/)
  assert.match(html, /class="sr-only" data-activity="completed">Completed/)
  assert.match(html, /data-activity="failed">Failed/)
  assert.deepEqual(threads.map(thread => thread.title), ['Review', 'Review', 'Build'])
})

test('a project row with a unique name is unchanged', () => {
  const html = render({})
  assert.doesNotMatch(html, /project-entry-name-suffix/)
  assert.match(html, /aria-label="Expand app"/)
  assert.ok(html.includes('title="C:\\clients\\acme\\app"'))
})
