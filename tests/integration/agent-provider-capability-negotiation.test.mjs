import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  createAgentProviderCapabilitySnapshot,
} from '../../src/main/agents/providers/agent-provider-capability-probe.mjs'
import {
  AGENT_PROVIDER_CAPABILITY_FIELDS,
  validateAgentProviderCapabilitySnapshot,
} from '../../src/common/agents/agent-provider-capability-snapshot.mjs'
import { validateAgentRun } from '../../src/common/agents/agent-run-contract.mjs'
import { validateAgentAttempt } from '../../src/common/agents/agent-attempt-contract.mjs'

const TS = 1_752_600_000_000

function readManifest(name) {
  return JSON.parse(readFileSync(
    new URL(`../fixtures/agent-runs/${name}/manifest.json`, import.meta.url),
    'utf8',
  ))
}

function capabilities(mode = 'managed_hierarchy', overrides = {}) {
  const enabled = mode !== 'contract_only' && mode !== 'provider_opaque'
  return {
    mode,
    nativeAgents: mode === 'native_hierarchy' || mode === 'partial_native_projection',
    recursiveAgents: enabled,
    childStreams: enabled,
    addressableChildren: enabled,
    childMessaging: enabled,
    childCancellation: enabled,
    childRetry: enabled,
    resumableChildren: enabled,
    perNodeUsage: enabled,
    approvalAttribution: enabled,
    workspaceIsolation: enabled,
    maxDepthHint: enabled ? 8 : null,
    maxConcurrencyHint: enabled ? 32 : null,
    visibilityReason: mode === 'provider_opaque'
      ? 'Provider exposes activity without addressable child controls.'
      : null,
    capabilityKey: mode === 'provider_opaque'
      ? 'provider_managed_partial_visibility'
      : mode,
    ...overrides,
  }
}

function operationCapabilities(value = true) {
  return Object.fromEntries(AGENT_PROVIDER_CAPABILITY_FIELDS.map((field) => [field, value]))
}

function snapshotInput(overrides = {}) {
  return {
    providerId: 'provider-test',
    modelId: 'model-test',
    capturedAt: TS,
    runtimeAvailability: { status: 'available', reason: null },
    providerCapabilities: {
      operations: operationCapabilities(),
      node: capabilities(),
      evidence: {
        sourceClass: 'conformance_fixture',
        confidence: 'verified',
        provenance: ['tests/integration/agent-provider-capability-negotiation.test.mjs'],
      },
    },
    modelCapabilities: {
      agentRuntime: true,
      disabledCapabilities: [],
      maxDepthHint: null,
      maxConcurrencyHint: null,
    },
    ...overrides,
  }
}

test('capability negotiation preserves provider evidence and narrows effective controls by model', () => {
  const source = snapshotInput({
    modelCapabilities: {
      agentRuntime: true,
      disabledCapabilities: ['message', 'cancel', 'retry', 'usage'],
      maxDepthHint: 3,
      maxConcurrencyHint: 5,
    },
  })
  const snapshot = createAgentProviderCapabilitySnapshot(source)

  assert.equal(snapshot.providerCapabilities.operations.message, true)
  assert.deepEqual(snapshot.modelCapabilities.disabledCapabilities, ['message', 'cancel', 'retry', 'usage'])
  assert.equal(snapshot.runCapabilities.message, false)
  assert.equal(snapshot.runCapabilities.cancel, false)
  assert.equal(snapshot.runCapabilities.retry, false)
  assert.equal(snapshot.runCapabilities.usage, false)
  assert.equal(snapshot.nodeCapabilities.childMessaging, false)
  assert.equal(snapshot.nodeCapabilities.childCancellation, false)
  assert.equal(snapshot.nodeCapabilities.childRetry, false)
  assert.equal(snapshot.nodeCapabilities.perNodeUsage, false)
  assert.equal(snapshot.nodeCapabilities.maxDepthHint, 3)
  assert.equal(snapshot.nodeCapabilities.maxConcurrencyHint, 5)
  assert.ok(Object.isFrozen(snapshot))
  assert.ok(Object.isFrozen(snapshot.providerCapabilities.operations))

  source.providerCapabilities.operations.message = false
  source.providerCapabilities.node.maxDepthHint = 1
  assert.equal(snapshot.providerCapabilities.operations.message, true)
  assert.equal(snapshot.providerCapabilities.node.maxDepthHint, 8)
})

test('unavailable runtimes degrade to contract-only without losing the evidence snapshot', () => {
  const snapshot = createAgentProviderCapabilitySnapshot(snapshotInput({
    runtimeAvailability: {
      status: 'unavailable',
      reason: 'Account session is disconnected.',
    },
  }))

  assert.ok(Object.values(snapshot.runCapabilities).every((value) => value === false))
  assert.equal(snapshot.nodeCapabilities.mode, 'contract_only')
  assert.equal(snapshot.providerCapabilities.node.mode, 'managed_hierarchy')
  assert.equal(snapshot.runtimeAvailability.reason, 'Account session is disconnected.')
})

test('fixture evidence is represented without upgrading unproven provider behavior', () => {
  const generic = readManifest('generic-provider-tool-stream')

  for (const manifest of [generic]) {
    const contractOnly = createAgentProviderCapabilitySnapshot(snapshotInput({
      providerId: manifest.fixtureId,
      providerCapabilities: {
        operations: operationCapabilities(false),
        node: capabilities('contract_only', {
          visibilityReason: manifest.knownGaps.join(' '),
        }),
        evidence: {
          sourceClass: manifest.sourceClass,
          confidence: 'verified',
          provenance: manifest.sourceReferences,
        },
      },
    }))
    assert.equal(contractOnly.nodeCapabilities.mode, 'contract_only')
    assert.equal(contractOnly.nodeCapabilities.addressableChildren, false)
  }
})

test('run, node, and attempt persistence validators retain immutable route snapshots', () => {
  const providerSnapshot = createAgentProviderCapabilitySnapshot(snapshotInput())
  const run = validateAgentRun({
    schemaVersion: 1,
    id: 'run_01',
    projectId: 'project_01',
    threadId: 'thread_01',
    turnId: 'turn_01',
    rootNodeId: 'agent_root',
    status: 'running',
    policyProfileId: 'high',
    createdAt: TS,
    startedAt: TS,
    finishedAt: null,
    providerMix: ['provider-test'],
    providerCapabilitySnapshots: [providerSnapshot],
    activeNodeCount: 1,
    queuedNodeCount: 0,
    terminalNodeCount: 0,
    exclusiveUsage: null,
    inclusiveUsage: null,
    budgetSnapshot: {},
    finalAuthorityNodeId: 'agent_root',
    completionReason: null,
    reconciliationStatus: 'matched',
  })

  assert.deepEqual(
    validateAgentProviderCapabilitySnapshot(run.providerCapabilitySnapshots[0]),
    providerSnapshot,
  )
  assert.ok(Object.isFrozen(run.providerCapabilitySnapshots[0]))

  const attempt = validateAgentAttempt({
    schemaVersion: 1,
    id: 'attempt_01',
    runId: 'run_01',
    nodeId: 'agent_root',
    attemptNumber: 1,
    parentAttemptId: null,
    providerRequestId: null,
    providerCorrelationKey: 'provider-test:request_01',
    reconciliationState: 'pending_match',
    status: 'running',
    capabilitySnapshot: providerSnapshot.nodeCapabilities,
    providerCapabilitySnapshot: providerSnapshot,
    permissionSnapshot: { level: 'read_only', toolClasses: ['read'] },
    workspaceId: 'workspace_01',
    workspaceMode: 'local_shared_read',
    background: false,
    backgroundKind: 'foreground',
    startedAt: TS,
    finishedAt: null,
    stopReason: null,
    errorCode: null,
    usage: null,
    recoveryOfAttemptId: null,
  })
  assert.deepEqual(attempt.providerCapabilitySnapshot, providerSnapshot)
  assert.ok(Object.isFrozen(attempt.providerCapabilitySnapshot))
})
