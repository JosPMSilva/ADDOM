import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  collectPopupItems,
  createTypeaheadBuffer,
  focusPopupStart,
  handlePopupKeyDown,
  POPUP_LISTBOX,
  POPUP_TREE,
  POPUP_MENU,
  resolveRovingIndex,
  resolveTypeaheadIndex,
} from '../../src/renderer/components/ui/popup-keyboard.mjs'

const read = (file) => fs.readFileSync(path.resolve(file), 'utf8')

// A tiny stand-in for a popup: items in DOM order, plus any other tabbable controls.
function createPopup(labels = [], { attrs = [], fields = [] } = {}) {
  const doc = { activeElement: null, body: {} }
  const order = []
  const node = (label, extra = {}, kind = 'item') => {
    const el = {
      kind,
      textContent: label,
      focused: 0,
      scrolled: 0,
      getAttribute: (name) => (name in extra ? extra[name] : null),
      focus() { el.focused += 1; doc.activeElement = el },
      scrollIntoView() { el.scrolled += 1 },
      closest: (selector) => (kind === 'field' && selector.includes('input') ? el : null),
      compareDocumentPosition: (other) => (order.indexOf(other) > order.indexOf(el) ? 4 : 2),
    }
    order.push(el)
    return el
  }
  const items = labels.map((label, index) => node(label, attrs[index] || {}))
  const extraFields = fields.map((label) => node(label, {}, 'field'))
  const container = {
    querySelectorAll: (selector) => (selector.includes('a[href]') ? [...items, ...extraFields] : items),
    contains: (el) => order.includes(el),
  }
  return { doc, container, items, fields: extraFields }
}

function keyEvent(key, target, extra = {}) {
  const event = { key, target, shiftKey: false, prevented: false, stopped: false, ...extra }
  event.preventDefault = () => { event.prevented = true }
  event.stopPropagation = () => { event.stopped = true }
  return event
}

test('arrows wrap, Home and End jump to the ends', () => {
  assert.equal(resolveRovingIndex('ArrowDown', -1, 3), 0)
  assert.equal(resolveRovingIndex('ArrowDown', 2, 3), 0)
  assert.equal(resolveRovingIndex('ArrowUp', 0, 3), 2)
  assert.equal(resolveRovingIndex('ArrowUp', -1, 3), 2)
  assert.equal(resolveRovingIndex('Home', 2, 3), 0)
  assert.equal(resolveRovingIndex('End', 0, 3), 2)
  assert.equal(resolveRovingIndex('Enter', 0, 3), -1)
  assert.equal(resolveRovingIndex('ArrowDown', 0, 0), -1)
})

test('typeahead moves to the next label starting with the typed text', () => {
  const labels = ['Sonnet', 'Haiku', 'Opus', 'Haiku Fast', 'GPT']
  assert.equal(resolveTypeaheadIndex(labels, 0, 'h'), 1)
  // The same letter again cycles through the matches.
  assert.equal(resolveTypeaheadIndex(labels, 1, 'hh'), 3)
  assert.equal(resolveTypeaheadIndex(labels, 3, 'h'), 1)
  // A longer string can stay on the current match.
  assert.equal(resolveTypeaheadIndex(labels, 3, 'haiku f'), 3)
  assert.equal(resolveTypeaheadIndex(labels, 0, 'x'), -1)

  let now = 0
  const buffer = createTypeaheadBuffer({ resetMs: 500, now: () => now })
  assert.equal(buffer.push('H'), 'h')
  now = 100
  assert.equal(buffer.push('a'), 'ha')
  now = 900
  assert.equal(buffer.push('o'), 'o', 'a pause starts a new search')
})

test('a menu opens on its checked choice, an action menu and a listbox on their start', () => {
  const radio = createPopup(['Fit', 'Phone'], { attrs: [{ role: 'menuitemradio', 'aria-checked': 'false' }, { role: 'menuitemradio', 'aria-checked': 'true' }] })
  focusPopupStart(radio.container, POPUP_MENU)
  assert.equal(radio.doc.activeElement, radio.items[1])

  // A checked on/off setting is not a current choice.
  const actions = createPopup(['Wrap lines', 'Close'], { attrs: [{ role: 'menuitemcheckbox', 'aria-checked': 'true' }, { role: 'menuitem' }] })
  focusPopupStart(actions.container, POPUP_MENU)
  assert.equal(actions.items[0].focused, 1)
  assert.equal(actions.items[0].scrolled, 0, 'menus do not scroll the page as they open')

  const list = createPopup(['Low', 'Medium', 'High'], { attrs: [{}, {}, { 'aria-selected': 'true' }] })
  focusPopupStart(list.container, POPUP_LISTBOX)
  assert.equal(list.items[2].focused, 1)
  assert.equal(list.items[2].scrolled, 1, 'a selected option far down the list is brought into view')

  const tree = createPopup(['Rename it', 'Original file'], { attrs: [{ role: 'treeitem' }, { role: 'treeitem', 'aria-selected': 'true' }] })
  focusPopupStart(tree.container, POPUP_TREE)
  assert.equal(tree.items[1].focused, 1)

  focusPopupStart(createPopup([]).container, POPUP_LISTBOX)
})

test('keys inside a popup: arrows, typeahead, Escape returns focus, Tab closes or reaches a field', () => {
  const { doc, container, items, fields } = createPopup(['Ask', 'Autonomy', 'Full access'], { fields: ['Custom model ID'] })
  const closes = []
  const options = { kind: POPUP_LISTBOX, container, doc, onClose: (returnFocus) => closes.push(returnFocus), typeahead: createTypeaheadBuffer() }
  items[0].focus()

  const down = keyEvent('ArrowDown', items[0])
  assert.equal(handlePopupKeyDown(down, options), true)
  assert.equal(doc.activeElement, items[1])
  assert.equal(down.prevented, true)

  assert.equal(handlePopupKeyDown(keyEvent('f', items[1]), options), true)
  assert.equal(doc.activeElement, items[2])

  // Tab from an option goes to the text field after the options, not out of the popup.
  const tab = keyEvent('Tab', items[2])
  handlePopupKeyDown(tab, options)
  assert.equal(doc.activeElement, fields[0])
  assert.equal(tab.prevented, true)
  assert.deepEqual(closes, [])

  // Keys typed into the field stay with the field.
  assert.equal(handlePopupKeyDown(keyEvent('ArrowDown', fields[0]), options), false)
  assert.equal(handlePopupKeyDown(keyEvent('a', fields[0]), options), false)
  assert.equal(handlePopupKeyDown(keyEvent('Tab', fields[0]), options), false, 'Tab onward from the field is the browser\'s')

  // Shift+Tab from the field goes back to the options it was reached from, not to the page.
  const back = keyEvent('Tab', fields[0], { shiftKey: true })
  assert.equal(handlePopupKeyDown(back, options), true)
  assert.equal(doc.activeElement, items[0])
  assert.equal(back.prevented, true)
  assert.deepEqual(closes, [])

  // Shift+Tab from an option closes the popup and returns focus to its trigger.
  handlePopupKeyDown(keyEvent('Tab', items[0], { shiftKey: true }), options)
  assert.deepEqual(closes, [true])

  const escape = keyEvent('Escape', fields[0])
  handlePopupKeyDown(escape, options)
  assert.deepEqual(closes, [true, true])
  assert.equal(escape.stopped, true, 'Escape stops before page-level listeners')

  // A menu without fields closes on Tab.
  const menu = createPopup(['Copy command', 'Copy visible output'])
  const menuCloses = []
  menu.items[0].focus()
  handlePopupKeyDown(keyEvent('Tab', menu.items[0]), { kind: POPUP_MENU, container: menu.container, doc: menu.doc, onClose: (value) => menuCloses.push(value) })
  assert.deepEqual(menuCloses, [true])
})

test('every popup menu and composer picker uses the shared keyboard module', () => {
  const pointer = read('src/renderer/components/ui/PointerMenu.jsx')
  assert.match(pointer, /handlePopupKeyDown\(event, \{\s+kind: POPUP_MENU/)
  assert.match(pointer, /focusPopupStart\(rootRef\.current, POPUP_MENU\)/)
  assert.match(pointer, /tabIndex=\{-1\}/)

  const menus = {
    'chat/ChatTerminalDockToolbar.jsx': /usePopupKeyboard\(\{\s+open: utilityMenuOpen,\s+kind: POPUP_MENU/,
    'workspace/WorkspaceThreadActionsMenu.jsx': /usePopupKeyboard\(\{\s+open: Boolean\(anchorElement\),\s+kind: POPUP_MENU/,
    'ProjectEntryActionsMenu.jsx': /usePopupKeyboard\(\{\s+open: Boolean\(anchorElement\),\s+kind: POPUP_MENU/,
    'chat/ChatComposerControlRailView.jsx': /usePopupKeyboard\(\{\s+open: effortMenuOpen && effortControlEnabled,\s+kind: POPUP_LISTBOX/,
    'chat/PermissionModeToggle.jsx': /usePopupKeyboard\(\{\s+open: menuOpen && !buttonsDisabled,\s+kind: POPUP_LISTBOX/,
    'chat/ProviderModelSelectorMenus.jsx': /usePopupKeyboard\(\{\s+open: effectiveModelMenuOpen,\s+kind: POPUP_LISTBOX/,
  }
  for (const [file, pattern] of Object.entries(menus)) {
    const source = read(`src/renderer/components/${file}`)
    assert.match(source, pattern, file)
    // Items leave the Tab order; the popup moves focus between them.
    assert.match(source, /tabIndex=\{-1\}/, file)
  }
  assert.match(read('src/renderer/components/chat/ChatTerminalDockToolbar.jsx'), /role=\{role \|\| undefined\}\s+data-terminal-menu-item=""\s+tabIndex=\{-1\}/)
})

test('the model popup is a dialog whose options sit in listboxes, with other controls outside them', () => {
  const selector = read('src/renderer/components/chat/ProviderModelSelectorMenus.jsx')
  assert.match(selector, /aria-haspopup="dialog"/)
  assert.match(selector, /ref=\{modelListRef\}\s+role="dialog"\s+aria-label=\{t\('core:uiLabels\.model'\)\}/)
  assert.match(selector, /role="listbox" aria-label=\{groupEntry\.group \|\| t\('core:uiLabels\.model'\)\}/)
  assert.doesNotMatch(selector, /max-h-72 overflow-y-auto pr-0\.5" role="listbox"/)
  // The options' scroller is no Tab stop of its own between the options and the custom model field.
  assert.match(selector, /<div className="max-h-72 overflow-y-auto pr-0\.5" tabIndex=\{-1\}>/)
  // Group headers and the switches stay in the arrow-key ring without being options.
  assert.match(selector, /data-listbox-nav=""\s+tabIndex=\{-1\}\s+aria-expanded=\{effectiveExpandedGroup === groupEntry\.group\}/)
  const ornaments = read('src/renderer/components/chat/chat-header-control-ornaments.jsx')
  assert.match(ornaments, /role="switch"\s+data-listbox-nav=""\s+tabIndex=\{-1\}/)
  // The provider list keeps its listbox; Manage providers sits after it, outside the listbox.
  assert.match(selector, /aria-haspopup="listbox"/)
  assert.match(selector, /data-ui="provider-model-selector-manage-providers"\s+data-listbox-nav=""\s+tabIndex=\{-1\}/)
})

test('the Git chip names its line changes instead of relying on color', () => {
  const header = read('src/renderer/components/chat/ChatPanelHeaderBar.jsx')
  assert.match(header, /core:chat\.controlRail\.gitLineChanges/)
  assert.match(header, /aria-label=\{gitLabel\}/)
})

test('choosing an option returns focus to the menu trigger before the choice applies', () => {
  const selector = read('src/renderer/components/chat/ProviderModelSelectorMenus.jsx')
  assert.match(selector, /const selectAndReturnFocus = \(triggerRef, select\) => \{\s+triggerRef\.current\?\.focus\?\.\(\)\s+select\(\)/)
  assert.match(selector, /selectAndReturnFocus\(providerTriggerRef, \(\) => onProviderOptionSelect\(providerId\)\)/)
  assert.match(selector, /selectAndReturnFocus\(modelTriggerRef, \(\) => onModelOptionSelect\(option\.id\)\)/)
  assert.doesNotMatch(selector, /onClick=\{\(\) => on(?:Provider|Model)OptionSelect\(/)

  // Focus moves first so a Full access confirmation dialog restores focus to the trigger.
  const permission = read('src/renderer/components/chat/PermissionModeToggle.jsx')
  assert.match(permission, /triggerRef\.current\?\.focus\?\.\(\)\s+setMenuOpen\(false\)\s+if \(!selected\) onChange\?\.\(id\)/)

  const effort = read('src/renderer/components/chat/ChatComposerControlRailView.jsx')
  assert.match(effort, /effortTriggerRef\.current\?\.focus\?\.\(\)\s+handleReasoningEffortChange\(\{ target: \{ value \} \}\)\s+setEffortMenuOpen\(false\)/)
})

test('disabled options and menu items stay in the arrow-key ring but cannot be chosen', () => {
  // APG keyboard interface: disabled listbox options and menu items remain focusable with
  // aria-disabled. Natively disabled controls cannot take focus, so only they are skipped.
  const selectors = []
  const container = { querySelectorAll: (selector) => { selectors.push(selector); return [] } }
  collectPopupItems(container, POPUP_LISTBOX)
  collectPopupItems(container, POPUP_MENU)
  assert.equal(selectors[0], ':is([role="option"], [data-listbox-nav]):not(:disabled)')
  assert.equal(selectors[1], '[role="menuitem"]:not(:disabled), [role="menuitemradio"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)')

  const pointerMenu = read('src/renderer/components/ui/PointerMenu.jsx')
  assert.match(pointerMenu, /aria-disabled=\{item\.disabled === true \? 'true' : undefined\}/)
  assert.match(pointerMenu, /onClick=\{\(\) => \{ if \(item\.disabled !== true\) onSelect\?\.\(item\.id\) \}\}/)
  // The dimmed look follows aria-disabled as it follows the native state.
  assert.match(read('src/renderer/components/ui/MenuSurface.jsx'), /aria-disabled:cursor-not-allowed aria-disabled:opacity-45/)

  const selector = read('src/renderer/components/chat/ProviderModelSelectorMenus.jsx')
  assert.match(selector, /if \(!selectable\) return\s+selectAndReturnFocus\(modelTriggerRef/)
  assert.match(selector, /aria-disabled=\{!selectable\}/)
})
