import '../helpers/network-guard.mjs'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-unpriced-child-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'data')
const { DELEGATION_APPROVAL_TOOL, delegationCostDecline, delegationDispatchAuth, delegationUnpricedRoutes, guardUnpricedChildRoutes } = await import('../../src/main/chat/delegation-approval.mjs')
after(() => fs.rmSync(fixture, { recursive: true, force: true }))

const capped = { limits: { maxCostUsd: 5 } }
const cloudRoute = { role: { providerId: 'ollama', model: 'mystery:cloud' }, agentRuntime: {} }
const resolverFor = route => async () => route
const request = { parentRole: { name: 'Planner' }, owner: { abortSignal: null } }

test('a spawned child on an unpriced route asks through the parent turn, and Allow runs it', async () => {
  const asked = []
  const guard = guardUnpricedChildRoutes(resolverFor(cloudRoute), { agentSettings: capped,
    requestHelperToolApproval: async input => { asked.push(input); return { decision: 'approved' } } })
  assert.equal(await guard(request), cloudRoute)
  assert.equal(asked.length, 1)
  assert.equal(asked[0].toolName, DELEGATION_APPROVAL_TOOL)
  assert.equal(asked[0].agentRole, 'Planner')
  assert.deepEqual(asked[0].toolInput.routes, ['ollama/mystery:cloud'])
  // Allowed once for this delegation: a later child on the same route is not asked again.
  assert.equal(await guard(request), cloudRoute)
  assert.equal(asked.length, 1)
})

test('concurrent children on one unpriced route share one card', async () => {
  let asked = 0
  let answer
  const guard = guardUnpricedChildRoutes(resolverFor(cloudRoute), { agentSettings: capped,
    requestHelperToolApproval: () => { asked++; return new Promise(resolve => { answer = resolve }) } })
  const spawns = [guard(request), guard(request)]
  await new Promise(resolve => setImmediate(resolve))
  answer({ decision: 'approved' })
  assert.deepEqual(await Promise.all(spawns), [cloudRoute, cloudRoute])
  assert.equal(asked, 1)
})

test('Deny refuses the child naming the route, and the same route is not asked twice', async () => {
  let asked = 0
  const guard = guardUnpricedChildRoutes(resolverFor(cloudRoute), { agentSettings: capped,
    requestHelperToolApproval: async () => { asked++; return { decision: 'denied', denyReason: 'user_denied' } } })
  for (let i = 0; i < 2; i++) {
    const refused = await guard(request)
    assert.equal(refused.error.code, 'delegation_cost_unpriced')
    assert.match(refused.error.message, /^No child started: the route ollama\/mystery:cloud has no known price/)
    assert.match(refused.error.message, /chose not to run it without a cost limit/)
  }
  assert.equal(asked, 1)
})

test('with no way to ask, a spawned child on an unpriced route is refused, not run', async () => {
  const refused = await guardUnpricedChildRoutes(resolverFor(cloudRoute), { agentSettings: capped })(request)
  assert.equal(refused.error.deny_reason, 'approval_unavailable')
  assert.match(refused.error.message, /not their choice/)
})

test('routes allowed at the start, priced, local or uncapped routes start children without a card', async () => {
  const ask = async () => { throw new Error('no card expected') }
  assert.equal(await guardUnpricedChildRoutes(resolverFor(cloudRoute), { agentSettings: capped, approvedRoutes: ['ollama/mystery:cloud'], requestHelperToolApproval: ask })(request), cloudRoute)
  for (const role of [{ providerId: 'anthropic', model: 'claude-sonnet-4-5' }, { providerId: 'ollama', model: 'llama3.1' }, { providerId: 'lmstudio', model: 'anything' }]) {
    const route = { role, agentRuntime: {} }
    assert.equal(await guardUnpricedChildRoutes(resolverFor(route), { agentSettings: capped, requestHelperToolApproval: ask })(request), route, role.model)
  }
  assert.equal(await guardUnpricedChildRoutes(resolverFor(cloudRoute), { agentSettings: { limits: { maxCostUsd: 0 } }, requestHelperToolApproval: ask })(request), cloudRoute)
  const failed = { error: { code: 'agent_route_unavailable', message: 'x' } }
  assert.equal(await guardUnpricedChildRoutes(resolverFor(failed), { agentSettings: capped, requestHelperToolApproval: ask })(request), failed)
})

test('admission prices with the dispatch auth, not a role field nothing sets', () => {
  const descriptors = [{ providerId: 'openai', model: 'unlisted-model', role: { authMethod: 'chatgpt_plan' } }]
  assert.deepEqual(delegationUnpricedRoutes({ agentSettings: capped, descriptors }), ['openai/unlisted-model'])
  assert.deepEqual(delegationUnpricedRoutes({ agentSettings: capped, descriptors, resolveAuthMethod: () => 'chatgpt_plan' }), [])
  const auth = delegationDispatchAuth({ getApiKey: () => 'sk-test' })
  assert.equal(auth({ providerId: 'anthropic', model: 'claude-sonnet-4-5' }), 'api_key')
  assert.equal(auth({ providerId: 'ollama', model: 'llama3.1' }), 'local')
})

test('cloud-tagged Ollama models are unpriced in every spelling, local ones are not, and routes are listed once', () => {
  const descriptors = ['mystery:cloud', 'gpt-oss:120b-cloud', 'Cloud:x', 'MODEL-CLOUD', 'llama3.1', 'cloudy', 'mystery:cloud']
    .map(model => ({ providerId: 'ollama', model }))
  assert.deepEqual(delegationUnpricedRoutes({ agentSettings: capped, descriptors: [...descriptors, { providerId: 'lmstudio', model: 'm-cloud' }] }),
    ['ollama/mystery:cloud', 'ollama/gpt-oss:120b-cloud', 'ollama/Cloud:x', 'ollama/MODEL-CLOUD'])
})

test('the refusal speaks of several routes in the plural', () => {
  const several = delegationCostDecline('user_denied', ['ollama/a:cloud', 'ollama/b:cloud'])
  assert.match(several.message, /the routes ollama\/a:cloud, ollama\/b:cloud have no known price, so the cost limit cannot apply to them\. The user chose not to run them/)
  assert.match(delegationCostDecline('timeout', ['ollama/a:cloud']).message, /the route ollama\/a:cloud has no known price, so the cost limit cannot apply to it\. The question was not answered\./)
})

test('a cloud tag is found as a prefix, a suffix or a middle segment in any case, and only as a whole segment', () => {
  const models = ['cloud:gpt-oss', 'CLOUD:Big', 'qwen3-coder-cloud', 'qwen3-coder_CLOUD', 'x:cloud-v2', 'a_cloud_b']
  assert.deepEqual(delegationUnpricedRoutes({ agentSettings: capped, descriptors: models.map(model => ({ providerId: 'ollama', model })) }),
    models.map(model => `ollama/${model}`))
  const local = ['cloudflare-7b', 'mycloud', 'cloudy:8b', 'llama3.1:8b', '']
  assert.deepEqual(delegationUnpricedRoutes({ agentSettings: capped, descriptors: local.map(model => ({ providerId: 'Ollama', model })) }), [])
})

test('an LM Studio route is local in every model spelling, even one that looks cloud-tagged', () => {
  const descriptors = ['cloud:x', 'big-cloud', 'plain'].flatMap(model => [{ providerId: 'lmstudio', model }, { providerId: 'LMStudio', model }])
  assert.deepEqual(delegationUnpricedRoutes({ agentSettings: capped, descriptors }), [])
})

test('the same route named twice, with stray spaces or on several agents, becomes one entry in its first position', () => {
  const descriptors = [
    { providerId: 'ollama', model: 'a:cloud' }, { providerId: ' ollama ', model: ' a:cloud ' },
    { providerId: 'ollama', model: 'b:cloud' }, { providerId: 'ollama', model: 'a:cloud' }, { providerId: 'ollama', model: 'b:cloud' },
    { providerId: '', model: 'c:cloud' }, { providerId: 'ollama', model: '' }, null,
  ]
  assert.deepEqual(delegationUnpricedRoutes({ agentSettings: capped, descriptors }), ['ollama/a:cloud', 'ollama/b:cloud'])
  assert.deepEqual(delegationUnpricedRoutes({ agentSettings: capped, descriptors: 'not a list' }), [])
})

test('the refusal tells apart a card ADDOM could not ask from one the turn ended before an answer', () => {
  const unavailable = delegationCostDecline('approval_unavailable', ['ollama/a:cloud'])
  assert.equal(unavailable.denyReason, 'approval_unavailable')
  assert.equal(unavailable.isError, true)
  assert.match(unavailable.message, /could not ask the user, so this was not their choice/)
  assert.doesNotMatch(unavailable.message, /not answered/)

  const ended = delegationCostDecline('turn_ended', ['ollama/a:cloud'])
  assert.equal(ended.denyReason, 'turn_ended')
  assert.equal(ended.isError, true)
  assert.match(ended.message, /The question was not answered\./)
  assert.doesNotMatch(ended.message, /not their choice|chose not to/)

  // Only a real Deny is the user's choice and not an error.
  const denied = delegationCostDecline('user_denied', ['ollama/a:cloud'])
  assert.equal(denied.isError, false)
  assert.equal(delegationCostDecline('', ['ollama/a:cloud']).denyReason, 'user_denied')
})

test('a child whose card could not be shown or ended with the turn is refused with that reason, and the route is asked again later', async () => {
  for (const [reason, pattern] of [['turn_ended', /was not answered/], ['approval_unavailable', /not their choice/]]) {
    let asked = 0
    const guard = guardUnpricedChildRoutes(resolverFor(cloudRoute), { agentSettings: capped,
      requestHelperToolApproval: async () => { asked++; return { decision: 'denied', denyReason: reason } } })
    for (let i = 0; i < 2; i++) {
      const refused = await guard(request)
      assert.equal(refused.error.deny_reason, reason)
      assert.match(refused.error.message, pattern, reason)
    }
    // Neither is the user's Deny, so neither is remembered as one.
    assert.equal(asked, 2, reason)
  }
  const thrown = await guardUnpricedChildRoutes(resolverFor(cloudRoute), { agentSettings: capped,
    requestHelperToolApproval: async () => { throw new Error('no window') } })(request)
  assert.equal(thrown.error.deny_reason, 'approval_unavailable')
})

test('a route allowed at the start is not asked again, while another cloud route on the same provider is', async () => {
  const routes = []
  const ask = async input => { routes.push(...input.toolInput.routes); return { decision: 'approved' } }
  const spawn = model => guardUnpricedChildRoutes(async () => ({ role: { providerId: 'ollama', model }, agentRuntime: {} }),
    { agentSettings: capped, approvedRoutes: ['ollama/a:cloud'], requestHelperToolApproval: ask })(request)
  await spawn('a:cloud')
  assert.deepEqual(routes, [])
  await spawn('b-cloud')
  assert.deepEqual(routes, ['ollama/b-cloud'])
})
