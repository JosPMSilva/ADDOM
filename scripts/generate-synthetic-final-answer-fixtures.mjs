// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../tests/fixtures/cross-provider-final-answer')
const check = process.argv.includes('--check')
const tick = String.fromCharCode(96)
const code = value => tick + value + tick
const fence = tick.repeat(3)
const hash = value => crypto.createHash('sha256').update(value).digest('hex')
const json = value => JSON.stringify(value, null, 2) + '\n'
const sections = blocks => blocks.join('\n\n') + '\n'
const rule = '---'
const table = (headers, rows) => [
  '| ' + headers.join(' | ') + ' |',
  '| ' + headers.map(() => '---').join(' | ') + ' |',
  ...rows.map(row => '| ' + row.join(' | ') + ' |'),
].join('\n')
const topics = [
  ['queue', 'pending requests', 'the next item waits until its predecessor has a recorded outcome'],
  ['snapshot', 'saved revisions', 'the last complete revision remains readable while the next revision is assembled'],
  ['timer', 'scheduled checks', 'elapsed time is measured independently of the visible progress label'],
  ['channel', 'status messages', 'a message belongs to one run even when several workers report together'],
  ['buffer', 'partial records', 'an incomplete record stays private until its delimiter has been received'],
  ['index', 'search entries', 'a missing entry is reported explicitly rather than borrowed from a nearby record'],
  ['ledger', 'completed operations', 'every committed operation has a stable key and an independently checked result'],
  ['view', 'display rows', 'a row keeps its identity when a filter changes the order of the visible list'],
  ['cache', 'reusable results', 'an older cached result is replaced only after the new result is fully available'],
]
const topic = index => topics[index % topics.length]
const diagram = name => fence + 'mermaid\nflowchart LR\n  Start[' + name +
  '] --> Queue[Queued]\n  Queue --> Inspect[Inspect revision]\n  Inspect --> Commit[Commit result]\n  Commit --> View[Refresh view]\n' + fence

function lifecycle() {
  return sections([
    '# Orchard simulator: worker lifecycle',
    'This is a **fictional design review** for a garden sensor simulator. Paths, identifiers and observations are invented. The review exercises a long final answer with wide tables, inline ' + code('state') + ' values and a diagram.',
    diagram('Sensor sample'), rule, '## Lifecycle inventory',
    table(['Stage', 'Owned state', 'Observable contract'], Array.from({ length: 45 }, (_, i) => {
      const [name, subject, observation] = topic(i)
      return [code('stage_' + (i + 1) + '_' + name), '**' + subject + '** in ' + code('src/demo/' + name + '.mjs'),
        'Sample ' + (i + 1) + ': ' + observation + '.']
    })), rule, '## Boundary observations',
    ...Array.from({ length: 10 }, (_, i) => {
      const [name, subject, observation] = topic(i)
      return '**Boundary ' + (i + 1) + '.** The ' + code(name) + ' owns ' + subject + ': ' + observation +
        '. A cancellation may end the current run, but must not remove a revision already published to the reader. The synthetic test changes the input between inspections and checks both the old snapshot and the new completion marker.'
    }), rule, '## Recovery matrix',
    table(['Scenario', 'Expected recovery'], Array.from({ length: 9 }, (_, i) => {
      const [name, , observation] = topic(i)
      return [code('recovery_' + name), '**Preserve the last complete result.** Verify that ' + observation +
        '. Retry the same fixture step with a new revision key; keep the cancelled result distinct from the successful retry.']
    })), rule, '## Rendering checkpoints',
    table(['Checkpoint', 'Input', 'Visible result'], Array.from({ length: 20 }, (_, i) => {
      const [name, subject] = topic(i)
      return [code('checkpoint_' + (i + 1)), '**' + subject + '** from ' + code('demo_' + name + '_' + i),
        'The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result.']
    })), rule, '## Review outcome',
    'The simulator accepts a sample only after the inspection and commit stages agree on its revision. These are **synthetic expectations**, not observations of a real product. The fixture checks that a long document remains one final answer rather than becoming a set of tool cards.',
  ])
}

function persistence() {
  return sections([
    '# Orchard simulator: event persistence',
    'The fictional event journal records **sample transitions** for a local garden simulator. All events and paths are authored for this fixture. *No database capture is used.* The diagram describes a test scenario, not a production service.',
    diagram('Synthetic event'), rule, '## Journal fields',
    table(['Field', 'Type', 'Writer', 'Reader', 'Invariant', 'Failure case'], Array.from({ length: 31 }, (_, i) => {
      const [name, subject, observation] = topic(i)
      return [code('event_' + (i + 1) + '_' + name), i % 2 ? code('string') : code('integer'),
        '**Writer:** the sample ' + code(name) + ' records ' + subject + ' after inspection.',
        'The replay reader consumes only complete records with a known revision key.',
        'For sample ' + (i + 1) + ', ' + observation + '.',
        'If the row is interrupted, retain the preceding complete record and report the missing completion explicitly.']
    })), rule, '## Commit sequence',
    Array.from({ length: 7 }, (_, i) => {
      const [name, subject, observation] = topic(i)
      return (i + 1) + '. **Inspect ' + subject + '.** Read ' + code('src/demo/' + name + '.mjs') +
        ' before preparing the next synthetic event. Confirm that ' + observation +
        '. Keep the inspected revision key with the write so a later replay can distinguish the operation from its retry.'
    }).join('\n'), rule, '## Replay cases',
    table(['Case', 'Expected reconstruction'], Array.from({ length: 5 }, (_, i) => {
      const [name, subject, observation] = topic(i + 2)
      return [code('replay_' + name), '**' + subject + '** remain tied to their original run. Check that ' + observation +
        '. A second replay must reconstruct exactly the same text, preserve the table cells and leave no partial record visible.']
    })), rule, '## Verification order',
    Array.from({ length: 5 }, (_, i) => {
      const [name, subject, observation] = topic(i + 4)
      return (i + 1) + '. Compare the **' + name + ' revision** before and after a simulated interruption. The ' + subject +
        ' should demonstrate that ' + observation +
        '. Repeat with irregular stream boundaries and a final replacement; the completed document must remain byte-identical.'
    }).join('\n'),
  ])
}

function pager() {
  return sections([
    '## Orchard simulator: sample browser',
    'This **synthetic interface review** describes a fictional sample browser. Its long labels, tables and lists test final-document rendering. The imagined ' + code('sample_id') + ' identifies a garden reading; none of the rows comes from a saved conversation.',
    rule, '## Navigation summary',
    table(['Control', 'Behavior'], Array.from({ length: 4 }, (_, i) => {
      const [name, subject, observation] = topic(i)
      return [code('browse_' + name), '**' + subject + '** are shown in stable order. Confirm that ' + observation +
        '. The reader can move away and return without changing the selected sample.']
    })), rule, '## Visible row contracts',
    table(['Row', 'State', 'Display expectation'], Array.from({ length: 15 }, (_, i) => {
      const [name, subject, observation] = topic(i)
      return [code('sample_' + (i + 1)), '**' + subject + '** / ' + code(name),
        'The browser checks that ' + observation + '.']
    })), rule, '## Keyboard checks',
    Array.from({ length: 5 }, (_, i) => '- **Check ' + (i + 1) + ':** Focus the ' + code('sample_' + (i + 1)) +
      ' row and move to its next control. Keep the selected label readable; dismissing a menu returns focus to the control that opened it, without selecting another sample.').join('\n'),
    '## Empty and loading states',
    Array.from({ length: 4 }, (_, i) => '- **State ' + (i + 1) + ':** The ' + code(topic(i)[0]) +
      ' view explains what is waiting. An empty result remains distinct from an unfinished query. The browser keeps the query text and selected scope while a new synthetic response is prepared.').join('\n'),
    rule, '## Review checklist',
    table(['Case', 'Acceptance observation'], Array.from({ length: 12 }, (_, i) => {
      const [name, subject, observation] = topic(i + 3)
      return [code('case_' + (i + 1) + '_' + name), '**' + subject + '** retain their identity. Verify that ' + observation +
        '. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell.']
    })),
    'The browser review is an **invented fixture**, with no claims about a shipped application. The lists and tables deliberately span many lines so partial streaming, completion and reload all exercise the same Markdown document.',
  ])
}

const authorship = {
  license: 'MPL-2.0',
  generator: 'scripts/generate-synthetic-final-answer-fixtures.mjs',
  description: 'Original repository-authored fictional simulator review; no captured model response or database data.',
}
function write(relative, bytes) {
  const file = path.join(root, relative)
  if (check) {
    if (fs.readFileSync(file, 'utf8') !== bytes) throw new Error('Synthetic fixture is out of date: ' + relative)
  } else fs.writeFileSync(file, bytes)
}
for (const [name, build] of [['agent-lifecycle', lifecycle], ['event-persistence', persistence], ['pager-ux', pager]]) {
  const text = build()
  const fixtureId = 'long-answer-' + name
  const canonical = json({
    fixtureId, threadId: 'fixture-thread-' + name, turnId: 'fixture-turn-' + name, messageId: 'fixture-message-' + name,
    authorship, finalMarkdownSha256: hash(text),
    canonicalParts: [{
      partId: 'fixture-part-' + name, messageId: 'fixture-message-' + name,
      threadId: 'fixture-thread-' + name, turnId: 'fixture-turn-' + name,
      kind: 'final_markdown', ownership: 'final-document',
      status: 'completed', sequence: 1, appendOrder: 1, text,
    }],
  })
  write('long-answers/' + name + '/content.md', text)
  write('long-answers/' + name + '/canonical-parts.json', canonical)
  write('long-answers/' + name + '/meta.json', json({
    fixtureId, kind: 'long_answer', title: 'Synthetic orchard review: ' + name,
    sourceClass: 'synthetic-repo-authored', provider: 'synthetic', model: 'repo-authored',
    streamShape: 'mixed-opaque', semanticOwnership: 'final-answer',
    contentFile: 'content.md', canonicalPartsFile: 'canonical-parts.json',
    authorship, contentSha256: hash(text), canonicalPartsSha256: hash(canonical),
  }))
  console.log(name + ': ' + text.length + ' characters')
}
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'))
manifest.generatedAt = '2026-10-15T00:00:00Z'
manifest.longAnswerProvenance = { sourceClass: 'synthetic-repo-authored', ...authorship }
write('manifest.json', json(manifest))
