import test from 'node:test'
import assert from 'node:assert/strict'
import { runCommand } from '../../src/main/tools/command-tools-runner.mjs'
import { extractRunCommandMeta } from '../../src/main/chat/tool-event-mapper.mjs'
import { resolveToolFailureDiagnostics } from '../../src/main/chat/tool-failure-classifier.mjs'
import { buildToolContextFacts } from '../../src/main/chat/tool-context-facts.mjs'
import { buildExecutionEvidenceSections } from '../../src/renderer/components/chat/execution-evidence-view-model.mjs'
import { runSpawnedCommand } from '../../src/main/tools/command-tools-sandbox.mjs'

test('a completed exit-one command returns output and code without a tool failure or duplicate renderer result', async () => {
  const result = await runCommand(process.cwd(), { command: 'node -e "console.log(42); process.exit(1)"', shell: 'auto', timeout_ms: 15000 })
  assert.match(result, /Command exited with code 1/)
  assert.match(result, /42/)
  const meta = extractRunCommandMeta(result, { command: 'test' }, false)
  assert.equal(meta.exitCode, 1)
  assert.equal(meta.status, 'success')
  assert.equal(resolveToolFailureDiagnostics({ toolName: 'run_command', result, isError: false }).failureReasonCode, '')
  assert.ok(!buildToolContextFacts({ toolName: 'run_command', result, isError: false }).some(fact => fact.kind === 'failure_class'))
  const sections = buildExecutionEvidenceSections({ toolKind: 'command', evidence: {
    exitCode: 1, result, outputs: [{ stream: 'stdout', detail: '42' }],
  } })
  assert.ok(!sections.some(section => section.key === 'result'))
})

test('sandbox process exits keep output and status while a failed spawn still rejects', async () => {
  const result = await runSpawnedCommand({ bin: process.execPath, args: ['-e', 'console.log("sandbox output"); process.exit(9)'],
    cwd: process.cwd(), timeoutMs: 5000, env: process.env })
  assert.match(result, /exited with code 9/)
  assert.match(result, /sandbox output/)
  assert.equal(extractRunCommandMeta(result, {}, false).exitCode, 9)
  await assert.rejects(runSpawnedCommand({ bin: 'addom-missing-fixture-executable', args: [], cwd: process.cwd(),
    timeoutMs: 5000, env: process.env }), error => error.code === 'ENOENT')
})
