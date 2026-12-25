import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { initializeRendererI18n } from '../../src/renderer/i18n/init.mjs'
import {
  formatExecutionToolLabel,
  resolveExecutionToolLabelParts,
  resolveToolStatusPresentation,
} from '../../src/renderer/components/chat/live-execution-stream-labels.mjs'
import { formatToolClusterSummary } from '../../src/renderer/components/chat/live-execution-stream-clusters.mjs'
import { summarizeExecutionActions } from '../../src/renderer/components/chat/execution-collapsed-summary.mjs'

test('delegation counts executed helpers and catalog reads never claim an agent ran', async () => {
  const { mapActivityToCanonicalExecutionEvents, resolveCanonicalToolKind } = await import('../../src/renderer/store/chat/live-execution-store-activity.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })
  assert.notEqual(resolveCanonicalToolKind({ toolName: 'agent_catalog' }), 'agent')
  const [event] = mapActivityToCanonicalExecutionEvents({ turnId: 'turn-count', stepId: 'delegate-count', type: 'result',
    toolName: 'delegate_tasks', result: 'completed', moa: { executedTaskCount: 2 } })
  assert.equal(event.output.agentCount, 2)
  const item = { kind: 'tool', toolKind: 'agent', state: 'succeeded', agentCount: 2 }
  assert.equal(summarizeExecutionActions({ items: [item], t: (key, opts) => opts?.defaultValue || key }), 'Ran 2 agents')
  assert.equal(formatToolClusterSummary([item]), 'Ran 2 agents')
  assert.equal(summarizeExecutionActions({ items: [{ ...item, agentCount: 0 }], t: key => key }), '')
})

test('a group summary reads as one sentence of verbs in every locale', async () => {
  const tools = (toolKind, count, state = 'succeeded') => Array.from({ length: count }, () => ({ toolKind, state }))
  const group = [...tools('web', 3), ...tools('agent_start', 2), ...tools('agent_message', 2), ...tools('agent_list', 2), ...tools('web', 21, 'failed')]
  await initializeRendererI18n({ uiLocale: 'en' })
  assert.equal(formatToolClusterSummary(group),
    'Fetched 3 pages, started 2 agents, sent 2 messages to agents, checked on agents 2 times, 21 pages not opened')
  // Failures of the same kind as everything else keep the short count; another kind says "steps".
  assert.equal(formatToolClusterSummary([...tools('web', 3), ...tools('web', 1, 'failed')]), 'Fetched 3 pages, 1 failed')
  assert.equal(formatToolClusterSummary([...tools('file_read', 1), ...tools('browser', 1, 'failed')]), 'Read 1 file, 1 step failed')
  assert.equal(formatToolClusterSummary([...tools('search', 1), ...tools('browser', 2)]), 'Ran a search, used the browser 2 times')
  // A name or acronym keeps its capitals; German keeps the capitals that mark its nouns.
  assert.equal(formatToolClusterSummary([...tools('command', 1), { toolKind: 'file_read', state: 'succeeded', identity: 'README.md', inputDetail: 'README.md' }]),
    'Read README.md, ran a command')
  await initializeRendererI18n({ uiLocale: 'de' })
  assert.match(formatToolClusterSummary([...tools('web', 3), ...tools('agent_start', 2)]), /, 2 Agenten gestartet$/)
  await initializeRendererI18n({ uiLocale: 'tr' })
  assert.match(formatToolClusterSummary([...tools('web', 3), ...tools('agent_list', 2)]), /, ajanlar 2 kez kontrol edildi$/)
  await initializeRendererI18n({ uiLocale: 'en' })
})

test('a stopped or partly failed delegation never reads as all its agents having run', async () => {
  const { mapActivityToCanonicalExecutionEvents } = await import('../../src/renderer/store/chat/live-execution-store-activity.mjs')
  const { countDelegationAgents } = await import('../../src/common/chat/delegation-completion.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })
  const t = (key, opts) => opts?.defaultValue || key
  const stoppedRun = { executedTaskCount: 3, agents: [{ status: 'cancelled' }, { status: 'cancelled' }, { status: 'failed' }] }
  const [event] = mapActivityToCanonicalExecutionEvents({ turnId: 'turn-stop', stepId: 'delegate-stop', type: 'result',
    toolName: 'delegate_tasks', result: 'stopped', moa: stoppedRun })
  assert.deepEqual([event.output.agentCount, event.output.agentStopped, event.output.agentFailed], [0, 2, 1])
  const item = { kind: 'tool', toolKind: 'agent', state: 'succeeded', agentCount: 0, agentStopped: 2, agentFailed: 1 }
  assert.equal(summarizeExecutionActions({ items: [item], t }), '2 agents stopped · 1 agent failed')
  assert.equal(summarizeExecutionActions({ items: [{ ...item, agentCount: 2, agentStopped: 0 }], t }), 'Ran 2 agents · 1 agent failed')
  // A run longer than the per-agent rows falls back to its summary; skipped helpers never count.
  assert.deepEqual(countDelegationAgents({ agents: [{ status: 'completed' }], summary: { total: 40, completed: 35, aborted: 3 } }),
    { ran: 35, stopped: 3, failed: 2 })
  assert.deepEqual(countDelegationAgents({ agents: [{ status: 'completed' }, { status: 'skipped' }] }), { ran: 1, stopped: 0, failed: 0 })
  assert.deepEqual(countDelegationAgents({ executedTaskCount: 2 }), { ran: 2, stopped: 0, failed: 0 })
  // An agent stopped at its token budget was cut off, not failed.
  const cutRun = { agents: [{ status: 'completed' }, { status: 'budget_exceeded' }] }
  assert.deepEqual(countDelegationAgents(cutRun), { ran: 1, stopped: 0, failed: 0, cutOff: 1 })
  assert.deepEqual(countDelegationAgents({ agents: [], summary: { total: 30, completed: 25, aborted: 1, budgetExceeded: 2 } }),
    { ran: 25, stopped: 1, failed: 2, cutOff: 2 })
  const [cutEvent] = mapActivityToCanonicalExecutionEvents({ turnId: 'turn-cut', stepId: 'delegate-cut', type: 'result',
    toolName: 'delegate_tasks', result: 'done', moa: cutRun })
  assert.deepEqual([cutEvent.output.agentCount, cutEvent.output.agentCutOff, cutEvent.output.agentFailed], [1, 1, undefined])
  assert.equal(summarizeExecutionActions({ items: [{ ...item, agentCount: 1, agentStopped: 0, agentFailed: 0, agentCutOff: 1 }], t }),
    'Ran 1 agent · 1 agent cut off')
  await initializeRendererI18n({ uiLocale: 'pt-BR' })
  const { default: i18n } = await import('i18next')
  assert.equal(summarizeExecutionActions({ items: [item], t: i18n.t.bind(i18n) }), '2 agentes parados · 1 agente falhou')
  await initializeRendererI18n({ uiLocale: 'en' })
})

test('Portuguese execution labels translate semantic actions while retaining exact identities', async () => {
  await initializeRendererI18n({ uiLocale: 'pt-BR' })
  assert.equal(formatExecutionToolLabel({ toolKind: 'agent', state: 'done' }), 'Executou agente')
  assert.equal(formatExecutionToolLabel({ toolKind: 'search', state: 'running', inputDetail: 'TODO' }), 'Pesquisando TODO')
  const command = resolveExecutionToolLabelParts({ toolKind: 'command', state: 'done', inputDetail: 'npm test' })
  assert.deepEqual(command, { label: 'Executou npm test', verb: 'Executou', identity: 'npm test' })
  assert.equal(resolveToolStatusPresentation('failed').accessibleStatus, 'Falhou')
  assert.equal(resolveToolStatusPresentation('cancelled').accessibleStatus, 'Cancelado')
  assert.equal(formatToolClusterSummary(Array.from({ length: 4 }, () => ({ toolKind: 'agent', state: 'done' }))), 'Executou · 4 agentes')
  // The turn header joins verb and count with a space; the noun must not appear twice.
  const { default: i18n } = await import('i18next')
  assert.equal(summarizeExecutionActions({ items: [{ kind: 'tool', toolKind: 'agent', state: 'succeeded', agentCount: 1 }], t: i18n.t.bind(i18n) }), 'Executou 1 agente')
  assert.doesNotMatch(formatToolClusterSummary([{ toolKind: 'command', state: 'failed', inputDetail: 'npm test' }]), /failed|tool/)
  await initializeRendererI18n({ uiLocale: 'en' })
  assert.equal(formatExecutionToolLabel({ toolKind: 'command', state: 'done', inputDetail: 'npm test' }), 'Ran npm test')
  // The step row ellipsizes at its width, so the label keeps the part where two similar commands differ.
  const script = "$j = Get-Content -Raw 'frontend/package-lock.json' | ConvertFrom-Json -AsHashtable"
  assert.equal(formatExecutionToolLabel({ toolKind: 'command', state: 'done', inputDetail: script }), `Ran ${script}`)
})

test('Portuguese review copy uses complete local labels and accurate message actions', () => {
  const core = JSON.parse(fs.readFileSync('src/renderer/i18n/locales/pt-BR/core.json', 'utf8'))
  const settings = JSON.parse(fs.readFileSync('src/renderer/i18n/locales/pt-BR/settings.json', 'utf8'))
  assert.equal(settings.categories.providers.label, 'Provedores')
  assert.equal(settings.categories.toolsSafety.label, 'Segurança')
  assert.equal(settings.categories.dataPrivacy.label, 'Dados')
  assert.equal(settings.blocks.language.title, 'Idioma')
  assert.doesNotMatch(settings.blocks.language.systemDefaultDescription, /o tokens técnico/)
  assert.doesNotMatch(settings.blocks.language.systemDefaultDescription, /\[\[canon:backend\]\]|permanecem em inglês/)
  assert.match(settings.blocks.language.systemDefaultDescription, /respostas do assistente dependem do seu pedido/)
  assert.equal(core.sourceControl.filters.staged, 'Preparados')
  assert.doesNotMatch(core.sourceControl.commit.disabledPlaceholder, /Stage files/)
  assert.equal(core.executionStream.result.terminalWrite, 'Enviou entrada ao terminal')
  assert.equal(core.messageActions.retry, 'Tentar novamente')
  assert.equal(core.messageActions.edit, 'Editar como nova mensagem')
})

test('execution labels and counted summaries resolve in every shipped locale', async () => {
  for (const locale of fs.readdirSync('src/renderer/i18n/locales')) {
    await initializeRendererI18n({ uiLocale: locale })
    for (const kind of ['command', 'file_read', 'git_status', 'git_diff', 'git_log', 'file_write', 'file_edit', 'file_delete', 'search', 'plan', 'web', 'browser', 'agent', 'tool', 'image_generate', 'agent_start', 'agent_wait', 'agent_message', 'conversation_search', 'conversation_read']) {
      for (const state of ['active', 'done', 'failed', 'cancelled', 'interrupted']) {
        const label = formatExecutionToolLabel({ toolKind: kind, state })
        assert.ok(label, `${locale} ${kind} ${state}`)
        assert.doesNotMatch(label, /executionStream\.|\{count|\{\{/, `${locale}: ${label}`)
      }
      for (const count of [0, 1, 2, 4, 5]) {
        const label = formatToolClusterSummary(Array.from({ length: count }, () => ({ toolKind: kind, state: 'done' })))
        assert.doesNotMatch(label, /executionStream\.|\{count|\{\{/, `${locale}: ${label}`)
      }
    }
  }
  await initializeRendererI18n({ uiLocale: 'en' })
})

test('the collapsed step header keeps a counted action as one phrase in every locale', async () => {
  const tool = (toolKind, identity) => ({ kind: 'tool', toolKind, identity, fullIdentity: identity, label: identity, state: 'succeeded' })
  const items = [tool('file_write', 'a.svg'), tool('file_write', 'b.svg'), tool('file_show', 'a.svg'), tool('file_show', 'b.svg')]
  const t = (key, options) => options?.defaultValue || key
  await initializeRendererI18n({ uiLocale: 'pt-BR' })
  assert.equal(summarizeExecutionActions({ items, t }), 'Escreveu 2 arquivos · Mostrou 2 arquivos')
  for (const locale of fs.readdirSync('src/renderer/i18n/locales')) {
    await initializeRendererI18n({ uiLocale: locale })
    assert.equal(summarizeExecutionActions({ items, t }).split(' · ').length, 2, locale)
  }
  await initializeRendererI18n({ uiLocale: 'en' })
  assert.equal(summarizeExecutionActions({ items, t }), 'Wrote 2 files · Showed 2 files')
})

test('the native image tool step says it generated an image in every locale', async () => {
  const { resolveCanonicalToolKind } = await import('../../src/renderer/store/chat/live-execution-store-activity.mjs')
  assert.equal(resolveCanonicalToolKind({ toolName: 'image_generation' }), 'image_generate')
  await initializeRendererI18n({ uiLocale: 'en' })
  assert.equal(formatExecutionToolLabel({ toolKind: 'image_generate', state: 'active', inputDetail: 'a blue cube on white' }), 'Generating an image')
  assert.equal(formatExecutionToolLabel({ toolKind: 'image_generate', state: 'done' }), 'Generated an image')
  const image = { toolKind: 'image_generate', state: 'done' }
  assert.equal(formatToolClusterSummary([image, image, image]), 'Generated 3 images')
  for (const locale of fs.readdirSync('src/renderer/i18n/locales')) {
    await initializeRendererI18n({ uiLocale: locale })
    const label = formatExecutionToolLabel({ toolKind: 'image_generate', state: 'done' })
    assert.ok(label && !/tool|executionStream\./i.test(label), `${locale}: ${label}`)
  }
  await initializeRendererI18n({ uiLocale: 'en' })
})

test('the collapsed step header counts generated images next to the other actions', async () => {
  const t = (key, options) => options?.defaultValue || key
  const image = { kind: 'tool', toolKind: 'image_generate', identity: '', fullIdentity: '', label: 'Generated an image', state: 'succeeded' }
  const shown = { kind: 'tool', toolKind: 'file_show', identity: 'd41-sample.pdf', fullIdentity: 'docs/d41-sample.pdf', label: 'Showed d41-sample.pdf', state: 'succeeded' }
  await initializeRendererI18n({ uiLocale: 'en' })
  assert.equal(summarizeExecutionActions({ items: [image, shown, image], t }), 'Generated 2 images · Showed 1 file')
  assert.equal(summarizeExecutionActions({ items: [image], t }), 'Generated an image')
  await initializeRendererI18n({ uiLocale: 'pt-BR' })
  assert.equal(summarizeExecutionActions({ items: [image, image, image], t }), 'Gerou 3 imagens')
  await initializeRendererI18n({ uiLocale: 'en' })
})

test('looking up the available agents is named, not a generic "Ran tool", and is not counted as an agent', async () => {
  const { resolveCanonicalToolKind } = await import('../../src/renderer/store/chat/live-execution-store-activity.mjs')
  assert.equal(resolveCanonicalToolKind({ toolName: 'agent_catalog' }), 'agent_catalog')
  const t = (key, options) => options?.defaultValue || key
  const step = (toolKind) => ({ kind: 'tool', toolKind, identity: '', fullIdentity: '', state: 'succeeded' })
  await initializeRendererI18n({ uiLocale: 'en' })
  assert.equal(formatExecutionToolLabel({ toolKind: 'agent_catalog', state: 'done' }), 'Checked available agents')
  assert.equal(formatExecutionToolLabel({ toolKind: 'agent_catalog', state: 'active' }), 'Checking available agents')
  // The header counts work done; the lookup stays a named step only.
  assert.equal(summarizeExecutionActions({ items: [step('agent_catalog'), step('agent')], t }), 'Ran 1 agent')
  await initializeRendererI18n({ uiLocale: 'de' })
  assert.equal(formatExecutionToolLabel({ toolKind: 'agent_catalog', state: 'done' }), 'Verfügbare Agenten geprüft')
  await initializeRendererI18n({ uiLocale: 'en' })
})

test('agent collaboration steps say what they did, and the header counts agents started and messages sent', async () => {
  const { resolveCanonicalToolKind } = await import('../../src/renderer/store/chat/live-execution-store-activity.mjs')
  assert.deepEqual(['spawn_agent', 'followup_agent', 'wait_agent', 'send_message', 'list_agents', 'delegate_task'].map((toolName) => resolveCanonicalToolKind({ toolName })),
    ['agent_start', 'agent_message', 'agent_wait', 'agent_message', 'agent_list', 'agent'])
  const t = (key, options) => options?.defaultValue || key
  const step = (toolKind, label) => ({ kind: 'tool', toolKind, identity: '', fullIdentity: '', label, state: 'succeeded' })
  await initializeRendererI18n({ uiLocale: 'en' })
  assert.equal(formatExecutionToolLabel({ toolKind: 'agent_start', state: 'done', inputDetail: 'agent_123' }), 'Started an agent')
  assert.equal(formatExecutionToolLabel({ toolKind: 'agent_wait', state: 'active' }), 'Waiting for an agent')
  assert.equal(formatExecutionToolLabel({ toolKind: 'agent_message', state: 'done' }), 'Sent a message to an agent')
  assert.equal(formatExecutionToolLabel({ toolKind: 'agent_list', state: 'done' }), 'Checked on agents')
  // The run in the live check: spawn, wait, send, follow-up, wait. A follow-up messages an agent
  // that already exists, so only the spawn counts as a started agent.
  const items = [step('agent_start'), step('agent_wait'), step('agent_message'), step('agent_message'), step('agent_wait')]
  assert.equal(summarizeExecutionActions({ items, t }), 'Started an agent · Sent 2 messages to agents')
  assert.equal(summarizeExecutionActions({ items: [step('agent', 'Ran agent')], t }), 'Ran 1 agent')
  await initializeRendererI18n({ uiLocale: 'pt-BR' })
  assert.equal(summarizeExecutionActions({ items, t }), 'Iniciou 1 agente · Enviou 2 mensagens a agentes')
  await initializeRendererI18n({ uiLocale: 'en' })
})

test('both Retry buttons say they rerun the whole request', () => {
  const en = JSON.parse(fs.readFileSync('src/renderer/i18n/locales/en/core.json', 'utf8'))
  const pt = JSON.parse(fs.readFileSync('src/renderer/i18n/locales/pt-BR/core.json', 'utf8'))
  assert.equal(en.messageActions.retryHint, 'Run this request again from the start')
  assert.equal(pt.messageActions.retryHint, 'Executar este pedido novamente desde o início')
  const header = fs.readFileSync('src/renderer/components/chat/LiveExecutionStreamHeader.jsx', 'utf8')
  const message = fs.readFileSync('src/renderer/components/chat/MessageActions.jsx', 'utf8')
  assert.match(header, /data-ui="turn-retry"[^>]*title=\{t\('core:messageActions\.retryHint'/)
  assert.match(message, /title=\{t\('core:messageActions\.retryHint'\)\}/)
})

test("the turn header names the subagents its agents started, after the agents that ran", async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  const agent = { kind: 'tool', toolKind: 'agent', state: 'succeeded', agentCount: 1, label: 'Ran agent', identity: '' }
  const read = { kind: 'tool', toolKind: 'file_read', state: 'succeeded', label: 'Read package.json', identity: 'package.json', inputDetail: 'package.json' }
  const t = (key, options) => options?.defaultValue || key
  assert.equal(summarizeExecutionActions({ items: [agent], t, subagentCount: 2 }), 'Ran 1 agent · 2 subagents')
  assert.equal(summarizeExecutionActions({ items: [agent], t, subagentCount: 1 }), 'Ran 1 agent · 1 subagent')
  assert.equal(summarizeExecutionActions({ items: [agent, read], t, subagentCount: 2 }), 'Ran 1 agent · 2 subagents · Read 1 file')
  assert.equal(summarizeExecutionActions({ items: [agent], t }), 'Ran 1 agent')
  await initializeRendererI18n({ uiLocale: 'pt-BR' })
  assert.equal(summarizeExecutionActions({ items: [agent], t, subagentCount: 2 }), 'Executou 1 agente · 2 subagentes')
  await initializeRendererI18n({ uiLocale: 'en' })
})

test("an agent's findings report names its sections and fields in the app's language", async () => {
  const { formatLegacyMoaFindingsReport, buildMoaAgentReportMarkdown } = await import('../../src/common/moa/moa-display-formatters.mjs')
  const { createAgentReportLabel } = await import('../../src/renderer/components/agents/agent-report-labels.mjs')
  const report = JSON.stringify({ summary: 'Done.', findings: [{ severity: 'high', file: 'package.json', issue: 'Package name', evidence: 'prelaunch' }] })
  const english = formatLegacyMoaFindingsReport(report)
  assert.match(english, /## Findings\n1\. \*\*High\*\*: Package name\n {3}- File: `package\.json`\n {3}- Evidence: prelaunch/)
  await initializeRendererI18n({ uiLocale: 'pt-BR' })
  const { default: i18n } = await import('i18next')
  const label = createAgentReportLabel(i18n.t.bind(i18n))
  const portuguese = formatLegacyMoaFindingsReport(report, { label })
  assert.match(portuguese, /## Constatações\n1\. \*\*Alta\*\*: Package name\n {3}- Arquivo: `package\.json`\n {3}- Evidência: prelaunch/)
  // The agent's own words and file names stay as written.
  assert.match(buildMoaAgentReportMarkdown({ rawOutput: report, label }), /Done\.[\s\S]*Arquivo: `package\.json`/)
  // An unknown severity keeps its own wording.
  assert.match(formatLegacyMoaFindingsReport(report.replace('"high"', '"blocker"'), { label }), /\*\*Blocker\*\*/)
  await initializeRendererI18n({ uiLocale: 'en' })
})

test('a stopped agent reads "Stopped", the word its turn header uses', async () => {
  const read = (locale) => JSON.parse(fs.readFileSync(`src/renderer/i18n/locales/${locale}/core.json`, 'utf8'))
  const en = read('en')
  assert.equal(en.agentNavigator.status.cancelled, 'Stopped')
  assert.equal(en.agentNavigator.status.cancelling, 'Stopping')
  assert.match(en.executionStream.clusters.agentStopped, /agents stopped/)
  const pt = read('pt-BR')
  assert.equal(pt.agentNavigator.status.cancelled, 'Parado')
  assert.match(pt.executionStream.clusters.agentStopped, /agentes parados/)
})

test('verb-final locales say a counted action in their own word order', async () => {
  const t = (key, options) => options?.defaultValue || key
  const step = (toolKind) => ({ kind: 'tool', toolKind, identity: '', fullIdentity: '', label: toolKind, state: 'succeeded' })
  const items = [step('agent_start'), step('agent_start'), step('agent_message')]
  const expected = {
    de: '2 Agenten gestartet · 1 Nachricht an Agenten gesendet',
    fr: '2 agents démarrés · 1 message envoyé aux agents',
    nl: '2 agents gestart · 1 bericht naar agents verzonden',
    it: '2 agenti avviati · 1 messaggio inviato agli agenti',
    tr: '2 ajan başlatıldı · Ajanlara 1 mesaj gönderildi',
  }
  for (const [locale, header] of Object.entries(expected)) {
    await initializeRendererI18n({ uiLocale: locale })
    assert.equal(summarizeExecutionActions({ items, t }), header, locale)
  }
  // Each locale's cluster phrase is one natural phrase, never "Verb · count" glued with a space.
  for (const locale of ['de', 'fr', 'nl', 'it', 'ja', 'ko', 'tr']) {
    const clusters = JSON.parse(fs.readFileSync(`src/renderer/i18n/locales/${locale}/core.json`, 'utf8')).executionStream.clusters
    for (const [key, value] of Object.entries(clusters)) assert.ok(!value.includes(' · '), `${locale} ${key}`)
  }
  await initializeRendererI18n({ uiLocale: 'en' })
})
