import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

const paths = (rows) => rows.map((entry) => entry.projectRelativePath)
const conflict = { projectRelativePath: 'notes.txt', isConflicted: true, hasStagedChanges: true, hasUnstagedChanges: true }
const edited = { projectRelativePath: 'src/app.js', hasUnstagedChanges: true }
const partly = { projectRelativePath: 'src/half.js', hasStagedChanges: true, hasUnstagedChanges: true }
const added = { projectRelativePath: 'src/new.js', isUntracked: true, hasUnstagedChanges: true }

test('the list has four sections, and a file sits in each side of the index it touches', async () => {
  const { groupSourceControlEntries } = await ssrLoadRendererModule('/store/useSourceControlStore.js')
  const { filterGroupedEntries, getFilterCount, hasSourceControlEntries } = await ssrLoadRendererModule('/components/source-control-panel-filters.mjs')
  const grouped = groupSourceControlEntries([conflict, edited, partly, added])
  const all = filterGroupedEntries(grouped, 'all')
  assert.deepEqual(paths(all.conflicted), ['notes.txt'])
  assert.deepEqual(paths(all.staged), ['src/half.js'])
  assert.deepEqual(paths(all.unstaged), ['src/app.js', 'src/half.js'])
  assert.deepEqual(paths(all.untracked), ['src/new.js'])
  assert.equal(getFilterCount(grouped, 'all'), 5)
  assert.equal(hasSourceControlEntries(groupSourceControlEntries([conflict])), true)
})

test('a filter keeps one section, and search narrows every section', async () => {
  const { groupSourceControlEntries } = await ssrLoadRendererModule('/store/useSourceControlStore.js')
  const { filterGroupedEntries } = await ssrLoadRendererModule('/components/source-control-panel-filters.mjs')
  const grouped = groupSourceControlEntries([conflict, edited, partly, added])
  const conflicts = filterGroupedEntries(grouped, 'conflicted')
  assert.deepEqual([conflicts.staged, conflicts.unstaged, conflicts.untracked].map((rows) => rows.length), [0, 0, 0])
  assert.deepEqual(paths(conflicts.conflicted), ['notes.txt'])
  assert.deepEqual(paths(filterGroupedEntries(grouped, 'untracked').untracked), ['src/new.js'])
  const searched = filterGroupedEntries(grouped, 'all', 'new')
  assert.deepEqual([searched.conflicted, searched.staged, searched.unstaged].map((rows) => rows.length), [0, 0, 0])
  assert.deepEqual(paths(searched.untracked), ['src/new.js'])
})

test('a conflict that touches neither side of the index is still listed', async () => {
  const { groupSourceControlEntries } = await ssrLoadRendererModule('/store/useSourceControlStore.js')
  const { filterGroupedEntries } = await ssrLoadRendererModule('/components/source-control-panel-filters.mjs')
  const grouped = groupSourceControlEntries([{ projectRelativePath: 'both-deleted.txt', isConflicted: true }])
  assert.deepEqual(paths(filterGroupedEntries(grouped, 'conflicted').conflicted), ['both-deleted.txt'])
})
