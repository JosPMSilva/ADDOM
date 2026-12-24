import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildToolIdentityMap,
  getToolMetaFromIdentity,
  resolveToolIdentity,
} from '../../src/main/tools/tool-identity-registry.mjs'

test('tool identity registry maps hosted shell to the canonical run_command identity', () => {
  const identity = resolveToolIdentity('shell')

  assert.equal(identity.canonicalToolName, 'run_command')
  assert.equal(identity.family, 'shell')
  assert.equal(identity.label, 'Run Command')
  assert.equal(identity.risk, 'critical')
  assert.equal(identity.executionRuntime, 'provider_hosted')
})

test('tool identity registry names hosted web_search as its own tool', () => {
  const identity = resolveToolIdentity('web_search')

  assert.equal(identity.canonicalToolName, 'web_search')
  assert.equal(identity.family, 'web_fetch')
  assert.equal(identity.label, 'Web Search')
  assert.equal(identity.risk, 'medium')
})

test('tool identity registry builds a stable identity map for visible tool names', () => {
  const identities = buildToolIdentityMap(['run_command', 'shell', 'web_search'])

  assert.equal(identities.run_command.canonicalToolName, 'run_command')
  assert.equal(identities.shell.canonicalToolName, 'run_command')
  assert.equal(identities.web_search.canonicalToolName, 'web_search')
})

test('tool identity registry preserves hosted shell backend metadata when run_command is aliased to shell', () => {
  const identities = buildToolIdentityMap(['run_command'], {
    toolBackendNameMap: {
      run_command: 'shell',
    },
  })

  assert.equal(identities.run_command.canonicalToolName, 'run_command')
  assert.equal(identities.run_command.executionRuntime, 'provider_hosted')
  assert.equal(identities.run_command.backendToolName, 'shell')
  assert.equal(identities.run_command.backendFamily, 'openai_hosted')
})

test('tool metadata fallback uses canonical identity metadata for alias-style tool names', () => {
  assert.deepEqual(getToolMetaFromIdentity('shell'), {
    label: 'Run Command',
    risk: 'critical',
  })
  assert.deepEqual(getToolMetaFromIdentity('web_search'), {
    label: 'Web Search',
    risk: 'medium',
  })
})

test('tool identity registry treats create_directory as a write-risk tool', () => {
  const identity = resolveToolIdentity('create_directory')

  assert.equal(identity.canonicalToolName, 'create_directory')
  assert.equal(identity.family, 'file_write')
  assert.equal(identity.label, 'Create Directory')
  assert.equal(identity.risk, 'high')

  assert.deepEqual(getToolMetaFromIdentity('create_directory'), {
    label: 'Create Directory',
    risk: 'high',
  })
})

test('tool identity registry maps compact delegation to the canonical delegation identity', () => {
  const identity = resolveToolIdentity('delegate_tasks', {
    backendToolNameOverride: 'delegate_to_agents',
  })

  assert.equal(identity.canonicalToolName, 'delegate_to_agents')
  assert.equal(identity.family, 'delegation')
  assert.equal(identity.label, 'Delegate Tasks')
  assert.equal(identity.backendToolName, 'delegate_to_agents')
})
