import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerHooks } from 'node:module'
import { createChatRunRegistry } from '../../src/main/chat/chat-run-registry.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-command-envelope-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

test('standalone compact keeps the ordinary tool envelope and refreshes only Ollama capabilities', async () => {
  const key = '__compactionEnvelopeFixture'
  globalThis[key] = { probes: [], surface: null, context: null }
  const fixture = 'globalThis.' + key
  const modules = new Map([
    ['electron', 'export const ipcMain = {}; export default { ipcMain };'],
    ['chat-capability-probe.mjs', `export async function resolveModelCapabilitiesWithTimeout(options) {
      ${fixture}.probes.push(options)
      return { supportsTools: true, contextWindowTokens: 32768 }
    }`],
    ['runtime-tool-surface.mjs', `export async function resolveRuntimeToolSurface(options) { ${fixture}.surface = options; return {
      resolvedToolSurface: { tools: options.disableAllTools ? {} : options.addomTools, toolExecutionMap: {}, toolSurfaceKind: 'local' }, notices: [] }; }`],
    ['chat-stream-handler-round-context.mjs', `export async function buildChatStreamRoundContext(options) { ${fixture}.context = options; return { ok: false }; }
      export function createOpenAIAccountQuestionUserBridge() {} export function createOpenAIAccountMcpElicitationBridge() {}`],
  ])
  const hook = registerHooks({ resolve(specifier, context, next) {
    const name = specifier === 'electron' ? specifier : specifier.split('/').at(-1)
    return modules.has(name) ? { url: 'data:text/javascript,' + encodeURIComponent(modules.get(name)), shortCircuit: true } : next(specifier, context)
  } })
  try {
    const { handleChatStream } = await import('../../src/main/ipc-handlers/chat-stream-handler.mjs')
    const projectPath = path.join(scratch, 'project')
    fs.mkdirSync(projectPath)
    const { project, activeThread } = registerProject(projectPath)
    const compact = providerId => handleChatStream({ sender: { id: 73, isDestroyed: () => false, send: () => {} } }, {
      providerId, model: 'fixture:8b', mode: 'execute', projectId: project.id, threadId: activeThread.id,
      messages: [{ role: 'user', content: '/compact' }], currentUserMessage: '/compact', turnOptions: { openai: { forceManualCompaction: true, commandOnly: true }, command: { disableTools: true } },
    }, createChatRunRegistry({ appendEvent }))
    const result = globalThis[key]
    await compact('lmstudio')
    assert.equal(result.context.providerId, 'lmstudio')
    assert.equal(result.probes.length, 0)
    await compact('ollama')
    assert.equal(result.context.providerId, 'ollama')
    assert.ok(result.surface, 'real handler must reach context preparation')
    assert.equal(result.surface.disableAllTools, false)
    assert.ok(Object.keys(result.surface.addomTools).length > 0)
    assert.ok(Object.keys(result.context.tools).length > 0, 'same tool-dependent execution brief as an ordinary turn')
    assert.equal(result.probes.length, 1)
    assert.equal(result.probes[0].forceRefresh, true)
    assert.equal(result.context.modelCapabilities.contextWindowTokens, 32768)
  } finally { hook.deregister(); delete globalThis[key] }
})
