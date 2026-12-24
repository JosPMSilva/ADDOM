import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBranchMenuItems as buildBranchMenu, describeGitHead } from '../../src/renderer/components/source-control-branches.mjs'

const t = (_key, { defaultValue = '', ...values } = {}) => String(defaultValue).replace(/\{\{(\w+)\}\}/g, (_, name) => String(values[name] ?? ''))
const list = {
  busy: false,
  branches: [
    { name: 'main', current: true, worktreePath: '' },
    { name: 'feature/a', worktreePath: '' },
    { name: 'review', worktreePath: '/work/repo-review', worktreeMissing: false },
    { name: 'old', worktreePath: '/work/repo-old', worktreeMissing: true },
  ],
}
// The list, then the footer that stays in view.
const buildBranchMenuItems = (input) => {
  const { items, footerItems } = buildBranchMenu(input)
  return [...items, 'footer', ...footerItems]
}
const rows = (items) => items.map((item) => (item === 'separator' ? '—' : item === 'footer' ? '=' : item.kind === 'heading' ? `# ${item.label}` : item.id))

test('the branch menu lists this folder’s branches, then other worktrees, then create and copy', () => {
  const items = buildBranchMenuItems({ list, current: 'main', t })
  assert.deepEqual(rows(items), [
    'branch:main', 'branch:feature/a', '—', '# Open in another worktree',
    'worktree:/work/repo-review', 'worktree:/work/repo-old', '=', 'create', 'copy',
  ])
  assert.equal(items[0].checked, true)
  assert.equal(items[1].checked, false)
  assert.equal(items.find((item) => item.id === 'worktree:/work/repo-review').detail, 'repo-review')
  const missing = items.find((item) => item.id === 'worktree:/work/repo-old')
  assert.deepEqual([missing.detail, missing.disabled], ['Missing folder', true])
  assert.equal(items.find((item) => item.id === 'create').label, 'Create branch from main…')
})

test('switching waits with its reason shown: a running turn, an operation, or unsaved tabs', () => {
  const busy = buildBranchMenuItems({ list: { ...list, busy: true }, current: 'main', t })
  assert.match(busy[0].label, /agent turn is running/)
  assert.equal(busy.find((item) => item.id === 'branch:feature/a').disabled, true)
  assert.equal(busy.find((item) => item.id === 'create').disabled, true)
  const merging = buildBranchMenuItems({ list, current: 'main', operationKind: 'merge', t })
  assert.equal(merging[0].label, 'Finish or abort the merge to switch branches.')
  // Unsaved tabs block a switch, not a new branch at the same commit.
  const unsaved = buildBranchMenuItems({ list, current: 'main', hasUnsavedTabs: true, t })
  assert.equal(unsaved.find((item) => item.id === 'branch:feature/a').disabled, true)
  assert.equal(unsaved.find((item) => item.id === 'create').disabled, false)
})

test('while the list loads, and on a detached HEAD, the menu still offers to create a branch', () => {
  const loading = buildBranchMenuItems({ list: null, current: '', t })
  assert.deepEqual(rows(loading), ['# Reading branches…', '=', 'create'])
  assert.equal(loading.at(-1).label, 'Create branch from this commit…')
})

test('the current branch leads the list wherever Git sorted it', () => {
  const late = { ...list, branches: [{ name: 'a-newer', worktreePath: '' }, { name: 'main', current: true, worktreePath: '' }] }
  assert.deepEqual(rows(buildBranchMenuItems({ list: late, current: 'main', t })).slice(0, 2), ['branch:main', 'branch:a-newer'])
})

test('a detached HEAD is named as one, and a list that could not be read says why', () => {
  assert.equal(describeGitHead({ branch: 'abc1234', detached: true }, t), 'Detached at abc1234')
  assert.equal(describeGitHead({ branch: 'main', detached: false }, t), 'main')
  assert.deepEqual(rows(buildBranchMenuItems({ list: null, error: 'No Git here.', t })), ['# No Git here.', '=', 'create'])
})
