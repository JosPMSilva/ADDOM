import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { formatToolClusterSummary } from '../../src/renderer/components/chat/live-execution-stream-clusters.mjs'
import { resolveDeniedToolLabel, resolveExecutionToolLabelParts } from '../../src/renderer/components/chat/live-execution-stream-labels.mjs'
import { initializeRendererI18n } from '../../src/renderer/i18n/init.mjs'

const PROFILE = { reasoning: true, tools: true, commentary: true }

// A helper's turn on a provider that reports each round's reasoning as one heading.
function turnOf(entries = []) {
  const turn = { status: 'completed', itemOrder: [], sessionsById: {}, reasoningById: {} }
  entries.forEach((entry, index) => {
    const id = `${entry.kind}-${index}`
    if (entry.kind === 'thought') {
      turn.reasoningById[id] = { id, role: 'reasoning', detail: entry.text }
      turn.itemOrder.push(`reasoning:${id}`)
      return
    }
    turn.sessionsById[id] = { id, toolKind: entry.toolKind || 'web', state: entry.state || 'succeeded', outputs: [],
      inputDetail: entry.input || `https://example.test/${index}`, detail: entry.detail || '',
      ...(entry.toolOutcome ? { toolOutcome: entry.toolOutcome } : {}), ...(entry.agentName ? { agentName: entry.agentName } : {}) }
    turn.itemOrder.push(`tool:${id}`)
  })
  return turn
}
const thought = (text) => ({ kind: 'thought', text })
const fetch = (extra = {}) => ({ kind: 'tool', toolKind: 'web', ...extra })
const flat = (items) => items.flatMap((item) => item.kind === 'cluster' ? item.items : [item])

before(async () => { await initializeRendererI18n({ uiLocale: 'en' }) })
after(async () => { await closeViteSsrLoader() })

test('every thought keeps its own row at its place, settled or live', async () => {
  const items = buildExecutionStreamItems(turnOf([
    thought('**Planning parallel fetches**'), fetch(), fetch(),
    thought('**Pausing briefly**'), fetch(),
  ]), PROFILE)
  assert.deepEqual(flat(items).map((item) => item.kind), ['reasoning', 'tool', 'tool', 'reasoning', 'tool'])
  const { default: CanonicalExecutionStream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  // Settled, a thought folds into its group with the steps around it, in order. Live, each titled
  // thought's row names its newest title; the newest one shimmers and lists nothing below its row.
  const live = buildExecutionStreamItems({ ...turnOf([thought('**Reading**'), fetch(),
    thought('**Checking the crate**\n\n**Checking the crate**\n\n**Writing**')]), status: 'active' }, PROFILE)
  const liveHtml = renderToStaticMarkup(React.createElement(CanonicalExecutionStream, { items: live, collapseReasoning: true, live: true }))
  assert.match(liveHtml, /chat-typo-exec-row-verb[^"]*">Reading</)
  assert.match(liveHtml, /addom-shimmer-text[^"]*" data-ui="execution-thought-title">Writing</)
  assert.match(liveHtml, /aria-label="Show reasoning: Writing"/)
  assert.doesNotMatch(liveHtml, /Reasoned|Thinking…|execution-thought-streaming|Checking the crate/)
})

test('a thought with no title streams as one Thinking… row; its text opens with the row', async () => {
  const { default: CanonicalExecutionStream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const live = buildExecutionStreamItems({ ...turnOf([fetch(), thought('**Files created** so far: two.')]), status: 'active' }, PROFILE)
  const html = renderToStaticMarkup(React.createElement(CanonicalExecutionStream, { items: live, collapseReasoning: true, live: true }))
  assert.match(html, /Thinking…/)
  assert.match(html, /data-thought-collapsed="true"/)
  assert.doesNotMatch(html, /so far: two|briefly/)
})

test('thoughts with no step between them are one thought', () => {
  const items = flat(buildExecutionStreamItems(turnOf([
    thought('**Reading the request**'), thought('**Choosing sources**'), fetch(),
    thought('The first page was blocked, so I will try the regional site next.'), fetch(),
  ]), PROFILE))
  assert.deepEqual(items.map((item) => item.kind), ['reasoning', 'tool', 'reasoning', 'tool'])
  assert.equal(items[0].label, '**Reading the request**\n\n**Choosing sources**')
})

test('the group summary names rate limits and blocked pages from the recorded category', async () => {
  const run = (outcomes) => formatToolClusterSummary(flat(buildExecutionStreamItems(turnOf(outcomes.map((toolOutcome) => (
    toolOutcome ? fetch({ state: 'failed', toolOutcome }) : fetch()))), PROFILE)))
  const throttled = { execution: 'not_started', category: 'throttled' }
  const blocked = { execution: 'failed', category: 'site_blocked', httpStatus: 403 }
  const siteRate = { execution: 'failed', category: 'site_rate_limited', httpStatus: 429 }
  const other = { execution: 'failed', category: 'http_error', httpStatus: 404 }
  // One page fetched is named by its address, as in any small group.
  assert.match(run([null, throttled, siteRate, blocked, other]), /^Fetched \S+, 4 failed \(2 rate-limited, 1 blocked by the site\)$/)
  assert.equal(run([throttled, throttled, blocked]), '3 tools failed (2 rate-limited, 1 blocked by the site)')
  // Failures without a category show only the count.
  assert.match(run([null, {}, {}]), /^Fetched \S+, 2 failed$/)
  await initializeRendererI18n({ uiLocale: 'de' })
  assert.match(run([null, throttled, blocked]), /, Fehlgeschlagen: 2 \(Ratenlimit: 1, Von der Website blockiert: 1\)$/)
  await initializeRendererI18n({ uiLocale: 'en' })
})

test("ADDOM's own refusals say what stopped the step; only the user's choice reads as a denial", () => {
  assert.equal(resolveDeniedToolLabel('agent_round_budget_exhausted', 'budget_exceeded'), 'Budget reached')
  assert.equal(resolveDeniedToolLabel('agent_tool_unavailable', 'tool_unavailable'), 'Not available to this agent')
  assert.equal(resolveDeniedToolLabel('user_denied', 'approval_denied'), 'Denied by you')
  assert.equal(resolveDeniedToolLabel('timeout', 'approval_denied'), 'Approval expired')
  assert.equal(resolveDeniedToolLabel('policy_denied', 'policy_blocked'), 'Action denied')
  const [step] = buildExecutionStreamItems(turnOf([fetch({ state: 'failed', toolOutcome: { decision: 'blocked', category: 'budget_exceeded' } })]), PROFILE)
  assert.equal(step.failureCategory, 'budget_exceeded')
})

test('a step whose completion was never recorded says so in its Details instead of showing nothing', async () => {
  const missing = { execution: 'unknown', code: 'agent_tool_completion_missing' }
  const [step] = buildExecutionStreamItems(turnOf([fetch({ toolKind: 'agent_wait', state: 'interrupted', toolOutcome: missing })]), PROFILE)
  assert.equal(step.expandable, true)
  assert.deepEqual(step.evidenceSections.filter((section) => section.key.startsWith('result')).map((section) => [section.key, section.value]),
    [['result-missing', 'No result was recorded for this step.']])
  const [reported] = buildExecutionStreamItems(turnOf([fetch({ state: 'interrupted', detail: 'Partial page.', toolOutcome: missing })]), PROFILE)
  assert.equal(reported.evidenceSections.some((section) => section.key === 'result-missing'), false, 'a recorded result is shown as is')
  const { EvidenceDetail } = await ssrLoadRendererModule('/components/chat/ExecutionEvidenceDisclosure.jsx')
  await initializeRendererI18n({ uiLocale: 'pt-BR' })
  try {
    const html = renderToStaticMarkup(React.createElement(EvidenceDetail, { sections: step.evidenceSections }))
    assert.match(html, /Nenhum resultado foi registrado para esta etapa\./)
  } finally {
    await initializeRendererI18n({ uiLocale: 'en' })
  }
})

test('a stopped agent step with nothing to name still says which step stopped', async () => {
  const label = (toolKind, state) => resolveExecutionToolLabelParts({ toolKind, state }).label
  assert.equal(label('agent_wait', 'interrupted'), 'Wait for an agent interrupted')
  assert.equal(label('agent_start', 'cancelled'), 'Agent start cancelled')
  assert.equal(label('agent_list', 'interrupted'), 'Agent check interrupted')
  assert.equal(label('agent_wait', 'succeeded'), 'Waited for an agent', 'settled steps keep their verb')
  await initializeRendererI18n({ uiLocale: 'de' })
  try {
    assert.equal(label('agent_message', 'interrupted'), 'Unterbrochen · Nachricht an einen Agenten')
  } finally {
    await initializeRendererI18n({ uiLocale: 'en' })
  }
})

test('an agent step the run linked to an agent is named after it; an unlinked one keeps the plain verb', async () => {
  const label = (toolKind, state, agentName) => resolveExecutionToolLabelParts({ toolKind, state, agentName }).label
  assert.equal(label('agent_start', 'succeeded', 'Autodoc scout'), 'Started Autodoc scout')
  assert.equal(label('agent_message', 'running', 'Autodoc scout'), 'Sending a message to Autodoc scout')
  assert.equal(label('agent_wait', 'failed', 'Autodoc scout'), 'Waiting for Autodoc scout failed')
  assert.equal(label('agent_start', 'succeeded', ''), 'Started an agent')
  assert.equal(label('agent_list', 'succeeded', 'Autodoc scout'), 'Checked on agents', 'a check is not about one agent')
  const [step] = buildExecutionStreamItems(turnOf([fetch({ toolKind: 'agent_start', agentName: 'Autodoc scout' })]), PROFILE)
  assert.equal(step.label, 'Started Autodoc scout')
  await initializeRendererI18n({ uiLocale: 'pt-BR' })
  try {
    assert.equal(label('agent_start', 'succeeded', 'Autodoc scout'), 'Iniciou Autodoc scout')
  } finally {
    await initializeRendererI18n({ uiLocale: 'en' })
  }
})

test('a code fence still open in the newest live commentary renders cleanly via FinalAnswerDocument', async () => {
  const { default: CanonicalExecutionStream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const render = (language, live) => renderToStaticMarkup(React.createElement(CanonicalExecutionStream, {
    live,
    items: [{ id: 'commentary-1', kind: 'commentary', label: `\`\`\`${language}\n{"type":"bar","title":"Or` }],
  }))
  for (const language of ['addom-chart', 'json']) {
    assert.doesNotMatch(render(language, true), /Unformatted segment/, language)
    assert.match(render(language, true), /data-final-answer-document="true"/, language)
  }
  const chart = render('addom-chart', true)
  assert.match(chart, /data-ui="answer-drawing"/)
  assert.doesNotMatch(chart, /chart-invalid/)
  const mockup = (live) => renderToStaticMarkup(React.createElement(CanonicalExecutionStream, {
    live, items: [{ id: 'commentary-1', kind: 'commentary', label: '```addom-mockup\n<h1>Tide</h1>' }],
  }))
  assert.match(mockup(true), /data-ui="answer-drawing"/)
  assert.doesNotMatch(mockup(true), /data-chat-render="mockup"/)
  assert.match(mockup(false), /data-chat-render="mockup"/)
})
