import test from 'node:test'
import assert from 'node:assert/strict'
import { agentToolInputSummary } from '../../src/common/agents/agent-tool-input-summary.mjs'

test('an agent tool start records only the fields that name its target, bounded', () => {
  assert.deepEqual(agentToolInputSummary({ path: 'src/a.js', content: 'secret file body' }), { path: 'src/a.js' })
  assert.deepEqual(agentToolInputSummary({ args: { pattern: 'TODO', path: '.' } }), { pattern: 'TODO', path: '.' })
  assert.deepEqual(agentToolInputSummary('{"command":"npm test"}'), { command: 'npm test' })
  assert.deepEqual(agentToolInputSummary({ command: 'npm test', reason: ' Run the tests ' }), { command: 'npm test', reason: 'Run the tests' })
  assert.deepEqual(agentToolInputSummary({ url: 'https://example.com', reason: 'Read it' }), { url: 'https://example.com' })
  assert.equal(agentToolInputSummary({ text: 'A message to the parent.', task: 'A brief.' }), null)
  assert.equal(agentToolInputSummary(null), null)
  assert.equal(agentToolInputSummary('not json'), null)
  assert.equal(agentToolInputSummary({ path: 'x'.repeat(2000) }).path.length, 512)
})

test('agent tool input summary extracts bounded patch target paths without leaking patch contents', () => {
  const patch = [
    '*** Begin Patch',
    '*** Update File: packages/ui/src/main.tsx',
    '@@',
    '-secret old body',
    '+secret new body',
    '*** Update File: packages/ui/src/old.css',
    '*** Move to: packages/ui/src/style.css',
    '*** End Patch',
  ].join('\n')
  const summarized = agentToolInputSummary({ patch })
  assert.deepEqual(summarized, {
    targetPaths: ['packages/ui/src/main.tsx', 'packages/ui/src/old.css', 'packages/ui/src/style.css'],
    targetOperations: [
      { operation: 'update', path: 'packages/ui/src/main.tsx' },
      { operation: 'move', from: 'packages/ui/src/old.css', to: 'packages/ui/src/style.css' },
    ],
    targetPathsTruncated: false,
  })
  assert.equal(JSON.stringify(summarized).includes('secret'), false)
  // Re-summarizing persisted target metadata on read/projection is idempotent.
  assert.deepEqual(agentToolInputSummary(summarized), summarized)
})
