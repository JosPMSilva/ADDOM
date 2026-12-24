import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-agent-spill-profile-'))
process.env.ADDOM_USER_DATA_PATH = profile
const { executeAgentToolCall, resolveAgentRuntimeTooling } = await import('../../src/main/moa/agent-runtime-tooling.mjs')
const { createAgentToolResultScope } = await import('../../src/main/moa/agent-tool-results.mjs')
const { readToolResult } = await import('../../src/main/tools/tool-result-retrieval-tool.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-agent-spill-project-'))
const content = 'first evidence\n' + 'bounded evidence '.repeat(10000) + '\nlast evidence'
fs.writeFileSync(path.join(project, 'long.txt'), content)
const runtimeFor = runId => {
  const runtime = { threadId: 'root-thread', turnId: 'root-turn', agentCollaborationContext: { runId } }
  runtime.agentToolResultScope = createAgentToolResultScope(runtime, project)
  return runtime
}
const runtime = runtimeFor('run-a')
const execute = (name, input, owner = runtime) => executeAgentToolCall({ projectFolder: project, runtime: owner,
  activeProviderId: 'anthropic', toolCall: { name, input } })
test.after(() => { closeDb(); fs.rmSync(project, { recursive: true, force: true }); fs.rmSync(profile, { recursive: true, force: true }) })

test('a long helper result spills before model truncation and can be paged only in its owning run', async () => {
  assert.ok(resolveAgentRuntimeTooling().agentTools.read_tool_result)
  const first = await execute('read_file', { path: 'long.txt' })
  assert.equal(first.isToolError, false)
  const handle = first.result.match(/read_tool_result,? (?:with )?handle "([^"]+)"/)?.[1]
  assert.ok(handle, first.result)
  assert.ok(first.result.length < content.length)
  const one = await execute('read_tool_result', { handle, offset: 0, max_chars: 1000 })
  const two = await execute('read_tool_result', { handle, offset: 1000, max_chars: 1000 })
  assert.equal(one.isToolError, false, one.errorMessage)
  assert.match(one.result, /next_offset: 1000/)
  assert.ok(one.result.endsWith(content.slice(0, 1000)))
  assert.ok(two.result.endsWith(content.slice(1000, 2000)))
  // A query that misses names itself and says nothing was read, never an empty "(no content)".
  const miss = await execute('read_tool_result', { handle, offset: 5, max_chars: 1000, query: 'offset' })
  assert.match(miss.result, /query_found: false/)
  assert.ok(miss.result.endsWith('Nothing was read: "offset" does not occur here from offset 5 on. query looks for that text; to read from the offset, send query as null.'), miss.result)
  const { persistToolResultSpillover } = await import('../../src/main/tools/tool-result-spillover.mjs')
  const root = persistToolResultSpillover({ projectRoot: project, threadId: 'root-thread', turnId: 'root-turn', resultText: content })
  const rootRead = await execute('read_tool_result', { handle: root.persistedOutputHandle })
  assert.equal(rootRead.isToolError, true, 'a helper cannot read root-chat spillover')
  const foreign = await execute('read_tool_result', { handle }, runtimeFor('run-b'))
  assert.equal(foreign.isToolError, true)
  await assert.rejects(readToolResult(project, { handle }, { threadId: 'root-thread', turnId: 'run-a' }), /outside/)
  const forged = await execute('read_tool_result', { handle, agentRunId: 'run-a', threadId: 'root-thread' }, runtimeFor('run-b'))
  assert.equal(forged.isToolError, true)
})


