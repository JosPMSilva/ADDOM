import test from 'node:test'
import assert from 'node:assert/strict'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { analyzeDeleteTargets } from '../../src/main/tools/command-tools-delete-targets.mjs'
import { buildRunCommandPolicySummary, evaluateRunCommandPolicyDecision } from '../../src/main/tools/command-tools-core.mjs'

const host = { platform: 'win32', projectRoot: 'C:/work/project', cwd: 'C:/work/project', homedir: 'C:/profiles/example', env: {}, tmpdir: 'C:/temp', userDataPath: '' }
const outside = 'C:/work/outside/file.txt'

for (const shell of ['cmd', 'powershell', 'auto']) {
  test(`cmd payload quotes preserve removal scope (${shell})`, () => {
    for (const prefix of ['cmd /c', 'cmd /k', 'cmd /s /c', 'cmd /d /c', 'cmd.exe /c']) {
      for (const verb of ['del', 'erase', 'move', 'ren']) {
        const command = `${prefix} ""${verb}" "${outside}" "renamed.txt""`
        const scope = analyzeDeleteTargets(command, { ...host, shell })
        assert.ok(scope.outsideTargets.length > 0, command)
      }
    }
    for (const attached of [`cmd /c""del" "${outside}""`, `cmd /k""move" "${outside}" moved.txt"`]) {
      assert.ok(analyzeDeleteTargets(attached, { ...host, shell }).outsideTargets.length > 0, attached)
    }
    for (const payload of [`" "del" "${outside}" "`, `"""del" "${outside}"""`, `""del" "${outside}"" & echo done`]) {
      assert.ok(analyzeDeleteTargets(`cmd /c ${payload}`, { ...host, shell }).outsideTargets.length > 0, payload)
    }
  })
  test(`cmd redirection and install payloads cannot bypass policy (${shell})`, () => {
    for (const payload of ['""echo" x > "../outside.txt""', '""type" nul > "../outside.txt""', '""attrib" +r "../outside.txt""', '""git" -C "../outside" clean -fdx"', '""npm" install -g example-package"']) {
      const policy = buildRunCommandPolicySummary(process.cwd(), { command: `cmd /c ${payload}`, shell })
      const decision = evaluateRunCommandPolicyDecision(policy)
      assert.ok(['require_elevation', 'deny'].includes(decision.decision), `${payload}: ${decision.decision}`)
    }
  })
}

test('quoted data mentioning cmd is not treated as an executable payload', () => {
  const scope = analyzeDeleteTargets(`Write-Output 'cmd /c ""del" "C:/work/outside/file.txt""'`, { ...host, shell: 'powershell' })
  assert.equal(scope.outsideTargets.length, 0)
})


test('quoted outside removal asks once in every permission mode', async () => {
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    for (const shell of ['cmd', 'powershell', 'auto']) {
      for (const verb of ['del', 'erase', 'move', 'ren']) {
        const toolInput = { command: `cmd /c ""${verb}" "${outside}" renamed.txt"`, shell }
        const projectFolder = process.cwd()
        const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode })
        const decision = resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, projectFolder, permissionMode, approvalPolicy: policy })
        assert.equal(decision.action, 'prompt', `${permissionMode} ${shell} ${verb}`)
        assert.equal(decision.confirmEachTime, true)
      }
    }
  }
})

test('quoted install scope flags retain the global-install guard', () => {
  for (const command of ['npm install "-g" example-package', 'cmd /c ""npm" install "--global" example-package"']) {
    const policy = buildRunCommandPolicySummary(process.cwd(), { command })
    assert.equal(evaluateRunCommandPolicyDecision(policy).decision, 'deny', command)
  }
})
