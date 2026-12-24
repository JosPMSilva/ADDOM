import test from 'node:test'
import assert from 'node:assert/strict'

import {
  providerCredentialGroup,
  providerCredentialGroupsPresent,
} from '../../src/renderer/components/settings/provider-credential-groups.mjs'

test('providers sort into accounts, API keys and local groups', () => {
  assert.equal(providerCredentialGroup({ id: 'openai', accountRuntimeSupported: true }), 'accounts')
  assert.equal(providerCredentialGroup({ id: 'anthropic' }), 'keys')
  assert.equal(providerCredentialGroup({ id: 'ollama', noKeyRequired: true }), 'local')
  assert.equal(providerCredentialGroup({ id: 'lmstudio', noKeyRequired: true }), 'local')
})

test('only groups with rows are shown, in page order', () => {
  assert.deepEqual(providerCredentialGroupsPresent([
    { id: 'ollama', noKeyRequired: true },
    { id: 'anthropic' },
  ]), ['keys', 'local'])
  assert.deepEqual(providerCredentialGroupsPresent([
    { id: 'anthropic' },
    { id: 'openai', accountRuntimeSupported: true },
    { id: 'ollama', noKeyRequired: true },
  ]), ['accounts', 'keys', 'local'])
  // With no providers the API keys group stays, so the page is not blank.
  assert.deepEqual(providerCredentialGroupsPresent([]), ['keys'])
  assert.deepEqual(providerCredentialGroupsPresent(null), ['keys'])
})
