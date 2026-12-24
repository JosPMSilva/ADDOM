import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveToolApprovalForStep } from '../../src/main/chat/chat-tool-approval.mjs'
import { buildDeniedToolCallResult } from '../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs'
import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'
import { localModelCommandFacts } from '../../src/main/tools/local-model-command-policy.mjs'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-model-command-outcome-'))
test.after(() => fs.rmSync(root, { recursive: true, force: true }))
const settingSentence = /Agent delegation is off in Settings > Agents/
const input = name => name === 'local_shell'
  ? { action: { type: 'exec', command: ['ollama', '--version'] } }
  : { command: 'ollama --version', shell: 'cmd' }

async function approval(name, enabled, decision = 'denied') {
  return resolveToolApprovalForStep({ tc: { id: `model-diagnostic-${name}`, name }, toolInput: input(name),
    projectFolder: root, loop: {}, activeThreadId: 'model-outcome-thread', activeTurnId: 'model-outcome-turn',
    settings: { permissionMode: 'ask', agentSettings: { enabled } }, send: () => {}, persistTimelineEvent: () => {},
    requestApprovalFn: async () => ({ decision, denyReason: decision === 'denied' ? 'user_denied' : '' }) })
}

test('a user-denied diagnostic explains delegation Off without turning it into an execution refusal', async () => {
  for (const name of ['run_command', 'local_shell']) {
    const result = await approval(name, false)
    assert.equal(result.decision, 'denied')
    assert.equal(result.denyReason, 'user_denied')
    assert.notEqual(result.approvalPolicy.hardRefusal, true)
    const denied = buildDeniedToolCallResult({ toolName: name, denyReason: result.denyReason, approvalPolicy: result.approvalPolicy })
    assert.match(denied.result, settingSentence)
    assert.match(denied.result, /do not label your own work as agents/i)
    assert.equal(denied.isError, false)
  }
})

test('the same setting fact survives every denied outcome, but delegation On is unchanged', async () => {
  for (const enabled of [false, true]) {
    const resolved = await approval('run_command', enabled)
    for (const denyReason of ['user_denied', 'policy_denied', 'timeout', 'cancelled', 'renderer_unavailable']) {
      const result = buildDeniedToolCallResult({ toolName: 'run_command', denyReason, approvalPolicy: resolved.approvalPolicy })
      if (enabled) assert.doesNotMatch(result.result, settingSentence)
      else assert.match(result.result, settingSentence, denyReason)
    }
  }
})

test('allowed diagnostics and executor errors carry the fact, including native shell objects; On stays byte-exact', async () => {
  for (const name of ['run_command', 'local_shell']) for (const enabled of [false, true]) for (const failed of [false, true]) {
    const resolved = await approval(name, enabled, 'approved')
    assert.equal(resolved.decision, 'approved')
    const execute = async () => { if (failed) throw new Error('diagnostic failed'); return { result: name === 'local_shell' ? { output: 'version example' } : 'version example' } }
    const result = await executeApprovedToolStep({ tc: { name }, toolInput: input(name), providerId: 'openai', projectFolder: root,
      loop: { abortController: new AbortController(), cancelled: false }, approvalEffectiveCommandSafety: resolved.approvalEffectiveCommandSafety,
      helpers: { takeShellWriteSnapshot: async () => null, resolveToolWriteArtifactMeta: async () => null,
        executeTool: execute, executeOpenAILocalRuntimeTool: execute, isOpenAILocalRuntimeToolName: tool => tool === 'local_shell',
        isAbortError: () => false, buildMissingDependencyInstallHint: () => '' } })
    const text = typeof result.result === 'object' ? result.result.output : result.result
    assert.equal(result.isError, failed)
    if (enabled) assert.equal(text, failed ? 'Tool error: diagnostic failed' : 'version example')
    else assert.match(text, settingSentence)
    if (name === 'local_shell' && !failed) assert.equal(typeof result.result, 'object')
  }
})

test('model-CLI presence uses executable positions, not mentions in output or arguments', () => {
  for (const command of ['ollama --version', '& "C:\\tools\\ollama.exe" list', 'cmd /c "ollama --version"',
    'lms server status', 'llama-cli --help', 'llamafile --version']) {
    assert.equal(localModelCommandFacts(command, { shell: 'powershell' }).localModelCli, true, command)
  }
  for (const command of ['echo "ollama --version"', 'node check.js', 'git status']) {
    assert.equal(localModelCommandFacts(command, { shell: 'powershell' }).localModelCli, false, command)
  }
})

