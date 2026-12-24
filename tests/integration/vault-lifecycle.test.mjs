import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-vault-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const vaultFilePath = path.join(userDataPath, 'vault.json')

function listVaultTempPaths() {
  try {
    return fs.readdirSync(userDataPath)
      .filter((name) => name.startsWith('vault.json.') && name.endsWith('.tmp'))
      .map((name) => path.join(userDataPath, name))
  } catch {
    return []
  }
}

const {
  setKey,
  getKey,
  deleteKey,
  listConfiguredProviders,
  setSecret,
  getSecret,
  unlockVault,
  __setSafeStorageForTests,
  __resetVaultStateForTests,
} = await import('../../src/main/vault.mjs')

function createMockSafeStorage({ available = true } = {}) {
  return {
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async (raw = '') => Buffer.from(`enc:${String(raw || '')}`, 'utf8'),
    decryptStringAsync: async (buffer) => {
      const text = Buffer.isBuffer(buffer) ? buffer.toString('utf8') : String(buffer || '')
      if (!text.startsWith('enc:')) {
        throw new Error('decrypt_failed')
      }
      return { result: text.slice(4), shouldReEncrypt: false }
    },
  }
}

function resetVaultFile() {
  try { fs.rmSync(vaultFilePath, { force: true }) } catch { /* best-effort test cleanup */ }
  for (const tempPath of listVaultTempPaths()) {
    try { fs.rmSync(tempPath, { force: true }) } catch { /* best-effort test cleanup */ }
  }
}

test.beforeEach(() => {
  __resetVaultStateForTests()
  __setSafeStorageForTests(createMockSafeStorage({ available: true }))
  resetVaultFile()
})

test.after(() => {
  __setSafeStorageForTests(null)
  __resetVaultStateForTests()
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('setKey/getKey round-trip and configured providers listing', async () => {
  await setKey('openai', 'sk-openai')
  await setKey('anthropic', 'sk-anthropic')

  assert.equal(getKey('openai'), 'sk-openai')
  assert.equal(getKey('anthropic'), 'sk-anthropic')
  assert.deepEqual(listConfiguredProviders(), {
    openai: true,
    anthropic: true,
  })
})

test('deleteKey removes provider entry from vault', async () => {
  await setKey('openai', 'sk-openai')
  assert.equal(getKey('openai'), 'sk-openai')

  await deleteKey('openai')
  assert.equal(getKey('openai'), null)
  assert.deepEqual(listConfiguredProviders(), {})
})

test('write path falls back to direct write when rename fails and cleans temp file', async () => {
  const originalRename = fs.renameSync
  let renameCalls = 0
  fs.renameSync = () => {
    renameCalls += 1
    throw new Error('rename_blocked_for_test')
  }

  try {
    await setKey('openai', 'sk-openai')
  } finally {
    fs.renameSync = originalRename
  }

  assert.ok(renameCalls >= 1)
  assert.equal(fs.existsSync(vaultFilePath), true)
  assert.deepEqual(listVaultTempPaths(), [])
  assert.equal(getKey('openai'), 'sk-openai')
})

test('vault writes clean up stale temp files from prior interrupted writes', async () => {
  const staleTempPath = path.join(userDataPath, 'vault.json.stale-write.tmp')
  fs.writeFileSync(staleTempPath, '{}', 'utf8')
  assert.equal(fs.existsSync(staleTempPath), true)

  await setKey('openai', 'sk-openai')

  assert.equal(fs.existsSync(staleTempPath), false)
  assert.deepEqual(listVaultTempPaths(), [])
})

test('vault cache invalidates when vault file is modified externally', async () => {
  await setKey('openai', 'sk-old')
  assert.equal(getKey('openai'), 'sk-old')

  const replacement = {
    anthropic: Buffer.from('enc:sk-new', 'utf8').toString('base64'),
  }
  fs.writeFileSync(vaultFilePath, JSON.stringify(replacement), 'utf8')
  const bump = new Date(Date.now() + 2_000)
  fs.utimesSync(vaultFilePath, bump, bump)

  assert.equal(getKey('openai'), null)
  // The changed entry reads as missing until the unlock the read scheduled has run.
  assert.equal(getKey('anthropic'), null)
  await unlockVault()
  assert.equal(getKey('anthropic'), 'sk-new')
  assert.deepEqual(listConfiguredProviders(), { anthropic: true })
})

test('unlockVault decrypts entries written before this run', async () => {
  fs.writeFileSync(vaultFilePath, JSON.stringify({
    openai: Buffer.from('enc:sk-saved', 'utf8').toString('base64'),
    'mcp:token': Buffer.from('enc:{"a":1}', 'utf8').toString('base64'),
    broken: Buffer.from('not-encrypted', 'utf8').toString('base64'),
  }), 'utf8')

  await unlockVault()

  assert.equal(getKey('openai'), 'sk-saved')
  assert.equal(getSecret('mcp:token'), '{"a":1}')
  assert.equal(getKey('broken'), null)
  assert.deepEqual(listConfiguredProviders(), { openai: true, 'mcp:token': true, broken: true })
})

test('a failed entry is not decrypted again on every read', async () => {
  let decryptCalls = 0
  const mock = createMockSafeStorage()
  __setSafeStorageForTests({
    ...mock,
    decryptStringAsync: async (buffer) => {
      decryptCalls += 1
      return mock.decryptStringAsync(buffer)
    },
  })
  fs.writeFileSync(vaultFilePath, JSON.stringify({
    broken: Buffer.from('not-encrypted', 'utf8').toString('base64'),
  }), 'utf8')
  await unlockVault()
  const afterUnlock = decryptCalls

  for (let i = 0; i < 5; i += 1) assert.equal(getKey('broken'), null)
  await unlockVault()

  assert.equal(afterUnlock, 1)
  assert.equal(decryptCalls, 2)
})

test('entries the OS asks to re-encrypt are rewritten and still read back', async () => {
  const mock = createMockSafeStorage()
  __setSafeStorageForTests({
    ...mock,
    encryptStringAsync: async (raw = '') => Buffer.from(`enc2:${raw}`, 'utf8'),
    decryptStringAsync: async (buffer) => {
      const text = buffer.toString('utf8')
      if (text.startsWith('enc2:')) return { result: text.slice(5), shouldReEncrypt: false }
      if (text.startsWith('enc:')) return { result: text.slice(4), shouldReEncrypt: true }
      throw new Error('decrypt_failed')
    },
  })
  fs.writeFileSync(vaultFilePath, JSON.stringify({
    openai: Buffer.from('enc:sk-old-format', 'utf8').toString('base64'),
  }), 'utf8')

  await unlockVault()

  const stored = JSON.parse(fs.readFileSync(vaultFilePath, 'utf8'))
  assert.equal(Buffer.from(stored.openai, 'base64').toString('utf8'), 'enc2:sk-old-format')
  assert.equal(getKey('openai'), 'sk-old-format')
})

test('setSecret is readable at once without an unlock', async () => {
  await setSecret('mcp:token', { a: 1 })
  assert.equal(getSecret('mcp:token'), '{"a":1}')
})

test('vault follows the active user-data path when it changes after module import', async () => {
  const nextUserDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-vault-next-'))
  const nextVaultFilePath = path.join(nextUserDataPath, 'vault.json')

  try {
    process.env.ADDOM_USER_DATA_PATH = nextUserDataPath
    __resetVaultStateForTests()

    await setKey('openai', 'sk-next')

    assert.equal(fs.existsSync(nextVaultFilePath), true)
    assert.equal(fs.existsSync(vaultFilePath), false)
    assert.equal(getKey('openai'), 'sk-next')
    assert.deepEqual(listConfiguredProviders(), { openai: true })
  } finally {
    process.env.ADDOM_USER_DATA_PATH = userDataPath
    __resetVaultStateForTests()
    try { fs.rmSync(nextUserDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('setKey/getKey fall back safely when encryption is unavailable', async () => {
  __setSafeStorageForTests(createMockSafeStorage({ available: false }))

  await assert.rejects(
    () => setKey('openai', 'sk-openai'),
    /OS encryption is not available/i,
  )
  assert.equal(getKey('openai'), null)
  assert.deepEqual(listConfiguredProviders(), {})
})

test('vault file permissions are hardened on unix-like platforms', async (t) => {
  if (process.platform === 'win32') {
    t.skip('vault permission hardening is skipped on Windows')
    return
  }

  await setKey('openai', 'sk-openai')
  const stat = fs.statSync(vaultFilePath)
  const mode = stat.mode & 0o777
  assert.equal(mode, 0o600)
})

test('app code uses only the async safeStorage calls', async () => {
  // Electron 46 removes isEncryptionAvailable, encryptString and decryptString.
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src')
  const offenders = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(mjs|cjs|js|jsx)$/.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf8')
        if (/\b(isEncryptionAvailable|encryptString|decryptString)\s*\(/.test(text)) offenders.push(entry.name)
      }
    }
  }
  walk(root)
  assert.deepEqual(offenders, [])
})
