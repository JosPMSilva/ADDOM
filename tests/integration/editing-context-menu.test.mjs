import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { installEditingContextMenu } from '../../src/main/editing-context-menu.mjs'

test('editable text uses native editing roles with Chromium availability flags', () => {
  const webContents = new EventEmitter(), menus = [], popups = []
  const window = { webContents, isDestroyed: () => false }
  installEditingContextMenu(window, { buildFromTemplate: template => {
    menus.push(template); return { popup: options => popups.push(options) }
  } })
  webContents.emit('context-menu', {}, { isEditable: false })
  assert.equal(menus.length, 0)
  webContents.emit('context-menu', {}, { isEditable: true,
    editFlags: { canUndo: true, canRedo: false, canCut: false, canCopy: false, canPaste: true, canSelectAll: true } })
  const entries = menus[0].filter(row => row.role)
  assert.deepEqual(entries.map(row => row.role), ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'])
  assert.equal(entries.find(row => row.role === 'paste').enabled, true)
  assert.equal(entries.find(row => row.role === 'copy').enabled, false)
  assert.equal(popups[0].window, window)
  assert.ok(entries.every(row => row.click === undefined), 'native roles preserve normal input/paste handling')
})

test('read-only selections get Copy but no modifying commands', () => {
  const webContents = new EventEmitter(), menus = []
  installEditingContextMenu({ webContents, isDestroyed: () => false }, {
    buildFromTemplate: template => { menus.push(template); return { popup() {} } },
  })
  webContents.emit('context-menu', {}, { isEditable: false, editFlags: { canCopy: true, canSelectAll: true } })
  assert.deepEqual(menus[0].map(row => row.role), ['copy', 'selectAll'])
})

test('spellcheck correction runs in the requesting frame and disables replacement selection actions', async () => {
  const webContents = new EventEmitter(), menus = [], popups = []
  const frame = { executeJavaScript: async source => { assert.match(source, /correctSpellingContextSelection/); return true } }
  installEditingContextMenu({ webContents, isDestroyed: () => false }, {
    buildFromTemplate: template => { menus.push(template); return { popup: options => popups.push(options) } },
  })
  await webContents.listeners('context-menu')[0]({}, { isEditable: true, misspelledWord: 'typo', frame,
    x: 300, y: 30, menuSourceType: 'mouse', editFlags: { canCopy: true, canCut: true, canPaste: true } })
  assert.equal(menus[0].find(item => item.role === 'copy').enabled, false)
  assert.equal(menus[0].find(item => item.role === 'cut').enabled, false)
  assert.equal(menus[0].find(item => item.role === 'paste').enabled, true)
  assert.equal(popups[0].frame, frame)
})

test('hidden browser pages cannot open menus, including after an asynchronous correction', async () => {
  const contents = new EventEmitter(), rootContents = new EventEmitter(), menus = []
  let visible = false, finish
  contents.executeJavaScript = () => new Promise(resolve => { finish = resolve })
  installEditingContextMenu({ webContents: rootContents, isDestroyed: () => false }, {
    buildFromTemplate: template => { menus.push(template); return { popup() {} } },
  }, { contents, browser: true, canShow: () => visible })
  const open = contents.listeners('context-menu')[0]
  await open({}, { isEditable: true })
  assert.equal(menus.length, 0)
  visible = true
  const pending = open({}, { isEditable: true, misspelledWord: 'typo', x: 2, y: 3, menuSourceType: 'mouse' })
  visible = false
  finish(true)
  await pending
  assert.equal(menus.length, 0)
  assert.equal(rootContents.listenerCount('context-menu'), 0)
})

test('keyboard and touch menus preserve the existing selection', async () => {
  const webContents = new EventEmitter(), menus = []
  webContents.executeJavaScript = () => { throw new Error('No pointer hit test for a keyboard or touch menu') }
  installEditingContextMenu({ webContents, isDestroyed: () => false }, {
    buildFromTemplate: template => { menus.push(template); return { popup() {} } },
  })
  for (const menuSourceType of ['keyboard', 'touch']) {
    await webContents.listeners('context-menu')[0]({}, { isEditable: true, misspelledWord: 'typo',
      x: 0, y: 0, menuSourceType, editFlags: { canCopy: true, canPaste: true } })
    assert.equal(menus.at(-1).find(item => item.role === 'copy').enabled, true)
  }
})
