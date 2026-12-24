import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveDialogFocusTargets, restoreDialogFocus } from '../../src/renderer/components/use-dialog-focus-trap.mjs'

function createHarness() {
  const doc = { body: { id: 'body' }, activeElement: null }
  doc.activeElement = doc.body
  const queue = []
  const schedule = (callback) => { queue.push(callback) }
  const flush = () => { while (queue.length) queue.shift()() }
  const element = (id, { disabled = false } = {}) => {
    const node = {
      id,
      disabled,
      isConnected: true,
      focus() { if (!node.disabled) doc.activeElement = node },
    }
    return node
  }
  return { doc, schedule, flush, element }
}

test('focus returns to an opener that is still disabled when the dialog closes', () => {
  const { doc, schedule, flush, element } = createHarness()
  const trigger = element('permission-trigger', { disabled: true })
  const cancel = element('dialog-cancel')
  const dialog = { contains: (node) => node === cancel }
  doc.activeElement = cancel

  restoreDialogFocus(trigger, { closingDialog: dialog, doc, schedule })
  assert.equal(doc.activeElement, cancel, 'a disabled opener cannot take focus yet')

  trigger.disabled = false
  flush()
  assert.equal(doc.activeElement, trigger)
})

test('focus restore does not steal focus the user already moved elsewhere', () => {
  const { doc, schedule, flush, element } = createHarness()
  const trigger = element('permission-trigger', { disabled: true })
  const composer = element('composer')

  restoreDialogFocus(trigger, { closingDialog: { contains: () => false }, doc, schedule })
  composer.focus()
  trigger.disabled = false
  flush()
  assert.equal(doc.activeElement, composer)
})

test('an opener that is focusable right away is focused immediately', () => {
  const { doc, schedule, element } = createHarness()
  const trigger = element('trigger')
  restoreDialogFocus(trigger, { doc, schedule })
  assert.equal(doc.activeElement, trigger)
})

test('an open dialog takes focus back when its focused control is removed or disabled', async () => {
  const { recoverLostDialogFocus } = await import('../../src/renderer/components/use-dialog-focus-trap.mjs')
  const { doc, element } = createHarness()
  const dialog = { ...element('dialog'), hasAttribute: (name) => name === 'tabindex' }
  dialog.focus = () => { doc.activeElement = dialog }
  const stop = element('stop-job')
  doc.activeElement = stop
  assert.equal(recoverLostDialogFocus(dialog, stop, { doc }), false, 'a connected, enabled control keeps focus')
  stop.isConnected = false
  doc.activeElement = doc.body
  assert.equal(recoverLostDialogFocus(dialog, stop, { doc }), true)
  assert.equal(doc.activeElement, dialog)

  const busy = element('stop-all')
  doc.activeElement = busy
  busy.disabled = true
  assert.equal(recoverLostDialogFocus(dialog, busy, { doc }), true)
  assert.equal(doc.activeElement, dialog)

  const gone = element('row')
  gone.isConnected = false
  const composer = element('composer')
  doc.activeElement = composer
  assert.equal(recoverLostDialogFocus(dialog, gone, { doc }), false, 'focus the user moved elsewhere stays there')
  assert.equal(doc.activeElement, composer)
})

test('an autoFocus field keeps focus when the dialog opens and the opener still gets it back', () => {
  const opener = { id: 'rename-trigger' }
  const close = { id: 'close' }
  const field = { id: 'title-input' }
  const dialog = { id: 'dialog', contains: (node) => node === close || node === field }

  const autoFocused = resolveDialogFocusTargets({ dialog, renderOpener: opener, current: field, focusable: [close, field] })
  assert.equal(autoFocused.initial, field)
  assert.equal(autoFocused.opener, opener)

  const plain = resolveDialogFocusTargets({ dialog, renderOpener: opener, current: opener, focusable: [close, field] })
  assert.equal(plain.initial, close)
  assert.equal(plain.opener, opener)

  const noRenderOpener = resolveDialogFocusTargets({ dialog, current: field, focusable: [close, field] })
  assert.equal(noRenderOpener.opener, null, 'a field inside the dialog is never the opener')

  assert.equal(resolveDialogFocusTargets({ dialog, renderOpener: opener, current: field, focusable: [close], focusContainer: true }).initial, dialog)
})

test('the Tab trap wraps only between controls Tab can reach', async () => {
  const { getFocusableElements } = await import('../../src/renderer/components/use-dialog-focus-trap.mjs')
  const node = (attrs) => ({ getAttribute: (name) => (name in attrs ? attrs[name] : null) })
  const search = node({})
  const filter = node({})
  const option = node({ tabindex: '-1' })
  const hidden = node({ 'aria-hidden': 'true' })
  const dialog = { querySelectorAll: () => [search, filter, option, hidden] }
  assert.deepEqual(getFocusableElements(dialog), [search, filter])

  // Hidden or inert controls take no focus, so the wrap skips them too.
  const shown = { ...node({}), checkVisibility: () => true, closest: () => null }
  const notShown = { ...node({}), checkVisibility: () => false, closest: () => null }
  const inInert = { ...node({}), checkVisibility: () => true, closest: (selector) => (selector === '[inert]' ? {} : null) }
  let selector = ''
  const mixed = { querySelectorAll: (value) => { selector = value; return [shown, notShown, inInert] } }
  assert.deepEqual(getFocusableElements(mixed), [shown])
  // Summaries, frames, media with controls and editable regions are Tab stops as well.
  for (const part of ['details > summary:first-of-type', 'iframe', 'audio[controls]', 'video[controls]', '[contenteditable]:not([contenteditable="false"])']) {
    assert.ok(selector.includes(part), part)
  }
})
