import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-settings-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const settingsPath = path.join(userDataPath, 'settings.json')
const settingsSecurityAuditPath = path.join(userDataPath, 'settings-security-audit.json')
const {
  acceptCurrentSettingsSecurity,
  consumePendingSettingsSecurityWarning,
  getSettings,
  setSettingsPatch,
} = await import('../../src/main/settings.mjs')

test.after(() => {
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('settings writes atomically and persists the cleaned execution contract', async () => {
  const next = await setSettingsPatch({
    permissionMode: 'autonomy',
    riskyActionPolicy: 'prompt_first_risky_use',
    inlineCompletionEnabled: false,
  })

  assert.equal(next.permissionMode, 'autonomy')
  assert.equal(next.riskyActionPolicy, 'prompt_first_risky_use')
  assert.equal(next.inlineCompletionEnabled, false)

  const onDisk = JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
  assert.equal(onDisk.permissionMode, 'autonomy')
  assert.equal(onDisk.riskyActionPolicy, 'prompt_first_risky_use')
  assert.equal('commandAccessMode' in (onDisk.commandSafety || {}), false)
  assert.equal('runCommandEnabled' in onDisk, false)
  assert.equal('webBrowsingEnabled' in onDisk, false)
  assert.equal('toolPermissions' in onDisk, false)

  const leftovers = fs.readdirSync(userDataPath).filter((name) => name.includes('.tmp'))
  assert.equal(leftovers.length, 0)
})

test('settings patch writes are serialized for concurrent callers', async () => {
  await Promise.all([
    setSettingsPatch({ permissionMode: 'autonomy' }),
    setSettingsPatch({ inlineCompletionEnabled: false }),
  ])
  const merged = getSettings()
  assert.equal(merged.permissionMode, 'autonomy')
  assert.equal(merged.inlineCompletionEnabled, false)
})

test('settings no-op patches do not rewrite settings.json', async () => {
  await setSettingsPatch({
    permissionMode: 'autonomy',
    inlineCompletionEnabled: false,
  })

  const before = fs.statSync(settingsPath).mtimeMs
  await new Promise((resolve) => setTimeout(resolve, 25))

  await setSettingsPatch({
    permissionMode: 'autonomy',
    inlineCompletionEnabled: false,
  })

  const after = fs.statSync(settingsPath).mtimeMs
  assert.equal(after, before)
})

test('settings cache invalidates when settings.json mtime changes', async () => {
  const first = getSettings()
  assert.match(first.permissionMode, /^(ask|autonomy|full_access)$/)

  await new Promise((resolve) => setTimeout(resolve, 25))
  const nextPermissionMode = first.permissionMode === 'ask' ? 'autonomy' : 'ask'
  const modified = {
    ...first,
    permissionMode: nextPermissionMode,
    inlineCompletionEnabled: false,
  }
  fs.writeFileSync(settingsPath, JSON.stringify(modified, null, 2), 'utf8')

  const afterExternalWrite = getSettings()
  assert.equal(afterExternalWrite.permissionMode, nextPermissionMode)
  assert.equal(afterExternalWrite.inlineCompletionEnabled, false)
})

test('settings follow the active user-data path when it changes after module import', async () => {
  const nextUserDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-settings-next-'))
  const nextSettingsPath = path.join(nextUserDataPath, 'settings.json')

  try {
    try { fs.rmSync(settingsPath, { force: true }) } catch { /* best-effort test cleanup */ }
    try { fs.rmSync(settingsSecurityAuditPath, { force: true }) } catch { /* best-effort test cleanup */ }
    process.env.ADDOM_USER_DATA_PATH = nextUserDataPath
    await setSettingsPatch({
      permissionMode: 'autonomy',
      inlineCompletionEnabled: false,
    })

    assert.equal(fs.existsSync(nextSettingsPath), true)
    assert.equal(fs.existsSync(settingsPath), false)

    const persisted = JSON.parse(fs.readFileSync(nextSettingsPath, 'utf8'))
    assert.equal(persisted.permissionMode, 'autonomy')
    assert.equal(persisted.inlineCompletionEnabled, false)
  } finally {
    process.env.ADDOM_USER_DATA_PATH = userDataPath
    try { fs.rmSync(nextUserDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('settings writes a security audit file for permission and guardrail state', async () => {
  await setSettingsPatch({
    permissionMode: 'autonomy',
    commandSafety: {
      showDeveloperOptions: true,
    },
  })

  const audit = JSON.parse(fs.readFileSync(settingsSecurityAuditPath, 'utf8'))
  assert.equal(audit.schemaVersion, 1)
  assert.equal(typeof audit.securityHash, 'string')
  assert.equal(audit.securityFields.permissionMode, 'autonomy')
  assert.equal(audit.securityFields.riskyActionPolicy, 'prompt_first_risky_use')
  assert.equal('commandAccessMode' in audit.securityFields.commandSafety, false)
  assert.equal(audit.securityFields.commandSafety.showDeveloperOptions, true)
})

test('settings emits a warning when security-sensitive fields change outside the managed write flow', async () => {
  consumePendingSettingsSecurityWarning()
  await setSettingsPatch({
    permissionMode: 'ask',
    commandSafety: {
      showDeveloperOptions: false,
    },
  })

  await new Promise((resolve) => setTimeout(resolve, 25))
  const externallyModified = {
    ...getSettings(),
    permissionMode: 'autonomy',
    commandSafety: {
      ...getSettings().commandSafety,
      showDeveloperOptions: true,
    },
  }
  fs.writeFileSync(settingsPath, JSON.stringify(externallyModified, null, 2), 'utf8')

  const reloaded = getSettings()
  assert.equal(reloaded.permissionMode, 'autonomy')
  assert.equal(reloaded.commandSafety.showDeveloperOptions, true)

  const warning = consumePendingSettingsSecurityWarning()
  assert.ok(warning)
  assert.equal(warning.reason, 'settings_integrity_mismatch')
  assert.ok(Array.isArray(warning.changedFields))
  assert.ok(warning.changedFields.includes('permissionMode'))
  assert.ok(warning.changedFields.includes('commandSafety'))

  assert.equal(consumePendingSettingsSecurityWarning(), null)

  acceptCurrentSettingsSecurity()
  const accepted = JSON.parse(fs.readFileSync(settingsSecurityAuditPath, 'utf8'))
  assert.equal(accepted.securityFields.permissionMode, 'autonomy')
  getSettings()
  assert.equal(consumePendingSettingsSecurityWarning(), null)
})

test('settings source uses cryptographically random temp names for atomic writes', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'src/main/settings.mjs'), 'utf8')
  assert.match(source, /import\s+crypto\s+from\s+'node:crypto'/)
  assert.match(source, /crypto\.randomBytes\(8\)\.toString\('hex'\)/)
  assert.doesNotMatch(source, /`\$\{safeTargetPath\}\.\$\{process\.pid\}\.tmp`/)
})
