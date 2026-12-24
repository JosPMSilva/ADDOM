// "Continue with ChatGPT": OpenAI's plan-usage sign-in (token sharing).
//
// ADDOM registers itself as an agent client on first sign-in, gets a token with the
// chatgpt.tokens.use.direct scope, and calls api.openai.com/v1 with it. The flow:
// PKCE S256 over a 127.0.0.1 loopback, then these checks in
// order: the callback names the client this sign-in used, the code exchange, the plan-usage
// scope, an ID token, and the ID token against OpenAI's published keys.
//
// Storage is the vault only: one state secret (host id, accounts, the active one) and one
// secret per account with its client id and tokens. Tokens never leave the main process.
// Accounts change only on the user's word; a refresh happens before use, and a
// rejected refresh means signing in again.
import crypto from 'node:crypto'
import http from 'node:http'
import { EventEmitter } from 'node:events'
import * as defaultVault from '../vault.mjs'

export const OPENAI_PLAN_ISSUER = 'https://auth.openai.com'
export const OPENAI_PLAN_RESOURCE = 'https://api.openai.com/v1'
export const OPENAI_PLAN_SHARING_SCOPE = 'chatgpt.tokens.use.direct'
const SCOPE = `openid profile email offline_access resource.invoke ${OPENAI_PLAN_SHARING_SCOPE}`
const REGISTRATION_CLIENT_ID = 'dynamic_agent_client'
const AGENT_NAME = 'ADDOM'
const STATE_SECRET = 'openai-plan:state'
const accountSecretId = (id) => `openai-plan:account:${id}`
const REFRESH_MARGIN_MS = 5 * 60_000
const DEFAULT_SIGN_IN_TIMEOUT_MS = 10 * 60_000
const TOKEN_REQUEST_TIMEOUT_MS = 30_000

export class OpenAIPlanAuthError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'OpenAIPlanAuthError'
    this.code = code
  }
}

const b64url = (buffer) => Buffer.from(buffer).toString('base64url')
const random = () => b64url(crypto.randomBytes(32))
const accountIdFor = (sub) => crypto.createHash('sha256').update(String(sub)).digest('hex').slice(0, 16)

// OpenAI sends earliest_refresh_at with a refresh; seconds or an ISO date are both read.
function toEpochMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

async function loadElectronShell() {
  try {
    const electron = await import('electron')
    const shell = electron?.shell ?? electron?.default?.shell
    return shell && typeof shell.openExternal === 'function' ? shell : null
  } catch {
    return null
  }
}

async function defaultOpenExternal(url) {
  const shell = await loadElectronShell()
  if (!shell) return false
  await shell.openExternal(url)
  return true
}

function callbackPage(ok, message = '') {
  const text = ok ? 'Signed in to ADDOM. You can close this tab.' : `ADDOM sign-in failed: ${message}`
  const safe = text.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch])
  return `<!doctype html><meta charset="utf-8"><title>ADDOM</title><p>${safe}</p>`
}

export function createOpenAIPlanAuthService({
  issuer = OPENAI_PLAN_ISSUER,
  resource = OPENAI_PLAN_RESOURCE,
  vault,
  openExternal = defaultOpenExternal,
  fetchImpl = (...args) => fetch(...args),
  now = Date.now,
  signInTimeoutMs = DEFAULT_SIGN_IN_TIMEOUT_MS,
  userAgent = 'ADDOM',
} = {}) {
  if (!vault) throw new Error('A vault is required.')
  const events = new EventEmitter()
  const tokenUrl = `${issuer}/api/accounts/oauth/token`
  const authorizeUrl = `${issuer}/api/accounts/authorize`
  const jwksUrl = `${issuer}/.well-known/jwks.json`
  let login = null // { loginId, mode, phase, authUrl, errorCode, errorMessage, server, timer, settle }
  let settled = Promise.resolve()
  const refreshes = new Map()
  const statusById = new Map() // runtime status: 'sign_in_required' after a rejected refresh

  const readState = () => {
    const stored = vault.getSecretJson(STATE_SECRET)
    return {
      hostId: typeof stored?.hostId === 'string' ? stored.hostId : '',
      activeAccountId: typeof stored?.activeAccountId === 'string' ? stored.activeAccountId : '',
      accounts: Array.isArray(stored?.accounts) ? stored.accounts.filter((a) => a && typeof a.id === 'string') : [],
    }
  }
  const writeState = (state) => vault.setSecret(STATE_SECRET, state)
  const readAccount = (id) => (id ? vault.getSecretJson(accountSecretId(id)) : null)

  function publicLogin() {
    if (!login) return null
    const { loginId, mode, phase, authUrl, errorCode, errorMessage } = login
    return { loginId, mode, phase, authUrl: phase === 'waiting_for_callback' ? authUrl : '', errorCode, errorMessage }
  }

  function getState() {
    const state = readState()
    return {
      accounts: state.accounts.map((a) => ({
        id: a.id,
        email: a.email || '',
        active: a.id === state.activeAccountId,
        status: statusById.get(a.id) || (readAccount(a.id)?.refresh ? 'connected' : 'sign_in_required'),
      })),
      activeLogin: publicLogin(),
    }
  }

  const emit = () => events.emit('state-updated', getState())

  async function postForm(body) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TOKEN_REQUEST_TIMEOUT_MS)
    try {
      const res = await fetchImpl(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': userAgent },
        body: new URLSearchParams(body).toString(),
        signal: controller.signal,
      })
      const text = await res.text()
      let json = null
      try {
        json = JSON.parse(text)
      } catch {
        json = null
      }
      // Error bodies are read for their code only; a token response is never logged.
      if (!res.ok) return { ok: false, status: res.status, error: typeof json?.error === 'string' ? json.error : '' }
      return { ok: true, tokens: json || {} }
    } finally {
      clearTimeout(timer)
    }
  }

  async function verifyIdToken(idToken, clientId, nonce) {
    const parts = String(idToken || '').split('.')
    if (parts.length !== 3) throw new OpenAIPlanAuthError('id_token_invalid', 'The ID token is malformed.')
    const [h, p, s] = parts
    let header
    let claims
    try {
      header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'))
      claims = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'))
    } catch {
      throw new OpenAIPlanAuthError('id_token_invalid', 'The ID token is malformed.')
    }
    if (header.alg !== 'RS256') throw new OpenAIPlanAuthError('id_token_invalid', 'The ID token uses an unexpected algorithm.')
    const jwks = await (await fetchImpl(jwksUrl, { headers: { 'User-Agent': userAgent } })).json()
    const jwk = Array.isArray(jwks?.keys) ? jwks.keys.find((k) => k.kid === header.kid) : null
    if (!jwk) throw new OpenAIPlanAuthError('id_token_invalid', 'The ID token key is not published.')
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' })
    if (!crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), key, Buffer.from(s, 'base64url'))) {
      throw new OpenAIPlanAuthError('id_token_invalid', 'The ID token signature is invalid.')
    }
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
    const failures = [
      [claims.iss !== issuer, 'issuer'],
      [!aud.includes(clientId), 'audience'],
      [typeof claims.exp !== 'number' || claims.exp * 1000 < now(), 'expiry'],
      [claims.nonce !== nonce, 'nonce'],
      [typeof claims.sub !== 'string' || !claims.sub.trim(), 'subject'],
    ].filter(([bad]) => bad)
    if (failures.length) throw new OpenAIPlanAuthError('id_token_invalid', `The ID token failed its ${failures[0][1]} check.`)
    return {
      sub: claims.sub,
      email: typeof claims.email === 'string' ? claims.email : '',
    }
  }

  function accountRecord(tokens, clientId, previous = null) {
    return {
      clientId,
      access: String(tokens.access_token || ''),
      refresh: String(tokens.refresh_token || previous?.refresh || ''),
      expires: now() + (Number(tokens.expires_in) > 0 ? Number(tokens.expires_in) : 3600) * 1000,
      earliestRefreshAt: toEpochMs(tokens.earliest_refresh_at),
      scopes: String(tokens.scope || '').split(' ').filter(Boolean),
    }
  }

  async function ensureHostId() {
    const state = readState()
    if (state.hostId) return state.hostId
    const hostId = `urn:uuid:${crypto.randomUUID()}`
    await writeState({ ...state, hostId })
    return hostId
  }

  function finishLogin(phase, errorCode = '', errorMessage = '') {
    if (!login) return
    clearTimeout(login.timer)
    login.server?.close()
    login.server = null
    login.phase = phase
    login.errorCode = errorCode
    login.errorMessage = errorMessage
    const settle = login.settle
    if (phase === 'succeeded') login = null
    emit()
    settle?.()
  }

  async function completeLogin(current, { code, clientIdFromCallback }) {
    const { savedClientId, verifier, redirect, nonce } = current
    if (savedClientId && clientIdFromCallback && clientIdFromCallback !== savedClientId) {
      throw new OpenAIPlanAuthError('client_mismatch', 'ChatGPT returned a different app than this connection. Sign in again.')
    }
    const clientId = savedClientId || clientIdFromCallback
    if (!clientId) throw new OpenAIPlanAuthError('client_missing', 'ChatGPT sign-in did not return an app id. Sign in again.')
    const exchange = await postForm({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      code_verifier: verifier,
      redirect_uri: redirect,
      resource,
    })
    if (!exchange.ok) throw new OpenAIPlanAuthError('token_exchange_failed', `ChatGPT sign-in could not finish (${exchange.error || exchange.status}).`)
    const tokens = exchange.tokens
    const scopes = String(tokens.scope || '').split(' ')
    if (!scopes.includes(OPENAI_PLAN_SHARING_SCOPE)) {
      throw new OpenAIPlanAuthError('scope_denied', 'ChatGPT sign-in finished without plan usage. Sign in again and allow it, or use an API key.')
    }
    if (!tokens.id_token) throw new OpenAIPlanAuthError('id_token_invalid', 'ChatGPT sign-in returned no ID token.')
    const identity = await verifyIdToken(tokens.id_token, clientId, nonce)
    const id = accountIdFor(identity.sub)
    await vault.setSecret(accountSecretId(id), accountRecord(tokens, clientId))
    const state = readState()
    const accounts = state.accounts.filter((a) => a.id !== id)
    const existingIndex = state.accounts.findIndex((a) => a.id === id)
    const entry = { id, email: identity.email }
    if (existingIndex >= 0) accounts.splice(existingIndex, 0, entry)
    else accounts.push(entry)
    await writeState({ ...state, accounts, activeAccountId: id })
    statusById.delete(id)
  }

  async function startLogin({ mode = 'reconnect' } = {}) {
    if (login && login.phase === 'waiting_for_callback') await cancelLogin(login.loginId)
    const state = readState()
    const active = mode === 'add' ? null : readAccount(state.activeAccountId)
    const savedClientId = typeof active?.clientId === 'string' ? active.clientId : ''
    const hostId = await ensureHostId()
    const verifier = b64url(crypto.randomBytes(48))
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest())
    const oauthState = random()
    const nonce = random()
    const server = http.createServer()
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const redirect = `http://127.0.0.1:${server.address().port}/auth/callback`
    const params = new URLSearchParams({
      client_id: savedClientId || REGISTRATION_CLIENT_ID,
      ...(savedClientId ? {} : { agent_name_hint: AGENT_NAME }),
      ext_agent_host_id: hostId,
      response_type: 'code',
      redirect_uri: redirect,
      scope: SCOPE,
      resource,
      state: oauthState,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: challenge,
    })
    let settle
    settled = new Promise((resolve) => { settle = resolve })
    const current = {
      loginId: random().slice(0, 16),
      mode: mode === 'add' ? 'add' : 'reconnect',
      phase: 'waiting_for_callback',
      authUrl: `${authorizeUrl}?${params}`,
      errorCode: '',
      errorMessage: '',
      server,
      settle,
      savedClientId,
      verifier,
      redirect,
      nonce,
      handled: false,
    }
    login = current
    current.timer = setTimeout(() => {
      if (login === current) finishLogin('failed', 'login_timed_out', 'The ChatGPT sign-in timed out. Start it again.')
    }, signInTimeoutMs)

    server.on('request', (req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      if (url.pathname !== '/auth/callback') {
        res.writeHead(404).end('Not found')
        return
      }
      if (current.handled) {
        res.writeHead(409).end('This sign-in already received its callback.')
        return
      }
      current.handled = true
      const fail = (code, message) => {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' }).end(callbackPage(false, message))
        if (login === current) finishLogin('failed', code, message)
      }
      if (url.searchParams.get('state') !== oauthState) {
        fail('state_mismatch', 'The sign-in response did not match this request. Start it again.')
        return
      }
      const error = url.searchParams.get('error')
      if (error) {
        const denied = error === 'access_denied'
        fail(denied ? 'consent_denied' : 'oauth_error', denied
          ? 'ChatGPT consent was cancelled or denied.'
          : `ChatGPT sign-in failed (${error}).`)
        return
      }
      const code = url.searchParams.get('code')
      if (!code) {
        fail('missing_code', 'ChatGPT sign-in returned no authorization code.')
        return
      }
      completeLogin(current, { code, clientIdFromCallback: url.searchParams.get('client_id') || '' })
        .then(() => {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(callbackPage(true))
          if (login === current) finishLogin('succeeded')
        })
        .catch((err) => {
          const code = err instanceof OpenAIPlanAuthError ? err.code : 'sign_in_failed'
          fail(code, err instanceof OpenAIPlanAuthError ? err.message : 'ChatGPT sign-in failed.')
        })
    })

    emit()
    let opened = false
    try {
      opened = (await openExternal(current.authUrl)) !== false
    } catch {
      opened = false
    }
    if (!opened && login === current && current.phase === 'waiting_for_callback') {
      current.errorCode = 'browser_open_failed'
      current.errorMessage = 'ADDOM could not open the browser. Copy the sign-in link instead.'
      emit()
    }
    return getState()
  }

  async function cancelLogin(loginId = '') {
    if (login && (!loginId || login.loginId === loginId)) {
      const current = login
      clearTimeout(current.timer)
      current.server?.close()
      current.server?.closeAllConnections?.()
      login = null
      emit()
      current.settle?.()
    }
    return getState()
  }

  async function refreshAccount(id) {
    const record = readAccount(id)
    if (!record?.refresh || !record.clientId) throw new OpenAIPlanAuthError('chatgpt_plan_sign_in_required', 'Sign in with ChatGPT again.')
    const result = await postForm({ grant_type: 'refresh_token', client_id: record.clientId, refresh_token: record.refresh, resource })
    if (!result.ok) {
      if (result.status === 400 || result.status === 401) {
        statusById.set(id, 'sign_in_required')
        emit()
        throw new OpenAIPlanAuthError('chatgpt_plan_sign_in_required', 'Your ChatGPT sign-in has ended. Sign in again in Settings.')
      }
      throw new OpenAIPlanAuthError('chatgpt_plan_refresh_failed', `ChatGPT could not renew the sign-in (${result.error || result.status}).`)
    }
    // Re-read under the refresh: a sign-in that finished meanwhile wins.
    const latest = readAccount(id)
    if (latest?.refresh !== record.refresh) return latest
    const next = accountRecord(result.tokens, record.clientId, record)
    await vault.setSecret(accountSecretId(id), next)
    return next
  }

  async function getAccessToken({ accountId = '' } = {}) {
    const state = readState()
    const id = accountId || state.activeAccountId
    const record = id && state.accounts.some((a) => a.id === id) ? readAccount(id) : null
    if (!record?.access || statusById.get(id) === 'sign_in_required') {
      throw new OpenAIPlanAuthError('chatgpt_plan_sign_in_required', 'Sign in with ChatGPT in Settings.')
    }
    const t = now()
    const due = record.expires - t <= REFRESH_MARGIN_MS
    const held = record.earliestRefreshAt > t && record.expires > t
    issuedTokens.add(record.access)
    if (!due || held) return { accountId: id, accessToken: record.access }
    if (!refreshes.has(id)) {
      refreshes.set(id, refreshAccount(id).finally(() => refreshes.delete(id)))
    }
    const next = await refreshes.get(id)
    issuedTokens.add(next.access)
    return { accountId: id, accessToken: next.access }
  }

  // Chats take a plan token like an API key, so every OpenAI surface reaches the plan route without
  // its own wiring. The Responses client then asks ownsAccessToken() and sends that request through
  // the plan fetch, which renews the token before use. Tokens replaced by a refresh stay recognised.
  const issuedTokens = new Set()
  function peekAccessToken() {
    const state = readState()
    const id = state.activeAccountId
    if (!id || statusById.get(id) === 'sign_in_required' || !state.accounts.some((a) => a.id === id)) return ''
    const access = String(readAccount(id)?.access || '')
    if (access) issuedTokens.add(access)
    return access
  }
  function ownsAccessToken(token = '') {
    const value = String(token || '')
    if (!value) return false
    if (issuedTokens.has(value)) return true
    return readState().accounts.some((a) => readAccount(a.id)?.access === value)
  }

  async function useAccount(accountId) {
    const state = readState()
    if (!state.accounts.some((a) => a.id === accountId)) throw new Error('Unknown ChatGPT account.')
    await writeState({ ...state, activeAccountId: accountId })
    emit()
    return getState()
  }

  async function signOut(accountId) {
    const state = readState()
    const id = accountId || state.activeAccountId
    await vault.deleteSecret(accountSecretId(id))
    statusById.delete(id)
    await writeState({
      ...state,
      accounts: state.accounts.filter((a) => a.id !== id),
      activeAccountId: state.activeAccountId === id ? '' : state.activeAccountId,
    })
    emit()
    return getState()
  }

  return {
    getState,
    startLogin,
    cancelLogin,
    whenLoginSettled: async () => {
      await settled
      return getState()
    },
    getAccessToken,
    peekAccessToken,
    ownsAccessToken,
    useAccount,
    signOut,
    hasActiveAccount: () => getState().accounts.some((a) => a.active && a.status === 'connected'),
    on: (name, listener) => events.on(name, listener),
    off: (name, listener) => events.off(name, listener),
  }
}

let singleton = null
export function getOpenAIPlanAuthService() {
  if (!singleton) singleton = createOpenAIPlanAuthService({ vault: defaultVault })
  return singleton
}
