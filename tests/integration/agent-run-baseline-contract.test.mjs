import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  REQUIRED_AGENT_FIXTURE_IDS,
  loadAgentFixtureCorpus,
  validateAgentFixtureCorpus,
} from '../../scripts/validate-agent-fixtures.mjs'
import { validateAgentAttempt } from '../../src/common/agents/agent-attempt-contract.mjs'
import {
  AGENT_CANCELLATION_SCOPES,
  resolveAgentCancellationSemantics,
} from '../../src/common/agents/agent-cancellation.mjs'
import { validateAgentNode } from '../../src/common/agents/agent-node-contract.mjs'
import { validateAgentRun } from '../../src/common/agents/agent-run-contract.mjs'
import { createAgentControllerRegistry } from '../../src/main/agents/agent-controller-registry.mjs'

const REQUIRED_COVERAGE = new Set([
  'normal_completion',
  'concurrent_siblings',
  'delayed_events',
  'duplicate_events',
  'cancellation',
  'failure',
  'retry',
  'reload',
  'out_of_order_delivery',
  'spawn_query_during_initialization',
  'foreground_background_detachment',
  'background_child_turn_cancellation',
  'buffered_chunk_lifecycle_interleave',
  'restart_sequence_reseed',
  'child_transcript_without_parent_prose',
])

const FIXTURE_ROOT = path.resolve('tests/fixtures/agent-runs')

async function validateMutatedCorpus(mutate) {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-agent-fixtures-'))
  try {
    await fs.cp(FIXTURE_ROOT, tempRoot, { recursive: true })
    await mutate(tempRoot)
    return await validateAgentFixtureCorpus({ fixtureRoot: tempRoot })
  } finally {
    await fs.rm(tempRoot, { force: true, recursive: true })
  }
}

async function mutateJson(tempRoot, relativePath, mutate) {
  const filePath = path.join(tempRoot, relativePath)
  const value = JSON.parse(await fs.readFile(filePath, 'utf8'))
  mutate(value)
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

test('agent-run fixture corpus is deterministic, sanitized, and complete', async () => {
  const result = await validateAgentFixtureCorpus()

  assert.equal(result.valid, true, result.errors.join('\n'))
  assert.deepEqual(result.fixtureIds, REQUIRED_AGENT_FIXTURE_IDS)
  assert.equal(result.errors.length, 0)
})

test('agent-run fixtures cover the provider and lifecycle matrix offline', async () => {
  const corpus = await loadAgentFixtureCorpus()
  const coverage = new Set(corpus.flatMap(({ manifest }) => manifest.coverage))

  assert.deepEqual(
    [...REQUIRED_COVERAGE].filter((name) => !coverage.has(name)),
    [],
  )
  assert.equal(corpus.every(({ manifest }) => manifest.networkRequired === false), true)
})

test('captured provider fixtures make capability gaps explicit instead of fabricating parity', async () => {
  const corpus = await loadAgentFixtureCorpus()
  const byId = new Map(corpus.map((fixture) => [fixture.manifest.fixtureId, fixture]))

  const flatMoa = byId.get('flat-moa-completion')?.manifest
  assert.equal(flatMoa?.currentContract.identity, 'flat_task_identity')
  assert.equal(flatMoa?.expectedCapabilities.nodeScopedStream, false)
  assert.equal(flatMoa?.expectedCapabilities.nodeCancellation, false)
})

test('current baseline preserves root-owned final answer evidence', async () => {
  const corpus = await loadAgentFixtureCorpus()
  const observed = corpus.filter(({ manifest }) => manifest.currentContract.rootFinalAuthority === 'observed')

  assert.ok(observed.length >= 3)
  assert.equal(observed.every(({ events }) => {
    const finals = events.events.filter((event) => event.kind === 'final_message')
    return finals.every((event) => event.nodeId === '<node-root>')
  }), true)
})

test('agent-run validator rejects unsafe or nondeterministic fixture mutations', async (t) => {
  const cases = [
    {
      name: 'credential',
      expected: /credential or secret/i,
      mutate: (root) => mutateJson(root, 'generic-provider-tool-stream/events.json', (events) => {
        events.events[0].payload.text = 'sk-examplecredential123'
      }),
    },
    {
      name: 'absolute user path',
      expected: /absolute user or host path/i,
      mutate: (root) => mutateJson(root, 'generic-provider-tool-stream/events.json', (events) => {
        events.events[1].payload.path ='C:\\Users\\example\\private.txt'
      }),
    },
    {
      name: 'unstable identifiers and timestamps',
      expected: /must be a placeholder/i,
      mutate: (root) => mutateJson(root, 'flat-moa-completion/events.json', (events) => {
        events.events[0].eventId = 'event-real-123'
        events.events[0].timestamp = '2026-07-22T12:00:00.000Z'
      }),
    },
    {
      name: 'missing manifest',
      expected: /manifest\.json/i,
      mutate: (root) => fs.rm(path.join(root, 'duplicate-transport', 'manifest.json')),
    },
    {
      name: 'hash drift',
      expected: /contentHash drift/i,
      mutate: (root) => mutateJson(root, 'out-of-order-transport/events.json', (events) => {
        events.events[0].payload.status = 'changed'
      }),
    },
    {
      name: 'unknown schema version',
      expected: /unknown manifest schemaVersion/i,
      mutate: (root) => mutateJson(root, 'flat-moa-completion/manifest.json', (manifest) => {
        manifest.schemaVersion = 2
      }),
    },
  ]

  for (const fixtureCase of cases) {
    await t.test(fixtureCase.name, async () => {
      const result = await validateMutatedCorpus(fixtureCase.mutate)
      assert.equal(result.valid, false)
      assert.match(result.errors.join('\n'), fixtureCase.expected)
    })
  }
})

test('canonical stable graph identity validators are distinct shared contracts', () => {
  assert.equal(typeof validateAgentRun, 'function')
  assert.equal(typeof validateAgentNode, 'function')
  assert.equal(typeof validateAgentAttempt, 'function')
  assert.notEqual(validateAgentRun, validateAgentNode)
  assert.notEqual(validateAgentNode, validateAgentAttempt)
})

test('canonical node, parent-turn, subtree, and run cancellation contracts are executable', () => {
  assert.deepEqual(AGENT_CANCELLATION_SCOPES, ['node', 'parent_turn', 'subtree', 'run'])
  assert.equal(resolveAgentCancellationSemantics('parent_turn').backgroundDescendants, 'survive')
  assert.equal(resolveAgentCancellationSemantics('subtree').backgroundDescendants, 'cancel')
  assert.equal(typeof createAgentControllerRegistry().cancel, 'function')
})

test('cross-provider fixture finals remain root-owned across managed, native, and opaque evidence', async () => {
  const corpus = await loadAgentFixtureCorpus()
  const finalEvents = corpus.flatMap(({ events }) => (
    events.events.filter((event) => event.kind === 'final_message')
  ))

  assert.ok(finalEvents.length > 0)
  assert.equal(finalEvents.every((event) => event.nodeId === '<node-root>'), true)
})
