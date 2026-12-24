import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildEditorTabMenuItems,
  EDITOR_TAB_MENU_ICONS,
  EDITOR_TAB_MENU_SEPARATOR,
  editorTabIdsToClose,
  isEditorTabCloseAction,
  pushClosedTabPath,
  shouldRememberClosedTab,
  takeClosedTabPath,
} from '../../src/renderer/components/editor/editor-tab-menu.mjs'

const TABS = [
  { id: 'a', filePath: 'src/a.js', dirty: false },
  { id: 'b', filePath: 'src/b.js', dirty: true },
  { id: 'c', filePath: 'src/c.js', dirty: false },
]

test('tab menu lists split, close, path and reopen actions with an icon each', () => {
  const items = buildEditorTabMenuItems(TABS, 'b', { canReopen: true })
  const ids = items.map((item) => (item === EDITOR_TAB_MENU_SEPARATOR ? '-' : item.id))
  assert.deepEqual(ids, [
    'open_other_group', '-',
    'close', 'close_others', 'close_right', 'close_saved', 'close_all', '-',
    'copy_path', 'copy_relative_path', 'reveal', '-', 'reopen_closed',
  ])
  for (const item of items) {
    if (item !== EDITOR_TAB_MENU_SEPARATOR) assert.ok(EDITOR_TAB_MENU_ICONS[item.id], item.id)
  }
  assert.ok(items.every((item) => item === EDITOR_TAB_MENU_SEPARATOR || !item.disabled))
})

test('tab menu disables actions that would do nothing', () => {
  const byId = (items) => Object.fromEntries(items.filter((item) => item !== EDITOR_TAB_MENU_SEPARATOR).map((item) => [item.id, !!item.disabled]))
  const last = byId(buildEditorTabMenuItems(TABS, 'c'))
  assert.equal(last.close_right, true)
  assert.equal(last.reopen_closed, true)
  const single = byId(buildEditorTabMenuItems([{ id: 'x', filePath: '', dirty: true }], 'x'))
  assert.equal(single.close_others, true)
  assert.equal(single.close_saved, true)
  assert.equal(single.copy_path, true)
  assert.equal(single.reveal, true)
  assert.deepEqual(buildEditorTabMenuItems(TABS, 'missing'), [])
})

test('close actions pick the right tabs, left to right', () => {
  assert.deepEqual(editorTabIdsToClose(TABS, 'b', 'close'), ['b'])
  assert.deepEqual(editorTabIdsToClose(TABS, 'b', 'close_others'), ['a', 'c'])
  assert.deepEqual(editorTabIdsToClose(TABS, 'a', 'close_right'), ['b', 'c'])
  assert.deepEqual(editorTabIdsToClose(TABS, 'a', 'close_saved'), ['a', 'c'])
  assert.deepEqual(editorTabIdsToClose(TABS, 'a', 'close_all'), ['a', 'b', 'c'])
  assert.deepEqual(editorTabIdsToClose(TABS, 'missing', 'close'), [])
  assert.deepEqual(editorTabIdsToClose(TABS, 'a', 'copy_path'), [])
  assert.equal(isEditorTabCloseAction('close_right'), true)
  assert.equal(isEditorTabCloseAction('reveal'), false)
})

test('closed-tab history keeps files only, newest last, without duplicates', () => {
  assert.equal(shouldRememberClosedTab({ filePath: 'a.js' }), true)
  assert.equal(shouldRememberClosedTab({ filePath: 'a.js', readOnly: true }), false)
  assert.equal(shouldRememberClosedTab({ filePath: '' }), false)
  let history = pushClosedTabPath([], 'a.js')
  history = pushClosedTabPath(history, 'b.js')
  history = pushClosedTabPath(history, 'a.js')
  assert.deepEqual(history, ['b.js', 'a.js'])
  assert.deepEqual(pushClosedTabPath(['a', 'b', 'c'], 'd', 3), ['b', 'c', 'd'])
})

test('reopen takes the newest closed file that is not open already', () => {
  assert.deepEqual(takeClosedTabPath(['a.js', 'b.js', 'c.js'], ['c.js']), { path: 'b.js', history: ['a.js'] })
  assert.deepEqual(takeClosedTabPath(['a.js'], ['a.js']), { path: '', history: [] })
  assert.deepEqual(takeClosedTabPath([], []), { path: '', history: [] })
})
