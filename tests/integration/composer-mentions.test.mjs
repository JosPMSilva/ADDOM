import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readFileLines } from '../../src/main/ipc-handlers/file-line-excerpt.mjs'
import { suggestProjectSymbols } from '../../src/main/ipc-handlers/project-symbol-suggestions.mjs'
import { readThreadTextInDb } from '../../src/main/workspace/workspace-thread-text.mjs'
import { userWrittenText } from '../../src/main/chat/user-written-text.mjs'
import {
  attachComposerProjectFile, insertComposerReference, matchReferenceChats, referenceWithLines, splitReferenceLines,
} from '../../src/renderer/components/chat/composer-reference-utils.mjs'
import { resolveSkillQuery, resolveSlashCommandMenuState, skillMenuItems } from '../../src/renderer/components/chat/slash-command-registry.mjs'
import { buildHiddenPreludeHistoryMessage } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { isTurnMessageCandidate } from '../../src/renderer/components/chat/use-turn-message-composer.mjs'

const safePath = (project, relative) => path.resolve(project, relative)

function withProject(files, { git }, run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-symbols-'))
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), content)
  }
  if (git) execFileSync('git', ['init', '-q'], { cwd: root })
  return Promise.resolve(run(root)).finally(() => fs.rmSync(root, { recursive: true, force: true }))
}

const SYMBOL_FILES = {
  '.gitignore': 'dist/\n',
  'src/cart.js': '// cart\nexport function addToCart(item) {\n  const cartLine = item\n  return cartLine\n}\n\nexport class Cart {\n  size() { return 0 }\n}\n',
  'src/shop.py': 'def cart_total(items):\n    return sum(items)\n',
  'src/use.js': "import { addToCart } from './cart.js'\naddToCart(1)\n",
  'dist/cart.js': 'function addToCart() {}\n',
}

for (const git of [true, false]) {
  test(`symbols are found by name with their lines, ${git ? 'in' : 'outside'} a git project`, () => withProject(SYMBOL_FILES, { git }, async (root) => {
    const { symbols } = await suggestProjectSymbols(root, 'cart', safePath)
    assert.deepEqual(symbols, [
      { path: 'src/cart.js', name: 'Cart', startLine: 7, endLine: 9 },
      { path: 'src/shop.py', name: 'cart_total', startLine: 1, endLine: 2 },
      { path: 'src/cart.js', name: 'addToCart', startLine: 2, endLine: 5 },
    ])
    assert.deepEqual((await suggestProjectSymbols(root, 'ca', safePath)).symbols, [])
    assert.deepEqual((await suggestProjectSymbols(root, 'src/cart', safePath)).symbols, [])
    assert.deepEqual((await suggestProjectSymbols(root, 'nothingHere', safePath)).symbols, [])
  }))
}

test('lines after a path are read apart from it', () => {
  assert.deepEqual(splitReferenceLines('src/a.js:10-20'), { path: 'src/a.js', lines: { startLine: 10, endLine: 20 } })
  assert.deepEqual(splitReferenceLines('src/a.js:10-'), { path: 'src/a.js', lines: { startLine: 10, endLine: 10 } })
  assert.deepEqual(splitReferenceLines('src/a.js:20-1'), { path: 'src/a.js', lines: { startLine: 20, endLine: 20 } })
  for (const lines of ['0', '0-2', '-2', '-']) assert.deepEqual(splitReferenceLines(`src/a.js:${lines}`), { path: 'src/a.js', lines: null, invalid: true })
  assert.deepEqual(splitReferenceLines('src/a.js:'), { path: 'src/a.js', lines: null })
  assert.deepEqual(splitReferenceLines('src/a.js'), { path: 'src/a.js', lines: null })
  assert.equal(referenceWithLines('a.js', { startLine: 3, endLine: 9 }), 'a.js:3-9')
  assert.equal(referenceWithLines('a.js', { startLine: 3, endLine: 3 }), 'a.js:3')
})

test('an excerpt has only its lines and says where they are from', () => {
  const read = (lines, bytes = Buffer.from('one\r\ntwo\r\nthree\r\nfour')) => readFileLines(bytes, 'src/a.txt', lines)
  assert.equal(Buffer.from(read({ startLine: 2, endLine: 3 }).base64, 'base64').toString(), 'src/a.txt, lines 2-3 of 4:\n\ntwo\nthree\n')
  assert.match(Buffer.from(read({ startLine: 4, endLine: 99 }).base64, 'base64').toString(), /lines 4-4 of 4:\n\nfour\n$/)
  assert.equal(read({ startLine: 5, endLine: 6 }).error, 'lines_out_of_range')
  assert.equal(read({ startLine: 1, endLine: 2 }, Buffer.from([0xff, 0, 1])).error, 'not_text')
})

test('an excerpt of a sensitive file still asks first', async () => {
  const asked = []
  const rows = await attachComposerProjectFile({
    api: { readAttachment: () => assert.fail('must not read') }, projectFolder: 'p', filePath: '.env', lines: { startLine: 1, endLine: 2 },
    onAttachFiles: () => assert.fail('must not attach'), confirmSensitiveFile: async (filePath) => { asked.push(filePath); return false },
  })
  assert.deepEqual([rows, asked], [[], ['.env']])
})

test('an excerpt is attached under its file and lines', async () => {
  const names = []
  for (const lines of [{ startLine: 3, endLine: 5 }, { startLine: 1, endLine: 1 }]) {
    await attachComposerProjectFile({
      api: { readAttachment: async () => ({ ok: true, base64: btoa('x'), mediaType: 'text/plain' }) },
      projectFolder: 'p', filePath: 'src/a.js', lines, onAttachFiles: async ([file]) => { names.push(file.name); return [{}] },
    })
  }
  assert.deepEqual(names, ['src/a.js L3-5', 'src/a.js L1'])
})

test('a mentioned chat keeps its newest messages within the size', () => {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE chat_threads (id TEXT, title TEXT, archived INTEGER); CREATE TABLE chat_events (event_id INTEGER PRIMARY KEY, thread_id TEXT, kind TEXT, content TEXT)')
  db.exec("INSERT INTO chat_threads VALUES ('a', 'Fix the cart', 0), ('gone', 'Old', 1), ('empty', 'New', 0)")
  const add = db.prepare('INSERT INTO chat_events (thread_id, kind, content) VALUES (?, ?, ?)')
  for (const row of [['user_message', 'Why is it slow?'], ['tool_result', 'secret output'], ['midturn_user_message', 'Look at the cart'], ['assistant_message', 'I will read it.'], ['assistant_final', 'It was the loop.']]) add.run('a', ...row)
  assert.equal(readThreadTextInDb(db, 'a').text,
    '# Chat: Fix the cart\n\n## User\n\nWhy is it slow?\n\n## User\n\nLook at the cart\n\n## Assistant\n\nI will read it.\n\n## Assistant\n\nIt was the loop.\n')
  const small = readThreadTextInDb(db, 'a', { maxBytes: 512 + 12 + 60 })
  assert.match(small.text, /\(Earlier messages left out: 3\)/)
  assert.match(small.text, /It was the loop/)
  add.run('a', 'assistant_message', 'é'.repeat(1000))
  const cut = readThreadTextInDb(db, 'a', { maxBytes: 800 })
  assert.ok(Buffer.byteLength(cut.text) <= 800)
  assert.match(cut.text, /cut here/)
  assert.equal(readThreadTextInDb(db, 'gone').error, 'thread_not_found')
  assert.equal(readThreadTextInDb(db, 'empty').error, 'thread_empty')
  db.close()
})

const MORE_SYMBOLS = {
  'a.c': 'int totalPrice(int x) {\n  return x;\n}\n',
  'B.cs': 'class B\n{\n    public int totalPrice(int x)\n    {\n        return x;\n    }\n}\n',
  'c.ts': 'class Cart {\n  totalPrice(x: number) {\n    return x\n  }\n}\n',
  'd.go': 'package d\n\nfunc (c *Cart) totalPrice() int {\n\treturn 1\n}\n',
  'use.js': 'const x = totalPrice(1)\nif (totalPrice(2)) {\n}\n',
}

test('functions without a word that says so are found, and a folder linked out of the project is passed over', () => withProject(MORE_SYMBOLS, { git: true }, async (root) => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-outside-'))
  try {
    fs.writeFileSync(path.join(outside, 'z.js'), 'function totalPrice() {\n}\n')
    fs.symlinkSync(outside, path.join(root, 'linked'), 'junction')
    const inside = (project, relative) => {
      const file = fs.realpathSync(path.resolve(project, relative))
      if (path.relative(fs.realpathSync(project), file).startsWith('..')) throw new Error('outside')
      return file
    }
    const { symbols } = await suggestProjectSymbols(root, 'totalPrice', inside)
    assert.deepEqual(symbols.map((symbol) => symbol.path).sort(), ['B.cs', 'a.c', 'c.ts', 'd.go'])
  } finally { fs.rmSync(outside, { recursive: true, force: true }) }
}))

test('the chats offered are the other ones, latest first', () => {
  const threads = [
    { id: 'now', title: 'Cart now', lastEventAt: 9 }, { id: 'old', title: 'Old cart', lastEventAt: 1 }, { id: 'new', title: 'New CART', lastEventAt: 5 },
    { id: 'blank', title: 'Cart', hasPrompt: false }, { id: 'other', title: 'Login', lastEventAt: 7 },
  ]
  assert.deepEqual(matchReferenceChats(threads, 'cart', 'now').map((thread) => thread.id), ['new', 'old'])
})

test('a skill can be named anywhere, a path never opens the menu', () => {
  const skills = [{ name: 'release-notes', description: 'Writes usr notes.' }, { name: 'review', description: 'Taken by the command.' }, { name: 'notes', description: '' }]
  const labels = (text) => resolveSlashCommandMenuState({ draftText: text, skills }).items.filter((item) => item.skill).map((item) => item.label)
  assert.deepEqual(labels('Then use /no'), ['/notes', '/release-notes'])
  assert.deepEqual(labels('/rel'), ['/release-notes'])
  assert.deepEqual(labels('open /usr'), [])
  assert.deepEqual(labels('open /usr/no'), [])
  assert.deepEqual(labels('and/no'), [])
  assert.deepEqual(skillMenuItems(skills, 'review'), [])
  assert.deepEqual(resolveSkillQuery('a /no b', 5), { query: 'no', start: 2, end: 5 })
  assert.equal(resolveSkillQuery('a /notes', 5), null)
})

test('a skill typed in full comes before a command that only resembles it', () => {
  const skills = [{ name: 'audit', description: '' }, { name: 'audit-log', description: '' }]
  const labels = (text, caret) => resolveSlashCommandMenuState({ draftText: text, selectionStart: caret, selectionEnd: caret, skills }).items.map((item) => item.label)
  assert.deepEqual(labels('/audit', 6), ['/audit', '/review', '/audit-log'])
  // Inside the name nothing is being completed, so Enter sends.
  assert.deepEqual(labels('/audit-log', 4), [])
})

test('a skill chosen before the next word closes its menu', () => {
  const text = 'Use /aud now'
  const next = insertComposerReference(text, resolveSkillQuery(text, 8), '/audit')
  assert.deepEqual(next, { text: 'Use /audit now', caret: 11 })
  assert.equal(resolveSkillQuery(next.text, next.caret), null)
})

test('a message that starts with a skill joins the running turn; a command does not', () => {
  assert.equal(isTurnMessageCandidate('/release-notes for this week'), true)
  assert.equal(isTurnMessageCandidate('/council compare these'), false)
})

test('what the user wrote is read from plain and mixed messages', () => {
  const history = [{ role: 'user', content: 'one' }, { role: 'assistant', content: '/no' }, { role: 'user', content: [{ type: 'text', text: 'two' }, { type: 'image' }] }]
  assert.deepEqual(userWrittenText(history, 'three').split('\n').filter(Boolean), ['one', 'two', 'three'])
  const sent = [buildHiddenPreludeHistoryMessage({ kind: 'editor_selection_prelude', text: '// see /shipping' }), { role: 'user', content: 'Run /shipping', addomHistory: { kind: 'notice' } }]
  assert.ok(sent[0].content.includes('/shipping'))
  assert.doesNotMatch(userWrittenText(sent, 'hi'), /shipping/)
})
