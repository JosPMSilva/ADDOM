/**
 * vault.mjs — BYOK key storage using Electron safeStorage.
 *
 * safeStorage encrypts data with OS-level credentials:
 *   - Windows: DPAPI (tied to the user account)
 *   - macOS:   Keychain
 *   - Linux:   libsecret / kwallet
 *
 * Keys are stored as encrypted buffers in a JSON file on disk.
 * The raw API key is NEVER written to disk in plaintext.
 *
 * safeStorage only offers async calls from Electron 46 on, while key readers stay sync.
 * unlockVault() decrypts the file into memory at startup; getKey/getSecret read that copy.
 * The file stays the source of truth: an entry whose ciphertext no longer matches the copy
 * reads as missing until the next unlock, which a read schedules on its own.
 *
 * Storage layout (in userData/vault.json):
 *   { "anthropic": "<base64 encrypted buffer>", "openai": "...", ... }
 */

import { createRequire } from 'module'
import { execFileSync } from 'child_process'
import crypto from 'node:crypto'
import os from 'node:os'
import path from 'path'
import fs from 'fs'
import { getUserDataPath } from './platform/electron-app.mjs'

const require = createRequire(import.meta.url)
let vaultFileCache = null
let vaultFileCacheMtimeMs = null
let vaultFileCachePath = ''
let vaultWriteQueue = Promise.resolve()
// id -> { b64, value }: value is the plain text, or null when it could not be decrypted.
let plainEntries = new Map()
let plainEntriesPath = ''
let refreshQueued = false
const ENCRYPTION_UNAVAILABLE = 'OS encryption is not available on this system.'
const SAFE_STORAGE_FALLBACK = Object.freeze({
  isAsyncEncryptionAvailable: async () => false,
  encryptStringAsync: async () => {
    throw new Error(ENCRYPTION_UNAVAILABLE)
  },
  decryptStringAsync: async () => {
    throw new Error(ENCRYPTION_UNAVAILABLE)
  },
})

function resolveElectronSafeStorage() {
  try {
    const electronModule = require('electron')
    if (
      electronModule
      && typeof electronModule === 'object'
      && electronModule.safeStorage
      && typeof electronModule.safeStorage.isAsyncEncryptionAvailable === 'function'
    ) {
      return electronModule.safeStorage
    }
  } catch {
    // Non-Electron runtime.
  }
  return SAFE_STORAGE_FALLBACK
}

let safeStorageApi = resolveElectronSafeStorage()

function assertTestOnlyVaultAccess() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Test-only vault helper called in non-test environment.')
  }
  if (!process.env.ADDOM_USER_DATA_PATH && process.env.NODE_ENV !== 'test') {
    throw new Error('Test-only vault helper requires a test user-data path.')
  }
}

function getVaultFilePath() {
  return path.join(getUserDataPath(), 'vault.json')
}

function applyVaultFilePermissions() {
  const vaultFilePath = getVaultFilePath()
  if (process.platform === 'win32') {
    try {
      const username = os.userInfo().username
      if (username) {
        execFileSync('icacls', [vaultFilePath, '/inheritance:r', '/grant:r', `${username}:(R,W)`], {
          stdio: 'ignore',
          windowsHide: true,
        })
      }
    } catch {
      // Best-effort hardening only.
    }
    return
  }
  try {
    fs.chmodSync(vaultFilePath, 0o600)
  } catch {
    // Best-effort hardening only.
  }
}

function listVaultTempFiles() {
  const vaultFilePath = getVaultFilePath()
  const vaultDir = path.dirname(vaultFilePath)
  const vaultBase = path.basename(vaultFilePath)
  try {
    return fs.readdirSync(vaultDir)
      .filter((name) => name.startsWith(`${vaultBase}.`) && name.endsWith('.tmp'))
      .map((name) => path.join(vaultDir, name))
  } catch {
    return []
  }
}

function cleanupVaultTempFiles(exceptPath = '') {
  const keep = String(exceptPath || '')
  for (const tempPath of listVaultTempFiles()) {
    if (keep && tempPath === keep) continue
    try { fs.unlinkSync(tempPath) } catch { /* best-effort stale vault temp cleanup */ }
  }
}

function readVaultFile() {
  const vaultFilePath = getVaultFilePath()
  try {
    if (!fs.existsSync(vaultFilePath)) {
      vaultFileCache = {}
      vaultFileCacheMtimeMs = null
      vaultFileCachePath = vaultFilePath
      return {}
    }
    const stat = fs.statSync(vaultFilePath)
    const mtimeMs = Number(stat?.mtimeMs || 0) || 0
    if (
      vaultFileCache
      && typeof vaultFileCache === 'object'
      && vaultFileCachePath === vaultFilePath
      && vaultFileCacheMtimeMs === mtimeMs
    ) {
      return { ...vaultFileCache }
    }
    const parsed = JSON.parse(fs.readFileSync(vaultFilePath, 'utf8'))
    const safeParsed = parsed && typeof parsed === 'object' ? parsed : {}
    vaultFileCache = { ...safeParsed }
    vaultFileCacheMtimeMs = mtimeMs
    vaultFileCachePath = vaultFilePath
    return { ...safeParsed }
  } catch {
    vaultFileCache = {}
    vaultFileCacheMtimeMs = null
    vaultFileCachePath = vaultFilePath
    return {}
  }
}

function writeVaultFile(data) {
  const safeData = data && typeof data === 'object' ? data : {}
  const payload = JSON.stringify(safeData)
  const vaultFilePath = getVaultFilePath()
  const tempFile = `${vaultFilePath}.${crypto.randomBytes(8).toString('hex')}.tmp`
  fs.mkdirSync(path.dirname(vaultFilePath), { recursive: true })
  cleanupVaultTempFiles(tempFile)
  fs.writeFileSync(tempFile, payload, { encoding: 'utf8', mode: 0o600 })
  try {
    fs.renameSync(tempFile, vaultFilePath)
  } catch {
    fs.writeFileSync(vaultFilePath, payload, { encoding: 'utf8', mode: 0o600 })
  } finally {
    try { fs.unlinkSync(tempFile) } catch { /* best-effort vault temp cleanup */ }
    cleanupVaultTempFiles()
  }
  applyVaultFilePermissions()
  vaultFileCache = { ...safeData }
  vaultFileCachePath = vaultFilePath
  try {
    const stat = fs.statSync(vaultFilePath)
    vaultFileCacheMtimeMs = Number(stat?.mtimeMs || 0) || 0
  } catch {
    vaultFileCacheMtimeMs = null
  }
}

function queueVaultWrite(run) {
  const task = typeof run === 'function' ? run : () => {}
  const queued = vaultWriteQueue.then(task, task)
  vaultWriteQueue = queued.catch(() => {})
  return queued
}

async function encryptionAvailable() {
  try {
    return (await safeStorageApi.isAsyncEncryptionAvailable()) === true
  } catch {
    return false
  }
}

function currentPlainEntries() {
  const vaultFilePath = getVaultFilePath()
  if (plainEntriesPath !== vaultFilePath) {
    plainEntries = new Map()
    plainEntriesPath = vaultFilePath
  }
  return plainEntries
}

async function decryptEntry(b64) {
  const decrypted = await safeStorageApi.decryptStringAsync(Buffer.from(b64, 'base64'))
  const value = typeof decrypted === 'string' ? decrypted : decrypted?.result
  if (typeof value !== 'string') throw new Error('safeStorage returned no text.')
  return { value, shouldReEncrypt: decrypted?.shouldReEncrypt === true }
}

// Runs inside the write queue.
async function reEncryptEntries(items) {
  const fresh = []
  for (const item of items) {
    try {
      const encrypted = await safeStorageApi.encryptStringAsync(item.value)
      fresh.push({ ...item, next: encrypted.toString('base64') })
    } catch {
      // The old ciphertext still decrypts; try again on the next unlock.
    }
  }
  if (fresh.length === 0) return
  const vault = readVaultFile()
  const entries = currentPlainEntries()
  let changed = false
  for (const item of fresh) {
    if (vault[item.id] !== item.b64) continue
    vault[item.id] = item.next
    entries.set(item.id, { b64: item.next, value: item.value })
    changed = true
  }
  if (changed) writeVaultFile(vault)
}

// Runs inside the write queue.
async function loadPlainEntries() {
  refreshQueued = false
  const vault = readVaultFile()
  const prior = currentPlainEntries()
  const available = await encryptionAvailable()
  const entries = Object.entries(vault).filter(([, b64]) => typeof b64 === 'string' && b64)
  const reEncrypt = []
  const resolveEntry = async ([id, b64]) => {
    const known = prior.get(id)
    if (known && known.b64 === b64 && known.value !== null) return known
    if (!available) return { b64, value: null }
    try {
      const decrypted = await decryptEntry(b64)
      if (decrypted.shouldReEncrypt) reEncrypt.push({ id, b64, value: decrypted.value })
      return { b64, value: decrypted.value }
    } catch {
      return { b64, value: null }
    }
  }
  // The first call starts the async encryptor (electronjs.org/docs/latest/api/safe-storage, read
  // 2026-12-02), so one entry goes first and the rest decrypt together instead of one by one.
  const resolved = entries.length > 0 ? [await resolveEntry(entries[0])] : []
  resolved.push(...await Promise.all(entries.slice(1).map(resolveEntry)))
  const next = new Map(entries.map(([id], index) => [id, resolved[index]]))
  plainEntries = next
  plainEntriesPath = getVaultFilePath()
  if (reEncrypt.length > 0) await reEncryptEntries(reEncrypt)
}

/**
 * Decrypts the vault file into memory. Call once at startup, before keys are read; reads
 * also schedule it when the file changed underneath.
 */
export function unlockVault() {
  return queueVaultWrite(loadPlainEntries)
}

function scheduleVaultRefresh() {
  if (refreshQueued) return
  refreshQueued = true
  queueVaultWrite(loadPlainEntries).catch(() => {})
}

function readPlain(id) {
  if (!id) return null
  const b64 = readVaultFile()[id]
  if (typeof b64 !== 'string' || !b64) return null
  const entry = currentPlainEntries().get(id)
  if (entry && entry.b64 === b64) return entry.value
  scheduleVaultRefresh()
  return null
}

// Runs inside the write queue.
async function encryptAndStore(id, plain) {
  if (!(await encryptionAvailable())) {
    throw new Error(ENCRYPTION_UNAVAILABLE)
  }
  const encrypted = await safeStorageApi.encryptStringAsync(plain)
  const b64 = encrypted.toString('base64')
  const vault = readVaultFile()
  vault[id] = b64
  writeVaultFile(vault)
  currentPlainEntries().set(id, { b64, value: plain })
}

export function setKey(providerId, apiKey) {
  const pid = String(providerId || '').trim()
  const key = String(apiKey || '')
  if (!pid) throw new Error('providerId is required')
  if (!key.trim()) throw new Error('apiKey is required')
  return queueVaultWrite(() => encryptAndStore(pid, key))
}

export function getKey(providerId) {
  return readPlain(String(providerId || '').trim())
}

/** A stored key that Windows or macOS will not open right now, which is not the same as having none. */
export function keyIsLocked(providerId) {
  return Boolean(readVaultFile()[providerId]) && readPlain(providerId) === null
}

export function deleteKey(providerId) {
  const pid = String(providerId || '').trim()
  if (!pid) return Promise.resolve()
  return queueVaultWrite(() => {
    const vault = readVaultFile()
    delete vault[pid]
    writeVaultFile(vault)
    currentPlainEntries().delete(pid)
  })
}

export function setSecret(secretId, value) {
  const id = String(secretId || '').trim()
  if (!id) throw new Error('secretId is required')
  const payload = typeof value === 'string'
    ? value
    : JSON.stringify(value ?? null)
  return queueVaultWrite(() => encryptAndStore(id, payload))
}

export function getSecret(secretId) {
  return readPlain(String(secretId || '').trim())
}

export function getSecretJson(secretId) {
  const raw = getSecret(secretId)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

export function deleteSecret(secretId) {
  return deleteKey(secretId)
}

export function listConfiguredProviders() {
  const vault = readVaultFile()
  const result = {}
  for (const id of Object.keys(vault)) {
    result[id] = true
  }
  return result
}

export function __setSafeStorageForTests(nextSafeStorage = null) {
  assertTestOnlyVaultAccess()
  safeStorageApi = nextSafeStorage && typeof nextSafeStorage === 'object'
    ? nextSafeStorage
    : resolveElectronSafeStorage()
}

export function __resetVaultStateForTests() {
  assertTestOnlyVaultAccess()
  vaultFileCache = null
  vaultFileCacheMtimeMs = null
  vaultFileCachePath = ''
  vaultWriteQueue = Promise.resolve()
  plainEntries = new Map()
  plainEntriesPath = ''
  refreshQueued = false
}
