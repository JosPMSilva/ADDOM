import '../helpers/network-guard.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test, { after, before } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

// Every decision card answers Enter with its proceed action and Escape with its cancel (user
// order 2026-10-28), and draws the key on the button it presses.
let cards = {}
let cardShortcutKeyDown = null
let focusShownCard = null
let useChatStore = null

before(async () => {
  const load = async (path) => (await ssrLoadRendererModule(path))?.default
  cards = {
    fanout: await load('/components/agents/AgentFanoutConfirmOverlay.jsx'),
    conflict: await load('/components/chat/WriteConflictCard.jsx'),
  }
  useChatStore = await load('/store/useChatStore.js')
  ;({ cardShortcutKeyDown, focusShownCard } = await ssrLoadRendererModule('/components/use-card-shortcuts.mjs'))
})

after(async () => {
  await closeViteSsrLoader()
})

function keyEvent(key, { tagName = 'SECTION', ...extra } = {}) {
  const event = { key, target: { tagName, closest: () => null }, defaultPrevented: false, stopped: false, ...extra }
  event.preventDefault = () => { event.defaultPrevented = true }
  event.stopPropagation = () => { event.stopped = true }
  return event
}

// The markup between a button's opening tag and its close, for the button whose text matches.
function buttonWith(html, text) {
  return html.split('<button').slice(1).find(part => part.split('</button>')[0].includes(text))?.split('</button>')[0] || ''
}

test('Enter and Escape run the card handlers under the approval-card rules', () => {
  const calls = []
  const onKeyDown = cardShortcutKeyDown({ onEnter: () => calls.push('enter'), onEscape: () => calls.push('escape') })
  const enter = keyEvent('Enter')
  onKeyDown(enter)
  onKeyDown(keyEvent('Escape'))
  assert.deepEqual(calls, ['enter', 'escape'])
  assert.equal(enter.defaultPrevented, true)
  assert.equal(enter.stopped, true)
  // A focused button keeps its own Enter, a field keeps both keys, and a modifier opts out.
  onKeyDown(keyEvent('Enter', { tagName: 'BUTTON' }))
  onKeyDown(keyEvent('Enter', { tagName: 'TEXTAREA' }))
  onKeyDown(keyEvent('Escape', { tagName: 'INPUT' }))
  onKeyDown(keyEvent('Enter', { ctrlKey: true }))
  assert.deepEqual(calls, ['enter', 'escape'])
  // A card with no cancel leaves Escape to the page.
  const escape = keyEvent('Escape')
  cardShortcutKeyDown({ onEnter: () => {} })(escape)
  assert.equal(escape.defaultPrevented, false)
})

test('a card that appears leaves focus in an open modal dialog it is not part of', () => {
  const focused = []
  const card = { focus: () => focused.push('card') }
  const modal = { contains: node => node === inModal }
  const inModal = { focus: () => focused.push('in-modal') }
  const saved = globalThis.document
  try {
    globalThis.document = { activeElement: { closest: () => modal } }
    focusShownCard(card)
    focusShownCard(inModal)
    globalThis.document = { activeElement: { closest: () => null } }
    focusShownCard(card)
  } finally {
    globalThis.document = saved
  }
  assert.deepEqual(focused, ['in-modal', 'card'])
})

test('a card that appears does not steal focus while typing in a non-empty composer or another text field', () => {
  const focused = []
  const card = {
    focus: () => focused.push('card'),
    contains: () => false,
  }
  const makeField = ({ tagName = 'TEXTAREA', dataUi = '', value = '', ariaExpanded = '', isContentEditable = false } = {}) => ({
    tagName,
    value,
    isContentEditable,
    closest: () => null,
    getAttribute: (name) => (name === 'data-ui' ? dataUi : name === 'aria-expanded' ? ariaExpanded : null),
  })
  const saved = globalThis.document
  try {
    // Actively typing in the composer must never lose focus to an inline approval card.
    globalThis.document = { activeElement: makeField({ dataUi: 'chat-composer-input', value: 'please check tests' }) }
    focusShownCard(card)
    // An open slash/mention menu in the composer also keeps focus.
    globalThis.document = { activeElement: makeField({ dataUi: 'chat-composer-input', value: '', ariaExpanded: 'true' }) }
    focusShownCard(card)
    // Typing in an external search/editor/input field keeps focus too.
    globalThis.document = { activeElement: makeField({ tagName: 'INPUT', dataUi: 'project-entry-search', value: '' }) }
    focusShownCard(card)
    globalThis.document = { activeElement: makeField({ tagName: 'DIV', isContentEditable: true }) }
    focusShownCard(card)
    assert.deepEqual(focused, [])

    // Sitting idle in an empty composer still hands focus to the approval card for Enter/Escape shortcuts.
    globalThis.document = { activeElement: makeField({ dataUi: 'chat-composer-input', value: '   ' }) }
    focusShownCard(card)
    assert.deepEqual(focused, ['card'])
  } finally {
    globalThis.document = saved
  }
})

test('the agent launch dialog focuses itself, not its first button, so Enter launches', () => {
  assert.match(fs.readFileSync(new URL('../../src/renderer/components/agents/AgentFanoutConfirmOverlay.jsx', import.meta.url), 'utf8'),
    /useDialogFocusTrap\([^)]*initialFocus: 'container'/)
})

test('the agent launch dialog draws Enter on Launch and Escape on Stop turn', () => {
  // A server render reads the store's initial state, so the request goes there for this render.
  const initial = useChatStore.getInitialState()
  const saved = initial.agentFanoutConfirmRequest
  initial.agentFanoutConfirmRequest = { requestId: 'fanout_1', threadId: 'thread_keys', requestedCount: 8, threshold: 5 }
  let html = ''
  try {
    html = renderToStaticMarkup(React.createElement(cards.fanout))
  } finally {
    initial.agentFanoutConfirmRequest = saved
  }
  assert.match(buttonWith(html, 'Launch 8'), /aria-keyshortcuts="Enter"[\s\S]*data-ui="approval-shortcut-enter"/)
  assert.match(buttonWith(html, 'Stop turn'), /aria-keyshortcuts="Escape"[\s\S]*data-ui="approval-shortcut-esc"/)
  assert.doesNotMatch(buttonWith(html, 'Limit to 5'), /approval-shortcut/)
})

function conflict(mergeProposal = null) {
  return {
    id: 'write_conflict:keys', threadId: 'thread_keys', turnId: 'turn_keys', toolName: 'write_file', filePath: 'calculator.py',
    newRevId: 'rev_new', prevRevId: 'rev_prev', conflictBaseRevId: 'rev_base', conflictActualRevId: 'rev_actual',
    detectedAt: 5_025, resolved: false, mergeProposal,
  }
}

function renderConflict(mergeProposal, props = {}) {
  return renderToStaticMarkup(React.createElement(cards.conflict, {
    conflict: conflict(mergeProposal), projectFolder: '/project', providerId: 'openai', model: 'gpt-mini',
    onResolve: () => {}, onDismiss: () => {}, onSetMergeProposal: () => {}, ...props,
  }))
}

test('the write-conflict card puts Enter on the step it offers and Escape on Dismiss', () => {
  const idle = renderConflict(null)
  assert.match(idle, /<section[^>]*tabindex="-1"/)
  assert.match(buttonWith(idle, 'Preview AI merge'), /aria-keyshortcuts="Enter"[\s\S]*approval-shortcut-enter/)
  assert.ok(idle.indexOf('View changes') < idle.indexOf('Dismiss'))
  assert.match(buttonWith(idle, 'Dismiss'), /aria-keyshortcuts="Escape"[\s\S]*approval-shortcut-esc/)
  // Without a model there is no merge to run, so nothing carries Enter.
  assert.doesNotMatch(renderConflict(null, { model: '' }), /approval-shortcut-enter/)

  const ready = renderConflict({ status: 'ready', content: 'merged', explanation: '', error: '', errorKind: '' })
  assert.match(buttonWith(ready, 'Accept'), /aria-keyshortcuts="Enter"[\s\S]*approval-shortcut-enter/)

  const applyFailed = renderConflict({ status: 'error', content: 'merged', error: 'Disk busy.', errorKind: 'apply_failed' })
  assert.match(buttonWith(applyFailed, 'Try Again'), /approval-shortcut-enter/)
  const stale = renderConflict({ status: 'error', content: '', error: 'Changed.', errorKind: 'changed_since_conflict' })
  assert.doesNotMatch(stale, /approval-shortcut-enter/)
  assert.match(buttonWith(stale, 'Dismiss'), /approval-shortcut-esc/)
})

