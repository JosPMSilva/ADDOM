import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-openai-plan-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const vault = await import('../../src/main/vault.mjs')
const { createOpenAIPlanAuthService } = await import('../../src/main/openai-plan/openai-plan-auth-service.mjs')

const SHARING_SCOPE = 'chatgpt.tokens.use.direct'
const FULL_SCOPE = `openid profile email offline_access resource.invoke ${SHARING_SCOPE}`

function mockSafeStorage() {
  return {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (raw = '') => Buffer.from(`enc:${raw}`, 'utf8'),
    decryptStringAsync: async (buffer) => ({ result: Buffer.from(buffer).toString('utf8').slice(4), shouldReEncrypt: false }),
  }
}

const b64url = (value) => Buffer.from(value).toString('base64url')

// A fake auth.openai.com: authorize redirect, token endpoint (code and refresh grants) and JWKS.
async function startFakeAuthServer() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }
  const fake = {
    behavior: {},
    authorizeRequests: [],
    tokenRequests: [],
    codes: new Map(),
    refreshTokens: new Map(),
    issued: 0,
    sub: 'user-alpha',
    email: 'alpha@example.com',
  }
  const signIdToken = (claims) => {
    const header = b64url(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' }))
    const payload = b64url(JSON.stringify(claims))
    const signature = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url')
    return `${header}.${payload}.${signature}`
  }
  const issueTokens = ({ clientId, nonce, sub, email, scope }) => {
    fake.issued += 1
    const refresh = `refresh-${fake.issued}`
    fake.refreshTokens.set(refresh, { clientId, sub, email })
    return {
      access_token: `access-${fake.issued}`,
      refresh_token: refresh,
      expires_in: fake.behavior.expiresIn ?? 3600,
      scope,
      token_type: 'Bearer',
      ...(fake.behavior.earliestRefreshAt ? { earliest_refresh_at: fake.behavior.earliestRefreshAt } : {}),
      id_token: signIdToken({
        iss: fake.issuer,
        aud: clientId,
        sub,
        email,
        nonce: fake.behavior.badNonce ? 'not-the-nonce' : nonce,
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    }
  }
  const readBody = (req) => new Promise((resolve) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => resolve(new URLSearchParams(body)))
  })
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, fake.issuer)
    if (url.pathname === '/.well-known/jwks.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ keys: [jwk] }))
      return
    }
    if (url.pathname === '/api/accounts/authorize') {
      const params = Object.fromEntries(url.searchParams)
      fake.authorizeRequests.push(params)
      const target = new URL(params.redirect_uri)
      if (fake.behavior.deny) {
        target.searchParams.set('error', 'access_denied')
        target.searchParams.set('state', params.state)
      } else {
        const issuedClient = params.client_id === 'dynamic_agent_client' ? `oaiapp_${fake.authorizeRequests.length}` : params.client_id
        const code = `code-${fake.authorizeRequests.length}`
        fake.codes.set(code, { ...params, issuedClient })
        target.searchParams.set('code', code)
        target.searchParams.set('state', fake.behavior.wrongState ? 'wrong-state' : params.state)
        target.searchParams.set('client_id', fake.behavior.otherClient ? 'oaiapp_other' : issuedClient)
      }
      res.writeHead(302, { Location: target.toString() }).end()
      return
    }
    if (url.pathname === '/api/accounts/oauth/token' && req.method === 'POST') {
      const form = await readBody(req)
      const params = Object.fromEntries(form)
      fake.tokenRequests.push(params)
      if (fake.behavior.tokenDelayMs) await new Promise((resolve) => setTimeout(resolve, fake.behavior.tokenDelayMs))
      if (params.grant_type === 'authorization_code') {
        const entry = fake.codes.get(params.code)
        const challenge = crypto.createHash('sha256').update(params.code_verifier || '').digest('base64url')
        if (!entry || entry.code_challenge !== challenge || entry.issuedClient !== params.client_id || params.resource !== 'https://api.openai.com/v1') {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'invalid_grant' }))
          return
        }
        const scope = fake.behavior.noSharing ? FULL_SCOPE.replace(` ${SHARING_SCOPE}`, '') : FULL_SCOPE
        res.writeHead(200, { 'Content-Type': 'application/json' })
          .end(JSON.stringify(issueTokens({ clientId: params.client_id, nonce: entry.nonce, sub: fake.sub, email: fake.email, scope })))
        return
      }
      if (params.grant_type === 'refresh_token') {
        const entry = fake.refreshTokens.get(params.refresh_token)
        if (fake.behavior.refreshInvalid || !entry || entry.clientId !== params.client_id) {
          res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'invalid_grant', error_description: 'refresh token is invalid' }))
          return
        }
        fake.refreshTokens.delete(params.refresh_token)
        res.writeHead(200, { 'Content-Type': 'application/json' })
          .end(JSON.stringify(issueTokens({ clientId: entry.clientId, nonce: undefined, sub: entry.sub, email: entry.email, scope: FULL_SCOPE })))
        return
      }
    }
    res.writeHead(404).end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  fake.issuer = `http://127.0.0.1:${server.address().port}`
  fake.close = () => new Promise((resolve) => server.close(resolve))
  return fake
}

// The "browser": follows the authorize redirect to the service's loopback callback.
function browser(fake) {
  return async (authUrl) => {
    fake.lastOpened = authUrl
    if (fake.behavior.browserNeverReturns) return true
    const first = await fetch(authUrl, { redirect: 'manual' })
    const location = first.headers.get('location')
    await fetch(location)
    return true
  }
}

async function freshService(fake, overrides = {}) {
  vault.__resetVaultStateForTests()
  vault.__setSafeStorageForTests(mockSafeStorage())
  fs.rmSync(path.join(userDataPath, 'vault.json'), { force: true })
  await vault.unlockVault()
  fake.behavior = {}
  return createOpenAIPlanAuthService({
    issuer: fake.issuer,
    openExternal: browser(fake),
    vault,
    signInTimeoutMs: 2_000,
    ...overrides,
  })
}

async function signIn(service, mode = 'reconnect') {
  await service.startLogin({ mode })
  return service.whenLoginSettled()
}

const fake = await startFakeAuthServer()
test.after(async () => {
  await fake.close()
  fs.rmSync(userDataPath, { recursive: true, force: true })
})

test('first sign-in registers a client, stores the account and never exposes tokens', async () => {
  const service = await freshService(fake)
  const state = await signIn(service)

  const authorize = fake.authorizeRequests.at(-1)
  assert.equal(authorize.client_id, 'dynamic_agent_client')
  assert.equal(authorize.agent_name_hint, 'ADDOM')
  assert.match(authorize.ext_agent_host_id, /^urn:uuid:[0-9a-f-]{36}$/)
  assert.equal(authorize.scope, FULL_SCOPE)
  assert.equal(authorize.resource, 'https://api.openai.com/v1')
  assert.equal(authorize.code_challenge_method, 'S256')
  assert.match(authorize.redirect_uri, /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/)

  assert.equal(state.activeLogin, null)
  assert.equal(state.accounts.length, 1)
  assert.deepEqual(
    { email: state.accounts[0].email, active: state.accounts[0].active, status: state.accounts[0].status },
    { email: 'alpha@example.com', active: true, status: 'connected' },
  )
  assert.doesNotMatch(JSON.stringify(state), /access-|refresh-|oaiapp_|user-alpha/)

  const token = await service.getAccessToken()
  assert.equal(token.accessToken, 'access-1')
})

test('reconnect reuses the saved client id and host id without a name hint', async () => {
  const service = await freshService(fake)
  await signIn(service)
  const first = fake.authorizeRequests.at(-1)
  await signIn(service)
  const second = fake.authorizeRequests.at(-1)
  assert.match(second.client_id, /^oaiapp_/)
  assert.equal(second.agent_name_hint, undefined)
  assert.equal(second.ext_agent_host_id, first.ext_agent_host_id)
  assert.equal(service.getState().accounts.length, 1)
})

for (const [name, behavior, code] of [
  ['a sign-in without the plan-usage scope', { noSharing: true }, 'scope_denied'],
  ['an ID token with the wrong nonce', { badNonce: true }, 'id_token_invalid'],
  ['denied consent', { deny: true }, 'consent_denied'],
  ['a callback with the wrong state', { wrongState: true }, 'state_mismatch'],
]) {
  test(`${name} fails with ${code} and stores nothing`, async () => {
    const service = await freshService(fake)
    fake.behavior = behavior
    const state = await signIn(service)
    assert.equal(state.activeLogin?.phase, 'failed')
    assert.equal(state.activeLogin?.errorCode, code)
    assert.equal(state.accounts.length, 0)
    await assert.rejects(service.getAccessToken(), { code: 'chatgpt_plan_sign_in_required' })
  })
}

test('a reconnect callback naming another client fails with client_mismatch and keeps the account', async () => {
  const service = await freshService(fake)
  await signIn(service)
  fake.behavior = { otherClient: true }
  const state = await signIn(service)
  assert.equal(state.activeLogin?.errorCode, 'client_mismatch')
  assert.equal(state.accounts.length, 1)
  assert.match((await service.getAccessToken()).accessToken, /^access-\d+$/)
})

test('cancel closes a pending sign-in', async () => {
  const service = await freshService(fake)
  fake.behavior = { browserNeverReturns: true }
  const started = await service.startLogin({ mode: 'reconnect' })
  assert.equal(started.activeLogin?.phase, 'waiting_for_callback')
  assert.match(started.activeLogin?.authUrl, /\/api\/accounts\/authorize\?/)
  const cancelled = await service.cancelLogin(started.activeLogin.loginId)
  assert.equal(cancelled.activeLogin, null)
  const port = new URL(new URL(fake.lastOpened).searchParams.get('redirect_uri')).port
  await assert.rejects(fetch(`http://127.0.0.1:${port}/auth/callback`))
})

test('a token near expiry is refreshed once, rotated and stored together', async () => {
  let now = Date.now()
  const service = await freshService(fake, { now: () => now })
  await signIn(service)
  const firstIssued = fake.issued
  const refreshesBefore = fake.tokenRequests.filter((r) => r.grant_type === 'refresh_token').length
  now += 3600_000 - 60_000 // one minute before expiry
  const [a, b] = await Promise.all([service.getAccessToken(), service.getAccessToken()])
  assert.equal(a.accessToken, `access-${firstIssued + 1}`)
  assert.equal(b.accessToken, a.accessToken)
  assert.equal(fake.tokenRequests.filter((r) => r.grant_type === 'refresh_token').length, refreshesBefore + 1)
  const account = service.getState().accounts[0]
  const record = vault.getSecretJson(`openai-plan:account:${account.id}`)
  assert.equal(record.access, a.accessToken)
  assert.equal(record.refresh, `refresh-${firstIssued + 1}`)
  assert.equal((await service.getAccessToken()).accessToken, a.accessToken)
})

test('earliest_refresh_at holds a refresh while the token is still valid', async () => {
  let now = Date.now()
  const service = await freshService(fake, { now: () => now })
  fake.behavior = { earliestRefreshAt: Math.floor((now + 3600_000) / 1000) }
  await signIn(service)
  fake.behavior = {}
  const refreshesBefore = fake.tokenRequests.filter((r) => r.grant_type === 'refresh_token').length
  now += 3600_000 - 60_000
  const token = await service.getAccessToken()
  assert.equal(token.accessToken, `access-${fake.issued}`)
  assert.equal(fake.tokenRequests.filter((r) => r.grant_type === 'refresh_token').length, refreshesBefore)
})

test('invalid_grant on refresh means sign in again', async () => {
  let now = Date.now()
  const service = await freshService(fake, { now: () => now })
  await signIn(service)
  fake.behavior = { refreshInvalid: true }
  now += 3600_000
  await assert.rejects(service.getAccessToken(), { code: 'chatgpt_plan_sign_in_required' })
  assert.equal(service.getState().accounts[0].status, 'sign_in_required')
})

test('accounts switch only when the user chooses, and signing out never picks another', async () => {
  const service = await freshService(fake)
  await signIn(service)
  fake.sub = 'user-beta'
  fake.email = 'beta@example.com'
  try {
    const added = await signIn(service, 'add')
    assert.equal(fake.authorizeRequests.at(-1).client_id, 'dynamic_agent_client')
    assert.deepEqual(added.accounts.map((a) => [a.email, a.active]), [['alpha@example.com', false], ['beta@example.com', true]])

    const alpha = added.accounts.find((a) => a.email === 'alpha@example.com')
    const switched = await service.useAccount(alpha.id)
    assert.deepEqual(switched.accounts.map((a) => a.active), [true, false])

    const signedOut = await service.signOut(alpha.id)
    assert.deepEqual(signedOut.accounts.map((a) => [a.email, a.active]), [['beta@example.com', false]])
    await assert.rejects(service.getAccessToken(), { code: 'chatgpt_plan_sign_in_required' })
  } finally {
    fake.sub = 'user-alpha'
    fake.email = 'alpha@example.com'
  }
})
