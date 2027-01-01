import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { buildExecutionEvidenceSections } from '../../src/renderer/components/chat/execution-evidence-view-model.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { formatToolClusterSummary } from '../../src/renderer/components/chat/live-execution-stream-clusters.mjs'
import { resolveCanonicalToolKind } from '../../src/renderer/store/chat/live-execution-store-activity.mjs'

let CommandEvidenceCard = null

before(async () => {
  CommandEvidenceCard = (await ssrLoadRendererModule('/components/chat/CommandEvidenceCard.jsx')).default
})

after(async () => {
  await closeViteSsrLoader()
})

const card = (evidence) => renderToStaticMarkup(React.createElement(CommandEvidenceCard, {
  sections: buildExecutionEvidenceSections({ toolKind: 'command', evidence }),
}))

test('an expanded command is one card: the command, unwrapped output, then duration and exit code', () => {
  const html = card({
    input: 'npm run lint',
    outputs: [
      { eventId: 'a', stream: 'stdout', detail: 'checking 12 files\n' },
      { eventId: 'b', stream: 'stderr', detail: 'src/app.js: unused variable\n' },
    ],
    result: 'exit 1',
    exitCode: 1,
    durationMs: 2400,
  })
  // The footer shows the exit code; a result that only restates it is not repeated.
  assert.doesNotMatch(html, /command-evidence-result/)
  assert.equal((html.match(/data-ui="command-evidence-card"/g) || []).length, 1)
  assert.match(html, /data-ui="command-evidence-command"[^>]*>.*\$ <\/span><span class="hljs-title">npm<\/span> run lint</)
  assert.match(html, /aria-label="Copy"/)
  // Output reads as a terminal: no wrapping, scrolls both ways, thin scrollbars.
  const output = html.match(/<pre[^>]*data-ui="command-evidence-output"[^>]*>/)?.[0] || ''
  assert.match(output, /\bwhitespace-pre\b/)
  assert.doesNotMatch(output, /pre-wrap|break-words/)
  assert.match(output, /\boverflow-auto\b/)
  assert.match(output, /\bexec-output-scroll\b/)
  assert.match(html, /data-stream="stderr" class="text-danger-soft"/)
  assert.match(html, /data-ui="command-evidence-footer"/)
  assert.match(html, /2\.4\s?s/)
  assert.match(html, /data-ui="command-evidence-exit-code">Exit code 1</)
  assert.match(html, /tabular-nums text-danger-soft/)
  // No section labels: the card itself says which part is which.
  assert.doesNotMatch(html, />Command<|>Output<|>Stderr<|>Duration</)
})

test('a successful exit code stays quiet and a running command has no footer yet', () => {
  assert.doesNotMatch(card({ input: 'ls', outputs: [{ stream: 'stdout', detail: 'a\nb' }], exitCode: 0 }), /text-danger-soft/)
  const running = card({ input: 'npm test', outputs: [{ stream: 'stdout', detail: 'ok 1' }] })
  assert.match(running, /data-ui="command-evidence-output"/)
  assert.doesNotMatch(running, /command-evidence-footer|Jump to latest/)
})

test('a result with more to say than the exit code stays at the end of the output', () => {
  assert.match(card({ input: 'npm test', outputs: [{ stream: 'stdout', detail: 'ok 1' }], result: 'Timed out after 120 s', exitCode: 124 }),
    /data-ui="command-evidence-result">\nTimed out after 120 s</)
})

test('dropped output is named above the output box', () => {
  const html = card({ input: 'npm test', outputs: [{ stream: 'stdout', detail: 'tail line\nlast line' }], outputTruncated: true, exitCode: 0 })
  assert.match(html, /data-ui="command-evidence-retention"[^>]*>Earlier output was omitted/)
})

test('a long tail starts at a full line, and the note above replaces the ellipsis marker', () => {
  const line = (i) => `line ${String(i).padStart(3, '0')} ${'progress-'.repeat(30)}`
  const detail = Array.from({ length: 80 }, (_, i) => line(i + 1)).join('\n')
  const sections = buildExecutionEvidenceSections({ toolKind: 'command', evidence: { input: 'node run.js', outputs: [{ stream: 'stdout', detail }] } })
  const value = sections.find((section) => String(section.key).startsWith('output:')).value
  // Within the character bound, behind the marker, the first kept line is whole.
  assert.match(value, /^…\nline \d{3} progress-/)
  assert.ok(value.length <= 12_002)
  const html = card({ input: 'node run.js', outputs: [{ stream: 'stdout', detail }], outputTruncated: true, exitCode: 0 })
  assert.match(html, /data-stream="stdout">line \d{3} progress-/)
})

test('the output follows live lines until the user scrolls up, and Jump to latest returns', () => {
  const source = fs.readFileSync(new URL('../../src/renderer/components/chat/CommandEvidenceCard.jsx', import.meta.url), 'utf8')
  // Live output is followed once per frame after paint, not with a layout read and write per chunk.
  assert.match(source, /scrollFrameRef\.current = requestAnimationFrame\(\(\) => \{\s+scrollFrameRef\.current = 0\s+if \(followingRef\.current\) scrollToEnd\(outputRef\.current\)\s+\}\)\s+\}, \[outputText\]\)/)
  assert.doesNotMatch(source, /useLayoutEffect/)
  assert.match(source, /node\.scrollHeight - node\.scrollTop - node\.clientHeight <= FOLLOW_SLACK_PX/)
  assert.match(source, /hasOutput && !following \?/)
  const css = fs.readFileSync(new URL('../../src/renderer/styles/chat-typography-map.css', import.meta.url), 'utf8')
  // The element selector outranks the light theme's scrollbar rule; scrollbar-width or
  // scrollbar-color would make Chromium ignore the webkit rules.
  assert.match(css, /pre\.exec-output-scroll::-webkit-scrollbar \{\s+width: 8px;\s+height: 8px;/)
  assert.doesNotMatch(css.slice(css.indexOf('pre.exec-output-scroll')), /scrollbar-(width|color)/)
})

test('a command moved to the background shows that it started and its job, not the note written for the model', () => {
  const html = card({
    input: 'npm test --workspace=@orbit/core',
    result: 'Background command started [job bg-1796653590830-1] (pwsh, pid 3016). ADDOM will notify you when it finishes (and wake your next turn if you pause now). Do not poll or sleep in a loop; continue independent work.',
    durationMs: 1400,
  })
  assert.match(html, /data-ui="command-evidence-background-start"[^>]*>Started in the background · job bg-1796653590830-1</)
  assert.doesNotMatch(html, /ADDOM will notify you|Do not poll|pid 3016/)
  assert.doesNotMatch(html, /data-ui="command-evidence-output"/)
  // The card is inset the same on both sides, inside the row's caret and status columns.
  assert.match(html, /data-ui="command-evidence-card"/)
  assert.match(html, /class="[^"]*\bml-5 mr-5\b[^"]*"/)
  const failedStart = card({ input: 'npm run dev', result: 'Background command stopped before startup completed [job bg-2] (pwsh).' })
  assert.match(failedStart, /Background command stopped before startup completed/, 'other background notes stay as written')
})

test('the row of a command left in the background says it was started, not that it ran', () => {
  const row = (result) => buildExecutionStreamItems({
    turnId: 'turn', status: 'completed', itemOrder: ['tool:run'], reasoningById: {},
    sessionsById: { run: { id: 'run', toolKind: 'command', toolName: 'run_command', state: 'succeeded', inputDetail: 'npm test', detail: result } },
  }, { tools: true })[0]
  assert.equal(row('Background command started [job bg-1-1] (pwsh, pid 3016).')?.label, 'Started npm test')
  assert.equal(row('12 tests passed')?.label, 'Ran npm test')
  assert.equal(formatToolClusterSummary([row('Background command started [job bg-1-1] (pwsh, pid 3016).')]), 'Started npm test', 'in a group too')
})

test('a command the agent described is named by that description, with a word only for what went differently', () => {
  const row = (session = {}, reason = 'Run the unit tests.') => buildExecutionStreamItems({
    turnId: 'turn', status: 'completed', itemOrder: ['tool:run'], reasoningById: {},
    sessionsById: { run: { id: 'run', toolKind: 'command', toolName: 'run_command', state: 'succeeded', inputDetail: 'npm test',
      fullIdentity: 'npm test', toolInput: { command: 'npm test', reason }, ...session } },
  }, { tools: true })[0]
  assert.equal(row().label, 'Run the unit tests')
  assert.equal(row({ state: 'active' }).label, 'Run the unit tests')
  assert.equal(row().fullIdentity, 'npm test', 'the hover and the opened row keep the command')
  assert.equal(formatToolClusterSummary([row()]), 'Run the unit tests', 'in a group too')
  assert.equal(row({ state: 'failed' }).label, 'Failed · Run the unit tests')
  assert.equal(row({ state: 'cancelled' }).label, 'Cancelled · Run the unit tests')
  assert.equal(row({ state: 'active', awaitingApproval: true }).label, 'Waiting for approval · Run the unit tests')
  assert.equal(row({ denyReason: 'user_denied', state: 'failed' }).identity, 'Run the unit tests')
  assert.equal(row({ detail: 'Background command started [job bg-1-1] (pwsh, pid 3016).' }).label, 'Started · Run the unit tests')
  assert.equal(row({ exitCode: 1 }).exitNote, 'Exited with code 1')
  assert.equal(row({}, '  ').label, 'Ran npm test', 'without a description the command names the row')
})

test('a step that puts questions to the user says so, and only a changed plan reads as a plan update', () => {
  const kind = (toolName, args) => resolveCanonicalToolKind({ toolName, toolInput: args })
  assert.equal(kind('plan_direction_update', { question_count: 2 }), 'question')
  assert.equal(kind('question_user', {}), 'question')
  assert.equal(kind('plan_direction_update', { question_count: 0 }), 'plan')
  const item = buildExecutionStreamItems({
    turnId: 'turn', status: 'completed', itemOrder: ['tool:ask'], reasoningById: {},
    sessionsById: { ask: { id: 'ask', toolKind: 'question', toolName: 'plan_direction_update', state: 'succeeded' } },
  }, { tools: true })[0]
  assert.equal(item.label, 'Asked for your input')
  assert.equal(formatToolClusterSummary([item, item]), 'Asked for your input')
  const written = { toolKind: 'file_write', toolName: 'plan_document_write', state: 'succeeded', identity: 'Plan.md' }
  const listed = { toolKind: 'file_list', toolName: 'list_directory', state: 'succeeded' }
  assert.doesNotMatch(formatToolClusterSummary([written, listed]), /Wrote/, 'the plan is not counted as a project file')
  assert.match(formatToolClusterSummary([written, listed]), /updated plan/i)
})

test('looking at a background command is named as a check and shows its command and output, not the data', () => {
  const activity = { toolName: 'list_background_commands' }
  assert.equal(resolveCanonicalToolKind(activity), 'command_check')
  const check = (value) => buildExecutionStreamItems({
    turnId: 'turn', status: 'completed', itemOrder: ['tool:check'], reasoningById: {},
    sessionsById: { check: { id: 'check', toolKind: 'command_check', ...activity, state: 'succeeded', inputDetail: 'npm test', detail: JSON.stringify(value) } },
  }, { tools: true })[0]
  const row = check({ job: { id: 'bg-1', status: 'running', command: 'npm test' }, output: '3 passed\n' })
  assert.equal(row.label, 'Checked background commands')
  assert.deepEqual(row.evidenceSections.map((section) => section.value), ['npm test', '3 passed'])
  assert.deepEqual(check({ jobs: [{ command: 'npm test' }, { command: 'npm run dev' }] }).evidenceSections.map((section) => section.value), ['npm test', 'npm run dev'])
})
