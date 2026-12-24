import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { registerBackgroundJob, listBackgroundCommands, stopBackgroundCommand } from '../../src/main/tools/command-tools-background.mjs'
import { executeTool } from '../../src/main/tools/fs-tool-executor.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { resolveModeCapability } from '../../src/main/chat/turn-mode.mjs'
import { resolveRuntimeToolSurface } from '../../src/main/chat/runtime-tool-surface.mjs'
import { extractToolIdentityDetail } from '../../src/common/chat/tool-identity.mjs'
import { toToolEventInput } from '../../src/main/chat/tool-event-mapper.mjs'

const root = path.join(os.tmpdir(), 'addom-model-background-project')
const otherRoot = `${root}-other`

// Background job tools are deferred on chat routes: offered means direct or loadable through tool_search.
function offers(surface, name) {
  const { tools = {}, deferredTools = {} } = surface.resolvedToolSurface
  return Boolean(tools[name] || (tools.tool_search && deferredTools[name]))
}

function fakeJob(projectRoot, command) {
  const child = new EventEmitter()
  child.exitCode = null
  child.pid = 0
  return { child, job: registerBackgroundJob({ child, projectRoot, command, cwd: projectRoot, shell: 'auto' }) }
}

test('registered jobs cannot be stopped or inspected by a different project', async () => {
  const { child, job } = fakeJob(otherRoot, 'private other-project command')
  try {
    await assert.rejects(stopBackgroundCommand(job.id, { projectRoot: root }), /not found/i)
    child.exitCode = 0
    child.emit('close', 0)
    await assert.rejects(stopBackgroundCommand(job.id, { projectRoot: root }), /not found/i)
  } finally {
    child.exitCode = 0
    child.emit('close', 0)
  }
})

test('model listing uses the executor project, requires a project, and accepts no scope override or PID', async () => {
  const own = fakeJob(root, 'npm run dev')
  const other = fakeJob(otherRoot, 'private other-project command')
  try {
    const { result } = await executeTool(`${root}${path.sep}`, 'list_background_commands', {})
    const payload = JSON.parse(result)
    assert.ok(payload.jobs.some((job) => job.id === own.job.id))
    assert.ok(payload.jobs.every((job) => job.projectRoot === root))
    const listedOwn = payload.jobs.find((job) => job.id === own.job.id)
    assert.equal('processIds' in listedOwn, false)
    assert.equal('commandPreview' in listedOwn, false)
    assert.equal('toolCallId' in listedOwn, false)
    assert.equal('turnId' in listedOwn, false)
    assert.equal('outputCursor' in listedOwn, false)
    assert.doesNotMatch(result, /private other-project command/)
    await assert.rejects(executeTool(root, 'stop_background_command', { job_id: other.job.id }), /not found/i)
    await assert.rejects(executeTool('', 'list_background_commands', {}), /No project/)
    await assert.rejects(executeTool(root, 'list_background_commands', { projectRoot: otherRoot }), /additional properties/i)
    await assert.rejects(executeTool(root, 'stop_background_command', { pid: 123 }), /job_id|additional properties/i)
    await assert.rejects(executeTool(root, 'stop_background_command', { job_id: '123' }), /not found/i)
  } finally {
    for (const { child } of [own, other]) { child.exitCode = 0; child.emit('close', 0) }
  }
})

test('stop is Execute only while project job listing remains available in research modes', async () => {
  const tools = toAISDKTools()
  assert.ok(tools.list_background_commands)
  assert.ok(tools.stop_background_command)
  for (const mode of ['thinking', 'plan']) {
    assert.equal(resolveModeCapability('list_background_commands', mode).allowed, true)
    assert.equal(resolveModeCapability('stop_background_command', mode).allowed, false)
    await assert.rejects(executeTool(root, 'stop_background_command', { job_id: 'bg-not-registered' }, { mode }), /Execute mode/i)
  }
})

test('budgeted model surfaces expose background management for earlier servers and stop-process requests', async () => {
  for (const userMessage of ['Stop the server from the previous turn.', 'List background jobs.', 'Stop that process.']) {
    const surface = await resolveRuntimeToolSurface({
      providerId: 'anthropic', modelId: 'claude-sonnet-4-6', mode: 'execute', userMessage,
      addomTools: toAISDKTools('ask', false, { includeTerminalSessionTools: false }),
    })
    assert.ok(offers(surface, 'list_background_commands'), userMessage)
    assert.ok(offers(surface, 'stop_background_command'), userMessage)
  }
})

test('a vague follow-up retains job tools from earlier background command history', async () => {
  const surface = await resolveRuntimeToolSurface({
    providerId: 'anthropic', modelId: 'claude-sonnet-4-6', mode: 'execute', userMessage: 'Stop it.',
    history: [{ role: 'assistant', content: [{ type: 'tool-call', toolName: 'run_command', input: { command: 'node keepalive.cjs', background: true } }] }],
    addomTools: toAISDKTools('ask', false, { includeTerminalSessionTools: false }),
  })
  assert.ok(offers(surface, 'list_background_commands'))
  assert.ok(offers(surface, 'stop_background_command'))
})

test('stop tool rows preserve the registered job identity', () => {
  const toolInput = toToolEventInput('stop_background_command', { job_id: 'bg-123-1' })
  assert.deepEqual(toolInput, { job_id: 'bg-123-1' })
  assert.equal(extractToolIdentityDetail({ toolInput, toolKind: 'command' }), 'bg-123-1')
})

test('a failed managed-job stop is a tool failure and keeps the job visible', async () => {
  const { child, job } = fakeJob(root, 'fixture job with no live PID')
  try {
    await assert.rejects(executeTool(root, 'stop_background_command', { job_id: job.id }), /Could not stop/)
    assert.ok(listBackgroundCommands({ projectRoot: root }).some((row) => row.id === job.id))
  } finally { child.exitCode = 0; child.emit('close', 0) }
})

test('a registered command from an earlier turn is stopped through the model executor', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore', windowsHide: true })
  await once(child, 'spawn')
  const closed = once(child, 'close')
  const job = registerBackgroundJob({ child, projectRoot: root, command: 'node keepalive.cjs', cwd: root, shell: 'auto' })
  try {
    const listed = JSON.parse((await executeTool(root, 'list_background_commands', {})).result)
    assert.ok(listed.jobs.some((row) => row.id === job.id))
    const stopped = JSON.parse((await executeTool(root, 'stop_background_command', { job_id: job.id }, { mode: 'execute' })).result)
    assert.equal(stopped.stopped, true)
    assert.equal(stopped.job.commandPreview, 'node keepalive.cjs')
    await closed
    assert.ok(!listBackgroundCommands({ projectRoot: root }).some((row) => row.id === job.id))
    const repeated = JSON.parse((await executeTool(root, 'stop_background_command', { job_id: job.id })).result)
    assert.equal(repeated.alreadyStopped, true)
  } finally {
    await stopBackgroundCommand(job.id, { force: true })
  }
})
