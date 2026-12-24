import test from 'node:test'
import assert from 'node:assert/strict'

import {
  resolveRoleFormSaveError,
  validateRoleForm,
  toPersistedRole,
} from '../../src/renderer/components/settings/moa-role-editor.mjs'
import { buildAgentCatalogSnapshot } from '../../src/main/moa/agent-catalog-service.mjs'
import { resolveDelegationRequest } from '../../src/main/moa/delegation-request-resolver.mjs'

test('a role form with no provider asks for one instead of calling it unavailable', () => {
  const validationError = validateRoleForm({ form: { name: 'Reviewer', providerId: '', model: '' } })
  const result = resolveRoleFormSaveError({ validationError, providerUsable: false })
  assert.equal(result.kind, 'validation')
  assert.equal(result.i18nKey, 'providerRequired')
})

test('a complete role form reports an offline provider only after validation passes', () => {
  const validationError = validateRoleForm({ form: { name: 'Reviewer', providerId: 'lmstudio', model: 'qwen' } })
  assert.equal(validationError, '')
  assert.deepEqual(resolveRoleFormSaveError({ validationError, providerUsable: false }), { kind: 'providerUnavailable' })
  assert.equal(resolveRoleFormSaveError({ validationError, providerUsable: true }), null)
})

test('the required-field messages map to existing translation keys', () => {
  for (const [form, key] of [
    [{ name: '', providerId: 'ollama', model: 'm' }, 'roleNameRequired'],
    [{ name: 'A', providerId: 'ollama', model: '' }, 'modelRequired'],
  ]) {
    assert.equal(resolveRoleFormSaveError({ validationError: validateRoleForm({ form }) }).i18nKey, key)
  }
})

test('a writer saved through the role form keeps write access when routing multiple move and delete tasks', () => {
  const form = { name: 'File Writer', providerId: 'ollama', model: 'qwen-coder', canWriteFiles: true }
  assert.equal(resolveRoleFormSaveError({ validationError: validateRoleForm({ form }), providerUsable: true }), null)
  const writer = toPersistedRole(form, { id: 'writer' })
  const reviewer = toPersistedRole({ ...form, name: 'Reviewer', canWriteFiles: false }, { id: 'reviewer' })
  const moaRoles = [writer, reviewer]
  const moaPolicy = { maxTasksPerDelegation: 6, agentWriteAccessEnabled: true, agentWriteMode: 'staged' }
  const catalog = buildAgentCatalogSnapshot({
    providerManifest: [{ id: 'ollama', localAvailable: true, models: [{ id: 'qwen-coder', supportsTools: true }] }],
    moaRoles, moaPolicy, resolveReadiness: () => ({ ready: true, toolSupportMode: 'native_tools' }),
  })
  const result = resolveDelegationRequest({ tasks: [
    { instruction: 'Move notes/old.md to notes/new.md.', access: 'staged_write' },
    { instruction: 'Delete notes/obsolete.md.', access: 'staged_write' },
    { instruction: 'Review notes/other.md.', access: 'read_only' },
  ] }, { catalog, moaRoles, moaPolicy })
  assert.equal(result.ok, true, JSON.stringify(result.errors))
  assert.deepEqual(result.tasks.map((task) => task.agent_role_id), ['writer', 'writer', 'reviewer'])
  assert.deepEqual(result.tasks.map((task) => task.constraints), [['staged_write'], ['staged_write'], ['read_only']])
})
