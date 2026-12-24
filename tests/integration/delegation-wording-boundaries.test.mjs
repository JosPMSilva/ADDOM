import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveDelegationRequest } from '../../src/main/moa/delegation-request-resolver.mjs'
import { resolveDelegationTurnContext } from '../../src/main/chat/delegation-turn-intent.mjs'
import { resolveAgentDefinition } from '../../src/main/moa/agent-definition-resolver.mjs'
import { lintToolCall } from '../../src/main/chat/tool-call-linter.mjs'
import { preflightDelegation } from '../../src/main/moa/moa-policy.mjs'
import { buildExecutionBriefPrompt } from '../../src/main/chat/execution-brief-prompt.mjs'

const requests = [
  'The Reviewer ran twice last time. Spin up one race hunter on DeepSeek. Test Designer is offline.',
  'Revê e corrige os bugs. Corre isto pelo OpenRouter.',
  'Lance un agent via OpenRouter. Le Reviewer a déjà travaillé deux fois.',
  'Revisa y corrige los errores; usa un agente.',
  'Prüfe und behebe die Fehler; nutze einen Agenten.',
  '检查并修复错误；使用一个代理。',
  '檢查並修復錯誤，使用一個代理。',
  'バグを確認して修正してください。エージェントを一つ使う。',
  '오류를 검토하고 수정하세요. 에이전트 하나를 사용하세요.',
  'Проверь и исправь ошибки. Используй одного агента.',
  'راجع الأخطاء وأصلحها. استخدم وكيلاً واحداً.',
  'Controlla e correggi gli errori; usa un agente.',
  'Controleer en herstel de fouten; gebruik één agent.',
  'Sprawdź i napraw błędy; użyj jednego agenta.',
  'Revise e corrija os erros; use um agente.',
  'Tinjau dan perbaiki kesalahannya; gunakan satu agen.',
  'Hataları incele ve düzelt; bir ajan kullan.',
  'Перевір і виправ помилки; використай одного агента.',
  'Kiểm tra và sửa lỗi; dùng một tác nhân.',
  'openroutr pls, reviewer twice b4, now just 1; revê puis fix',
  'Do not break anything, then run the Playwright tests.',
]
const roles = [{ id: 'reviewer', roleKey: 'reviewer', name: 'Reviewer', providerId: 'openai', model: 'fixture' },
  { id: 'test_designer', roleKey: 'test_designer', name: 'Test Designer', providerId: 'openai', model: 'fixture' }]
const catalog = { roles: roles.map(role => ({ key: role.roleKey, name: role.name, status: 'ready' })) }

test('user prose never replaces a structured ad-hoc definition or expands its count', () => {
  const task = { instruction: 'Inspect races.', agent_instructions: 'Cite evidence.', provider_id: 'deepseek', model_id: 'fixture' }
  for (const userRequest of requests) {
    const result = resolveDelegationRequest({ tasks: [task] }, { userRequest, moaRoles: roles, catalog })
    assert.equal(result.ok, true, userRequest)
    assert.equal(result.tasks.length, 1, userRequest)
    assert.equal(result.tasks[0].provider_id, 'deepseek', userRequest)
    assert.equal(result.tasks[0].agent_instructions, task.agent_instructions)
    assert.equal(result.tasks[0].agent_role_key, undefined)
  }
})

test('structured preset roles and counts survive unrelated mentions in every language', () => {
  for (const userRequest of requests) {
    const result = resolveDelegationRequest({ tasks: [{ instruction: 'Review.', role_key: 'reviewer', count: 2 }] },
      { userRequest, moaRoles: roles, catalog })
    assert.equal(result.ok, true)
    assert.deepEqual(result.tasks.map(task => task.role_key), ['reviewer', 'reviewer'])
    assert.equal(result.tasks.length, 2)
  }
})

test('turn wording supplies no mutation authority, role expansion or delegation requirement', () => {
  for (const userMessage of [...requests, 'Ask every configured role and fix all issues.', 'Use two agents.']) {
    assert.deepEqual(resolveDelegationTurnContext({ userMessage }), {
      orchestratorIntent: 'follow_original_request', delegationSelectionIntent: 'model_routed', requestedDelegation: false,
    }, userMessage)
  }
  assert.equal(resolveDelegationTurnContext({ turnOptions: { requiredAgentDelegation: { tasks: [{ instruction: 'Review.' }] } } }).requestedDelegation, true)
})

test('an explicit OpenRouter tool route works without phrase-based permission', () => {
  const routes = [{ provider_id: 'deepseek', model_id: 'deepseek-flash', name: 'DeepSeek V4.1 Flash', status: 'ready' },
    { provider_id: 'openrouter', model_id: 'deepseek/deepseek-v4.1-flash', status: 'ready' }]
  const result = resolveAgentDefinition({ routes, task: { provider_id: 'openrouter', model_id: routes[1].model_id } })
  assert.equal(result.error, null)
  assert.equal(result.role.providerId, 'openrouter')
})

test('Playwright wording never grants consent; lint is advisory before actual approval', () => {
  for (const userMessage of [...requests, 'Run the Playwright tests.', 'Corre os testes do Playwright.', 'Use Playwright CLI.']) {
      for (const command of ['npx playwright test', 'npx playwright screenshot https://example.com shot.png']) {
      assert.equal(lintToolCall({ toolName: 'run_command', toolInput: { command } }).decision, 'warn', userMessage)
    }
  }
})

test('mixed repeated presets survive preflight; caps and unavailable roles still reject', () => {
  const tasks = [{ instruction: 'Review races.', role_key: 'reviewer', count: 2 },
    { instruction: 'Design tests.', role_key: 'test_designer' }]
  const routes = [{ provider_id: 'openai', model_id: 'fixture', status: 'ready' }]
  for (const userRequest of requests) {
    const request = resolveDelegationRequest({ tasks }, { userRequest, moaRoles: roles, catalog })
    assert.equal(request.tasks.length, 3)
    const checked = preflightDelegation(request.tasks, roles, () => 'fixture-key', {}, () => ({ ready: true }), { routes })
    assert.equal(checked.ok, true, JSON.stringify(checked.errors))
    assert.deepEqual(checked.tasks.map(task => task.agent_role_key), ['reviewer', 'reviewer', 'test_designer'])
    const limited = resolveDelegationRequest({ tasks }, { userRequest, moaRoles: roles, catalog, moaPolicy: { maxTasksPerDelegation: 2 } })
    assert.equal(limited.errors[0].code, 'max_tasks_exceeded')
    const missing = preflightDelegation(request.tasks, roles.slice(0, 1), () => 'fixture-key', {}, () => ({ ready: true }), { routes })
    assert.equal(missing.ok, false)
    assert.equal(missing.errors[0].code, 'role_not_found')
    assert.equal(resolveDelegationRequest({ tasks: [] }, { userRequest, moaRoles: roles, catalog }).errors[0].code, 'no_tasks')
  }
})

test('disabled delegation is described consistently without inferring a request from English', () => {
  const prompt = buildExecutionBriefPrompt({ delegationAvailable: false, activeTools: { read_file: {} } })
  assert.match(prompt, /delegation is unavailable this turn/)
  assert.match(prompt, /requests agents in any language/)
  assert.match(prompt, /do not silently substitute/)
})
