import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import React from 'react'
import fs from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  resolveAgentConversationRoutePresentation,
  resolveAgentDefinitionLabel,
  resolveAgentConversationSpend,
} from '../../src/renderer/components/agents/agent-conversation-view-model.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

const node = {
  providerId: 'deepseek', modelId: 'deepseek-flash', roleLabel: 'Preset reviewer',
  metadata: { agentDefinition: { kind: 'ad_hoc', label: 'Reviewer A', reasoningEffort: 'high', instructions: 'Review only.' } },
}

test('helper presentation shows its own label and localized reasoning on its actual route', () => {
  assert.equal(resolveAgentDefinitionLabel(node), 'Reviewer A')
  assert.equal(resolveAgentDefinitionLabel({ roleLabel: 'Preset reviewer' }), 'Preset reviewer')
  const route = resolveAgentConversationRoutePresentation({ node, providers: [{ id: 'deepseek', name: 'DeepSeek', models: [{ id: 'deepseek-flash', label: 'DeepSeek V4.1 Flash' }] }], t: (key, options) => {
    if (key.endsWith('.buttonAriaLabel')) return `Esforço de raciocínio: ${options.value}`
    return options.defaultValue === 'High' ? 'Alto' : options.defaultValue
  } })
  assert.equal(route.label, 'DeepSeek · DeepSeek V4.1 Flash · Esforço de raciocínio: Alto')
  assert.equal(resolveAgentConversationRoutePresentation({ node }).reasoningLabel, 'Reasoning effort: High')
  assert.equal(route.reasoningEffort, 'high')
})

test('helper route names no effort when the role uses the provider default', () => {
  const route = resolveAgentConversationRoutePresentation({
    node: { ...node, metadata: { agentDefinition: { ...node.metadata.agentDefinition, reasoningEffort: 'provider_default' } } },
    providers: [{ id: 'deepseek', name: 'DeepSeek', models: [{ id: 'deepseek-flash', label: 'DeepSeek V4.1 Flash' }] }],
  })
  assert.equal(route.label, 'DeepSeek · DeepSeek V4.1 Flash')
  assert.equal(route.reasoningEffort, undefined)
  assert.equal(route.reasoningLabel, undefined)
})

test('helper cost uses its own measured usage and preserves included, local and unavailable costs', () => {
  assert.equal(resolveAgentConversationSpend({}), null)
  assert.equal(resolveAgentConversationSpend({ exclusiveUsage: { totalTokens: 0, costUsd: 0 } }), null)
  const usage = { totalTokens: 123, inputTokens: 100, outputTokens: 23, cachedInputTokens: 5, costUsd: 0.02, costAvailable: true }
  const spend = resolveAgentConversationSpend({ exclusiveUsage: usage, inclusiveUsage: { ...usage, costUsd: 20 } })
  assert.equal(spend.costUsd, 0.02)
  assert.equal(spend.cachedReadTokens, 5)
  assert.equal(resolveAgentConversationSpend({ exclusiveUsage: { ...usage, costAvailable: false, costBasis: 'unknown' } }).costUsd, null)
  assert.equal(resolveAgentConversationSpend({ exclusiveUsage: { ...usage, costBasis: 'included_in_plan' } }).includedInPlan, true)
  assert.equal(resolveAgentConversationSpend({ exclusiveUsage: { ...usage, costBasis: 'local_no_charge' } }).localNoCharge, true)
})

test('agent view shows helper label, route and own cost even without a follow-up composer', async () => {
  const { default: View } = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
  const html = renderToStaticMarkup(React.createElement(View, { conversation: {
    node: { ...node, id: 'helper-a', capabilitySnapshot: {}, exclusiveUsage: { inputTokens: 100, outputTokens: 23, totalTokens: 123, costUsd: 0.02, costAvailable: true } },
    ancestry: [], items: [], durableConversation: { turns: [], messages: [], mailbox: [] }, pending: false,
  } }))
  assert.match(html, /Reviewer A/)
  assert.match(html, /data-ui="agent-conversation-route"/)
  assert.match(html, /DeepSeek.*High/)
  assert.match(html, /Estimated cost: \$0\.0200/)
  assert.doesNotMatch(html, /Preset reviewer/)
})

test('navigator and step references show the helper route and reasoning', async () => {
  const { default: Row } = await ssrLoadRendererModule('/components/agents/AgentNavigatorRow.jsx')
  const { default: Group } = await ssrLoadRendererModule('/components/agents/AgentStreamReferenceGroup.jsx')
  const row = { ...node, key: 'run-a:helper-a', nodeId: 'helper-a', runId: 'run-a', label: 'Reviewer A', status: 'completed', depth: 0, indent: 0 }
  const navigator = renderToStaticMarkup(React.createElement(Row, { row, statusLabel: 'Completed' }))
  assert.match(navigator, /data-ui="agent-navigator-route"/)
  assert.match(navigator, /DeepSeek.*High/)
  const stream = renderToStaticMarkup(React.createElement(Group, { item: { id: 'agents-a', references: [row] } }))
  assert.match(stream, /data-ui="agent-stream-reference-route"/)
  assert.match(stream, /Reviewer A/)
  assert.match(stream, /DeepSeek.*High/)
  // The role has its own line; route and task follow on the lines below, not beside it.
  assert.match(stream, /<span class="flex w-full min-w-0 items-center gap-2">.*?Reviewer A.*?<\/span><\/span><span class="[^"]*pl-3\.5[^"]*" data-ui="agent-stream-reference-detail"><span class="block truncate"[^>]*data-ui="agent-stream-reference-route">[^<]*DeepSeek/)
})

test('a step reference says how many subagents its agent started', async () => {
  const { default: Group } = await ssrLoadRendererModule('/components/agents/AgentStreamReferenceGroup.jsx')
  const row = { ...node, key: 'run-a:helper-a', nodeId: 'helper-a', runId: 'run-a', label: 'Coordinator', status: 'completed', depth: 0, indent: 0 }
  const withHelper = renderToStaticMarkup(React.createElement(Group, { item: { id: 'agents-a', references: [{ ...row, descendantAgents: 1 }] } }))
  assert.match(withHelper, /data-ui="agent-stream-reference-subagents"[^>]*><span aria-hidden="true">· <\/span>1 subagent</)
  const alone = renderToStaticMarkup(React.createElement(Group, { item: { id: 'agents-a', references: [{ ...row, descendantAgents: 0 }] } }))
  assert.doesNotMatch(alone, /agent-stream-reference-subagents/)
})

test('Agents settings explains task-defined agents and optional presets in every shipped locale', () => {
  const root = new URL('../../src/renderer/i18n/locales/', import.meta.url)
  const locales = fs.readdirSync(root)
  const english = JSON.parse(fs.readFileSync(new URL('en/settings.json', root), 'utf8')).blocks.moaAgents.description
  assert.match(english, /create its own agents.*optional presets/)
  for (const locale of locales) {
    const value = JSON.parse(fs.readFileSync(new URL(`${locale}/settings.json`, root), 'utf8')).blocks.moaAgents.description
    assert.ok(value, locale)
    if (locale !== 'en') assert.notEqual(value, english, locale)
  }
})

test('navigator rows read the answer preview as plain text and sections stay calm', async () => {
  const { default: Row } = await ssrLoadRendererModule('/components/agents/AgentNavigatorRow.jsx')
  const { plainAgentPreview } = await ssrLoadRendererModule('/components/agents/plain-agent-preview.mjs')
  assert.equal(plainAgentPreview('# prelaunch\n\n- **Found** `package.json`'), 'Found package.json', 'a leading title is skipped')
  assert.equal(plainAgentPreview('## Resultado\nNo encontré una oferta.'), 'No encontré una oferta.')
  assert.equal(plainAgentPreview('1. First step'), 'First step')
  const row = { ...node, key: 'run-a:helper-a', nodeId: 'helper-a', runId: 'run-a', label: 'Reviewer A', status: 'completed', depth: 0, indent: 0, preview: '# prelaunch' }
  const html = renderToStaticMarkup(React.createElement(Row, { row, statusLabel: 'Completed' }))
  assert.match(html, /title="prelaunch"[^>]*>prelaunch</)
  assert.doesNotMatch(html, /# prelaunch/)

  const section = fs.readFileSync(new URL('../../src/renderer/components/agents/AgentNavigatorSection.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(section, /uppercase|tracking-/)
  const panel = fs.readFileSync(new URL('../../src/renderer/components/agents/AgentNavigatorPanel.jsx', import.meta.url), 'utf8')
  // An empty Active section is shown only when nothing has finished either.
  assert.match(panel, /\{model\.active\.length > 0 \|\| model\.doneTotal === 0 \? \(/)
})

test('agent preview formatting preserves code literals and incomplete Markdown', async () => {
  const { plainAgentPreview } = await ssrLoadRendererModule('/components/agents/plain-agent-preview.mjs')
  assert.equal(plainAgentPreview('Read `src/__tests__/case.js` and `x ** 2`.'), 'Read src/__tests__/case.js and x ** 2.')
  assert.equal(plainAgentPreview('```js\nconst __name__ = "**literal**";\n```'), 'const __name__ = "**literal**";')
  assert.equal(plainAgentPreview('> - **Finding**\n>   1. Check [the file](https://example.invalid).'), 'Finding Check the file.')
  assert.equal(plainAgentPreview('pre**launch** and **unfinished'), 'prelaunch and **unfinished')
  assert.equal(plainAgentPreview('#include <stdio.h>\nC# uses 1.23'), '#include <stdio.h> C# uses 1.23')
  assert.equal(plainAgentPreview(''), '')
})
