import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { extractRunCommandMeta } from '../../src/main/chat/tool-event-mapper.mjs'
import { agentStatusDotClass } from '../../src/renderer/components/agents/agent-status-tone.mjs'

after(closeViteSsrLoader)
const { default: Disclosure } = await ssrLoadRendererModule('/components/chat/ExecutionEvidenceDisclosure.jsx')
const { buildExecutionStreamItems } = await ssrLoadRendererModule('/components/chat/live-execution-stream-items.mjs')
const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
await initializeRendererI18n({ uiLocale: 'en' })

const commandItem = (exitCode, state = 'succeeded') => buildExecutionStreamItems({
  turnId: 'turn', status: 'completed', itemOrder: ['tool:cmd'],
  sessionsById: { cmd: { id: 'cmd', toolKind: 'command', toolName: 'run_command', state, inputDetail: 'npm test', detail: 'done', exitCode } },
}, { tools: true }).find((item) => item.kind === 'tool')

test('a finished command with a nonzero code names it instead of reading as a success', () => {
  const item = commandItem(3)
  assert.equal(item.state, 'succeeded', 'the command did run, so the step is no failure')
  const html = renderToStaticMarkup(React.createElement(Disclosure, { item }))
  assert.match(html, /data-ui="execution-exit-note">Exited with code 3</)
  assert.match(html, /class="sr-only">Exited with code 3</)
  assert.doesNotMatch(html, /Succeeded|data-status-mark/)
})

test('exit code 0, an unknown code and a failed step add no note', () => {
  for (const item of [commandItem(0), commandItem(null), commandItem(1, 'failed')]) assert.equal(item.exitNote, undefined)
})

test('text the command printed is never read as its exit code', () => {
  const code = (result) => extractRunCommandMeta(result, { command: 'x' }).exitCode
  assert.equal(code('stdout:\nThe server said exit code 5'), 0)
  assert.equal(code('stdout:\nok\n\nNote: rg exited with code 1.'), 0)
  assert.equal(code('Command exited with code 3 (pwsh).\n\nstdout:\nexit code 9'), 3)
  assert.equal(code('Install sandbox command exited with code 9.\n\nstderr:\nno'), 9)
  assert.equal(code('Tool error: PowerShell reported shell errors (process exit code 1, pwsh).\n\nno'), 1)
  assert.equal(code('Execution target: host\nCommand exited with code 2 (bash).'), 2)
})

test('a running agent has its own dot color, not the grey of a finished one', () => {
  assert.match(agentStatusDotClass('running'), /bg-accent motion-safe:animate-pulse/)
  assert.match(agentStatusDotClass('completed'), /bg-text-tertiary$/)
})

test('the Artifacts and editor handles have a wide grab zone', () => {
  const read = (path) => readFileSync(new URL(`../../src/renderer/components/${path}`, import.meta.url), 'utf8')
  for (const [path, count] of [['ArtifactsPanel.jsx', 1], ['editor/EditorPanelView.jsx', 2], ['editor/EditorDiagnosticsPanels.jsx', 1]]) {
    assert.equal(read(path).split('before:left-0 before:w-[8px]').length - 1, count, path)
  }
})
