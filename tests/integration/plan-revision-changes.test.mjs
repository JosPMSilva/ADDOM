import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { changedLinePlaces } from '../../src/common/chat/diff-math.mjs'
import {
  readManagedPlanDocument, savePlanDirection, selectPlanAuthoringProfile, writeManagedPlanDocument,
} from '../../src/main/chat/plan-runtime-state.mjs'
import rehypePlanRevisionMarks, { planRevisionPlaces } from '../../src/renderer/components/chat/plan-revision-marks.mjs'

test('changed places name the lines of the new text and the old text; blank lines alone are no change', () => {
  assert.deepEqual(changedLinePlaces('a\nb\nc', 'a\nb\nc'), [])
  assert.deepEqual(changedLinePlaces('a\nb\nc\nd', 'a\nX\nc\nd\ne'), [{ start: 2, end: 2, before: 'b' }, { start: 5, end: 5, before: '' }])
  assert.deepEqual(changedLinePlaces('a\n\nb\n\nc', 'a\n\nc').map(({ start, end, before }) => [end < start, before]), [[true, 'b']])
  assert.deepEqual(changedLinePlaces('a\nb', 'a\n\nb'), [])
  assert.deepEqual(changedLinePlaces('a\n\nc', 'a\n\nb1\nb2\n\nc'), [{ start: 3, end: 4, before: '' }])
})

function marked(before, after, showRemoved = true) {
  return renderToStaticMarkup(React.createElement(ReactMarkdown, {
    remarkPlugins: [remarkGfm],
    rehypePlugins: [[rehypePlanRevisionMarks, { places: planRevisionPlaces(before, after), showRemoved }]],
  }, after)).replaceAll(' data-plan-added="true"', '').replaceAll(' data-plan-removed="true"', '').replaceAll('\n', '')
}

test('a revised paragraph marks only its new words, beside the ones they replace', () => {
  const before = '# Plan\n\nSort the targets by when they set, earliest first, then draw the list.'
  const after = '# Plan\n\nSort the targets by when they drop below 20°, earliest first, then draw the list.'
  assert.equal(marked(before, after),
    '<h1>Plan</h1><p>Sort the targets by when they <del>set,</del> <ins>drop below 20°,</ins> earliest first, then draw the list.</p>')
  assert.equal(marked(before, after, false),
    '<h1>Plan</h1><p>Sort the targets by when they <ins>drop below 20°,</ins> earliest first, then draw the list.</p>')
})

test('marks reach into bold text, code and links without breaking them', () => {
  assert.equal(marked(
    '**Files:** `src/a.ts` holds the list and [the guide](docs/a.md) explains it.',
    '**Files:** `src/b.ts` holds the list and [the new guide](docs/a.md) explains it.',
  ), '<p><strong>Files:</strong> <del>src/a.ts</del> <ins><code>src/b.ts</code></ins> holds the list and <a href="docs/a.md">the <ins>new</ins> guide</a> explains it.</p>')
})

test('two changed lines of one paragraph are both marked', () => {
  assert.equal(marked('first line stays here\nold one\nthird line stays here\nold two', 'first line stays here\nnew one\nthird line stays here\nnew two'),
    '<p>first line stays here<del>old</del> <ins>new</ins> onethird line stays here<del>old</del> <ins>new</ins> two</p>')
  assert.equal(marked('We keep a wrapped line here\nand the old end of it.', 'We keep a wrapped line there\nand the new end of it.'),
    '<p>We keep a wrapped line <del>here and the old</del> <ins>there</ins><ins>and the new</ins> end of it.</p>')
})

test('new, removed and rewritten passages are marked whole, and a new item leaves its neighbours alone', () => {
  assert.equal(marked('One.\n\nTwo.', 'One.\n\nTwo.\n\nThree is new.'), '<p>One.</p><p>Two.</p><p><ins>Three is new.</ins></p>')
  assert.equal(marked('One.\n\nGone for good.\n\nTwo.', 'One.\n\nTwo.'), '<p>One.</p><p><del>Gone for good.</del></p><p>Two.</p>')
  assert.equal(marked('One.\n\nGone for good.\n\nTwo.', 'One.\n\nTwo.', false), '<p>One.</p><p>Two.</p>')
  assert.equal(marked('- a\n- b\n- c', '- a\n- c'), '<ul><li>a</li><li><del>b</del></li><li>c</li></ul>')
  assert.equal(marked('- a\n- c', '- a\n- b\n- c'), '<ul><li>a</li><li><ins>b</ins></li><li>c</li></ul>')
  assert.equal(marked('Draw it with the old canvas code.', 'Everything here now says something else entirely.'),
    '<p><del>Draw it with the old canvas code.</del> <ins>Everything here now says something else entirely.</ins></p>')
})

test('text that a table replaced stands above the table, not inside its first cell', () => {
  const table = '| Shower | Peak |\n| --- | --- |\n| Lyrids | 22 April |'
  const html = marked('Intro.\n\nThe radiant is where meteors seem to come from.\n\nEnd.', `Intro.\n\n${table}\n\nEnd.`)
  assert.match(html, /^<p>Intro\.<\/p><p><del>The radiant is where meteors seem to come from\.<\/del><\/p><table><thead><tr><th><ins>Shower<\/ins>/)
  assert.doesNotMatch(marked('Intro.\n\nThe radiant.\n\nEnd.', `Intro.\n\n${table}\n\nEnd.`, false), /<del>/)
})

test('a changed table cell and a changed code block are marked in place', () => {
  const table = (cell) => `| Name | Step |\n| --- | --- |\n| list | ${cell} |`
  assert.match(marked(table('sort'), table('sort twice')), /<td>list<\/td><td>sort <ins>twice<\/ins><\/td>/)
  assert.match(marked('```js\nlet a = 1\n```', '```js\nlet a = 2\n```'), /<pre data-plan-changed="true"><code[^>]*>let a = 2/)
})

function readyPlan(t, turnId) {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-changes-'))
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-changes-project-'))
  t.after(() => { for (const dir of [userDataPath, projectRoot]) fs.rmSync(dir, { recursive: true, force: true }) })
  const options = { threadId: 'plan-changes', userDataPath, allowReadyForReviewRevision: true }
  const direction = savePlanDirection(projectRoot, { summary: 'Add CSV output.', expected_revision: 0 }, options)
  const selected = selectPlanAuthoringProfile(projectRoot, {
    selected_profile: 'implementation', expected_revision: direction.plan.revision,
    expected_direction_revision: direction.plan.direction.revision,
  }, options)
  let revision = selected.plan.revision
  const write = (input, turn) => {
    revision = writeManagedPlanDocument(projectRoot, { ...input, expected_revision: revision }, { ...options, turnId: turn }).plan.revision
    return readManagedPlanDocument(projectRoot, { ...options, withPrevious: true })
  }
  assert.equal(write({ content: '# CSV\n\nParse the flag.\n\nWrite the rows.\n\nTest it.' }, turnId).previousContent, '')
  return write
}

const plan = (...lines) => `# CSV\n\n${lines.join('\n\n')}`

test('a revised plan comes with the text before the revision, and the next revision replaces that', (t) => {
  const write = readyPlan(t, 'turn_1')
  const first = write({ edits: [{ old_text: 'Write the rows.', new_text: 'Stream the rows.' }] }, 'turn_2')
  assert.equal(first.previousContent.trim(), plan('Parse the flag.', 'Write the rows.', 'Test it.'))
  assert.equal(first.document.changes, undefined)
  const second = write({ edits: [{ old_text: '\n\nTest it.', new_text: '' }] }, 'turn_3')
  assert.equal(second.previousContent.trim(), plan('Parse the flag.', 'Stream the rows.', 'Test it.'))
})

test('several writes in one turn are compared with the plan from before that turn', (t) => {
  const write = readyPlan(t, 'turn_1')
  assert.equal(write({ edits: [{ old_text: 'Test it.', new_text: 'Test it well.' }] }, 'turn_1').previousContent, '', 'the user never saw the first draft')
  write({ edits: [{ old_text: 'Parse the flag.', new_text: 'Parse both flags.' }] }, 'turn_2')
  const read = write({ edits: [{ old_text: 'Write the rows.', new_text: 'Stream the rows.' }] }, 'turn_2')
  assert.equal(read.previousContent.trim(), plan('Parse the flag.', 'Write the rows.', 'Test it well.'))
  assert.deepEqual(planRevisionPlaces(read.previousContent, read.content).map((place) => place.start), [3, 5])
})
