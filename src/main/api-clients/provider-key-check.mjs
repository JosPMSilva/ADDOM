import crypto from 'node:crypto'
import * as vault from '../vault.mjs'

// The saved key's own prefix and last four characters, so the user can tell which key is saved.
// The rest never leaves the main process.
export function maskApiKeyHint(apiKey = '') {
  const key = String(apiKey || '').trim()
  if (key.length < 12) return ''
  // Prefixes are short lowercase segments (sk-, proj-, ant-, api03-, or-, v1-); the random part
  // after them can hold hyphens too, so it never counts.
  const prefix = /^(?:[a-z][a-z0-9]{0,7}-){1,3}/.exec(key)?.[0] || ''
  return `${prefix}…${key.slice(-4)}`
}

// Whether the saved OpenAI key works: GET /v1/models, which every valid key may call
// (developers.openai.com/api/reference/resources/models/methods/list). A key's spend cannot be
// read: the Usage and Costs APIs need an organization admin key.
const CHECK_TTL_MS = 5 * 60 * 1000
const MODELS_ENDPOINT = 'https://api.openai.com/v1/models'
let lastCheck = null

export async function checkOpenAIApiKey({ force = false } = {}, {
  fetchImpl = globalThis.fetch,
  getKey = vault.getKey,
  now = Date.now,
} = {}) {
  const apiKey = String(getKey('openai') || '').trim()
  if (!apiKey) return { status: 'missing', checkedAt: now() }
  const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex')
  if (!force && lastCheck?.keyHash === keyHash && now() - lastCheck.result.checkedAt < CHECK_TTL_MS) return lastCheck.result
  let result
  try {
    const response = await fetchImpl(MODELS_ENDPOINT, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10_000),
    })
    result = response.ok
      ? { status: 'works', checkedAt: now() }
      : { status: response.status === 401 || response.status === 403 ? 'rejected' : 'unreachable', httpStatus: response.status, checkedAt: now() }
  } catch {
    result = { status: 'unreachable', checkedAt: now() }
  }
  lastCheck = { keyHash, result }
  return result
}
