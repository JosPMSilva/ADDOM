import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-settings-moa-tier-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const {
  applyAdvancedOverlay,
  setSettingsPatch,
} = await import('../../src/main/settings.mjs')

test.after(() => {
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('settings:set enforces production guardrails and strips legacy fallback fields', async () => {
  const next = await setSettingsPatch({
    moaUserTier: 'basic',
    moaEnabled: true,
    moaRoles: Array.from({ length: 7 }).map((_, idx) => ({
      id: `role_${idx + 1}`,
      name: `Role ${idx + 1}`,
      providerId: 'openai',
      model: 'gpt-4o',
      canWriteFiles: true,
      fallbackEnabled: true,
      fallbackProviderId: 'openai',
      fallbackModel: 'gpt-4o-mini',
      fallbackTriggers: ['rate_limit'],
    })),
    moaPolicy: {
      agentWriteAccessEnabled: true,
      requireConfiguredApiKey: false,
      maxTasksPerDelegation: 20,
    },
  })

  assert.equal(next.moaRoles.length, 7)
  assert.ok(next.moaRoles.every((row) => row.canWriteFiles === true))
  assert.ok(next.moaRoles.every((row) => !('fallbackEnabled' in row)))
  assert.equal(next.moaPolicy.agentWriteAccessEnabled, true)
  assert.equal('runtimeRoleAllowedToolClasses' in next.moaPolicy, false)
  assert.equal(next.moaPolicy.requireConfiguredApiKey, true)
})

test('settings:set ignores a requested advanced tier', async () => {
  const next = await setSettingsPatch({
    moaUserTier: 'advanced',
    moaRoles: [
      {
        id: 'role_adv',
        name: 'Advanced Agent',
        providerId: 'openai',
        model: 'gpt-4o',
        canWriteFiles: true,
        fallbackEnabled: true,
        fallbackProviderId: 'openai',
        fallbackModel: 'gpt-4o-mini',
        fallbackTriggers: ['rate_limit'],
      },
    ],
  })

  assert.equal(next.moaRoles.length, 1)
  assert.equal(next.moaRoles[0].canWriteFiles, true)
  assert.equal('fallbackEnabled' in next.moaRoles[0], false)
})

test('settings:set ignores a requested developer tier', async () => {
  const next = await setSettingsPatch({
    moaUserTier: 'developer',
    moaRoles: [
      {
        id: 'role_dev2',
        name: 'Developer Agent',
        providerId: 'openai',
        model: 'gpt-4o',
        canWriteFiles: true,
        fallbackEnabled: true,
        fallbackProviderId: 'openai',
        fallbackModel: 'gpt-4o-mini',
        fallbackTriggers: ['rate_limit'],
      },
    ],
  })

  assert.equal(next.moaRoles[0].canWriteFiles, true)
  assert.equal('fallbackEnabled' in next.moaRoles[0], false)
})

test('advanced config adjusts delegation limits inside the guardrails', () => {
  const effective = applyAdvancedOverlay({
    moaRoles: [{ id: 'role_overlay', name: 'Overlay Agent', providerId: 'openai', model: 'gpt-4o', canWriteFiles: true }],
    moaPolicy: { maxAgentCalls: 30 },
  }, {
    moaPolicy: { maxAgentCalls: 45, maxTasksPerDelegation: 9 },
  })

  assert.equal(effective.moaPolicy.maxAgentCalls, 45)
  assert.equal(effective.moaPolicy.maxTasksPerDelegation, 6)
  assert.equal(effective.moaRoles[0].canWriteFiles, true)
})
