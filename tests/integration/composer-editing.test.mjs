import test from 'node:test'
import assert from 'node:assert/strict'

import { isComposingKey } from '../../src/renderer/components/chat/composing-key.mjs'
import { continueList, handleListNewLine } from '../../src/renderer/components/chat/list-continuation.mjs'
import { changedRange } from '../../src/renderer/components/chat/textarea-edit.mjs'
import { collectPrompts, historyDirection, searchPrompts, stepPrompt } from '../../src/renderer/components/chat/prompt-history.mjs'

// "|" marks the caret.
function newLine(marked) {
  const caret = marked.indexOf('|')
  const next = continueList(marked.replace('|', ''), caret)
  return next && `${next.text.slice(0, next.caret)}|${next.text.slice(next.caret)}`
}

test('a new line in a list starts the next item', () => {
  for (const [before, after] of [
    ['- milk|', '- milk\n- |'],
    ['* milk|', '* milk\n* |'],
    ['1. milk|', '1. milk\n2. |'],
    ['9) milk|', '9) milk\n10) |'],
    ['01. milk|', '01. milk\n02. |'],
    ['Buy:\n  3. milk|', 'Buy:\n  3. milk\n  4. |'],
    ['- [x] milk|', '- [x] milk\n- [ ] |'],
    ['1. milk| and eggs', '1. milk\n2. |and eggs'],
  ]) assert.equal(newLine(before), after, before)
})

test('an item with no text ends the list', () => {
  assert.equal(newLine('1. milk\n2. |'), '1. milk\n|')
  assert.equal(newLine('- [ ] |'), '|')
})

test('an item added in the middle moves the numbers below it, and only those', () => {
  assert.equal(newLine('1. a|\n2. b\n3. c'), '1. a\n2. |\n3. b\n4. c')
  assert.equal(newLine('1. a|\n   - note\n2. b\n\n2. other list'), '1. a\n2. |\n   - note\n3. b\n\n2. other list')
  // Numbers that do not carry on from the new one were chosen by the user.
  assert.equal(newLine('1. a|\n5. b'), '1. a\n2. |\n5. b')
})

test('elsewhere a new line stays plain', () => {
  for (const text of ['milk|', '|- milk', '-| milk', '-milk|', '3.5 litres|', '```\n- code|', '']) {
    assert.equal(newLine(text.includes('|') ? text : `${text}|`), null, text)
  }
  assert.equal(continueList('- a\n- b', 2, 6), null)
})

test('an edit replaces only what changed, and Undo can take it back', () => {
  assert.deepEqual(changedRange('see @sr now', 'see @src/a.js now'), { start: 7, end: 7, insert: 'c/a.js' })
  assert.deepEqual(changedRange('1. a\n2. ', '1. a\n'), { start: 5, end: 8, insert: '' })
  assert.deepEqual(changedRange('aa', 'a'), { start: 1, end: 2, insert: '' })

  // The box is changed through the browser's own editing command, never by setting its value.
  const commands = []
  let text = '1. a'
  let range = [4, 4]
  const node = {
    get value() { return text },
    get selectionStart() { return range[0] },
    get selectionEnd() { return range[1] },
    focus() {},
    setSelectionRange(...next) { range = next },
    ownerDocument: { execCommand(command, _ui, insert) {
      commands.push(command)
      text = text.slice(0, range[0]) + (insert || '') + text.slice(range[1])
      return true
    } },
  }
  let prevented = 0
  const press = (extra = {}) => handleListNewLine({ key: 'Enter', shiftKey: true, target: node, preventDefault: () => { prevented += 1 }, ...extra })
  assert.equal(press({ shiftKey: false }), false)
  assert.equal(press(), true)
  assert.equal(text, '1. a\n2. ')
  assert.deepEqual(range, [8, 8])
  assert.equal(press(), true)
  assert.equal(text, '1. a\n')
  assert.deepEqual(commands, ['insertText', 'delete'])
  assert.equal(prevented, 2)
})

test('a key taken by an input method is told apart, also on React events', () => {
  assert.equal(isComposingKey({ key: 'Enter', nativeEvent: { isComposing: true } }), true)
  assert.equal(isComposingKey({ key: 'Enter', keyCode: 229 }), true)
  assert.equal(isComposingKey({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: false } }), false)
})

const messages = [
  { id: 'a', role: 'user', content: 'Fix the login page' },
  { id: 'b', role: 'assistant', content: 'Done' },
  { id: 'c', role: 'user', content: 'Run the tests' },
  { id: 'd', role: 'user', content: 'Run the tests' },
  { id: 'e', role: 'user', content: 'Scheduled check', automation: { id: 'x' } },
  { id: 'f', role: 'user', content: 'Event', timelineAction: true },
]

test('the history holds what the user wrote, newest first, without immediate repeats', () => {
  const prompts = collectPrompts(messages)
  assert.deepEqual(prompts.map((prompt) => prompt.id), ['d', 'a'])
  assert.deepEqual(searchPrompts(prompts, 'PAGE fix').map((prompt) => prompt.id), ['a'])
  assert.equal(stepPrompt(prompts, null, 'older').id, 'd')
  assert.equal(stepPrompt(prompts, 'd', 'older').id, 'a')
  assert.equal(stepPrompt(prompts, 'a', 'older'), null)
  assert.equal(stepPrompt(prompts, 'a', 'newer').id, 'd')
  assert.equal(stepPrompt(prompts, 'd', 'newer'), 'start')
  assert.equal(stepPrompt(prompts, null, 'newer'), null)
})

test('the arrows walk the history only from the end of the text', () => {
  const at = (selectionStart, extra = {}) => ({ key: 'ArrowUp', target: { value: 'abc', selectionStart, selectionEnd: selectionStart }, ...extra })
  assert.equal(historyDirection(at(3)), 'older')
  assert.equal(historyDirection(at(1)), '')
  assert.equal(historyDirection(at(3, { ctrlKey: true })), '')
  assert.equal(historyDirection(at(3, { key: 'ArrowDown' })), 'newer')
})
