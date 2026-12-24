import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { detectPackageRunnerDownload } from '../../src/main/tools/command-tools-package-runner.mjs'
import { buildRunCommandPolicySummary } from '../../src/main/tools/command-tools-core.mjs'
import { isProjectScopedRunCommandPolicy } from '../../src/main/chat/approval-grants.mjs'
import { getRunCommandPolicyView } from '../../src/renderer/components/tool-approval-policy-view.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'

function makeProject(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-pkg-runner-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'backend'), { recursive: true })
  return root
}

test('package runners are downloads unless the package is installed in the project', (t) => {
  const root = makeProject(t)
  const opts = { projectRoot: root, resolvedCwd: root }
  assert.deepEqual(detectPackageRunnerDownload('npx prettier --version', opts), { runner: 'npx', packageName: 'prettier' })
  assert.deepEqual(detectPackageRunnerDownload('npx --yes -p @scope/tool@2 tool run', opts), { runner: 'npx', packageName: '@scope/tool@2' })
  assert.deepEqual(detectPackageRunnerDownload('npm exec -- eslint .', opts), { runner: 'npm exec', packageName: 'eslint' })
  assert.equal(detectPackageRunnerDownload('npx --no-install prettier --check .', opts), null)
  assert.equal(detectPackageRunnerDownload('node backend/server.js', opts), null)
  assert.equal(detectPackageRunnerDownload('npm test', opts), null)

  fs.mkdirSync(path.join(root, 'node_modules', '.bin'), { recursive: true })
  fs.writeFileSync(path.join(root, 'node_modules', '.bin', 'prettier.cmd'), '')
  assert.equal(detectPackageRunnerDownload('npx prettier --version', opts), null)
  assert.equal(detectPackageRunnerDownload('npx prettier --version', { projectRoot: root, resolvedCwd: path.join(root, 'backend') }), null)
  // dlx always fetches a temporary copy, installed or not.
  assert.deepEqual(detectPackageRunnerDownload('pnpm dlx prettier --version', opts), { runner: 'pnpm dlx', packageName: 'prettier' })
})

test('a package download is network use: no remembered grant and the card says what it downloads', (t) => {
  const root = makeProject(t)
  const policy = buildRunCommandPolicySummary(root, { command: 'npx prettier --version', cwd: '.' })
  assert.equal(policy.networkIntent, 'registry_only')
  assert.deepEqual(policy.packageRunner, { runner: 'npx', packageName: 'prettier' })
  assert.ok(policy.riskSignals.includes('package_runner_download'))
  assert.equal(isProjectScopedRunCommandPolicy({ ...policy, policyDecision: 'allow' }), false)

  const view = getRunCommandPolicyView({ toolName: 'run_command', policy })
  assert.equal(view.warnings[0], 'May download and run prettier from the package registry; it is not installed in this project.')

  const local = buildRunCommandPolicySummary(root, { command: 'node --version', cwd: '.' })
  assert.equal(local.networkIntent, 'none')
  assert.equal(local.packageRunner, null)
})

function installLocalBin(root, name) {
  fs.mkdirSync(path.join(root, 'node_modules', '.bin'), { recursive: true })
  fs.writeFileSync(path.join(root, 'node_modules', '.bin', `${name}.cmd`), '')
}

test('a local binary does not prove a requested package version is installed', (t) => {
  const root = makeProject(t)
  installLocalBin(root, 'prettier')
  assert.deepEqual(detectPackageRunnerDownload('npx prettier@3 --version', { projectRoot: root }), {
    runner: 'npx', packageName: 'prettier@3',
  })
})

test('local runner exemptions require a real file resolving within the project', (t) => {
  const root = makeProject(t)
  const external = makeProject(t)
  fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true })
  fs.writeFileSync(path.join(external, 'sample.cmd'), '')
  fs.symlinkSync(external, path.join(root, 'node_modules', '.bin'), 'junction')
  assert.equal(detectPackageRunnerDownload('npx sample', { projectRoot: root })?.packageName, 'sample')
  assert.equal(detectPackageRunnerDownload('npx sample', { projectRoot: root, resolvedCwd: external })?.packageName, 'sample')
})

test('every explicitly requested package is checked before exempting a local runner', (t) => {
  const root = makeProject(t)
  installLocalBin(root, 'prettier')
  for (const command of [
    'npx -p prettier -p typescript tsc --version',
    'npm exec --package=prettier --package=typescript -- tsc --version',
  ]) {
    assert.equal(detectPackageRunnerDownload(command, { projectRoot: root })?.packageName, 'typescript')
  }
})

test('a later shell segment is still a package download, including after an offline runner', (t) => {
  const root = makeProject(t)
  for (const command of [
    'echo ready && npx --yes absent-tool',
    'echo ready; pnpm dlx absent-tool',
    'echo ready | bunx absent-tool',
    'npx --no-install prettier --version && npx --yes absent-tool',
  ]) {
    assert.equal(detectPackageRunnerDownload(command, { projectRoot: root })?.packageName, 'absent-tool')
  }
  // Application arguments are not runner flags and cannot suppress network classification.
  assert.equal(detectPackageRunnerDownload('npx absent-tool -- --offline', { projectRoot: root })?.packageName, 'absent-tool')
  assert.equal(detectPackageRunnerDownload('echo "ready; npx absent-tool"', { projectRoot: root }), null)
})

test('network Deny blocks versioned, multiple-package and later-segment runners for the turn', (t) => {
  const root = makeProject(t)
  installLocalBin(root, 'prettier')
  for (const command of [
    'npx prettier@3 --version',
    'npx -p prettier -p typescript tsc --version',
    'echo ready && npx --yes absent-tool',
  ]) {
    const input = { command, cwd: '.' }
    const policy = buildRunCommandPolicySummary(root, input)
    assert.equal(policy.networkIntent, 'registry_only', command)
    for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
      const decision = resolveToolApprovalPromptDecision({
        toolName: 'run_command', projectFolder: root, toolInput: input,
        approvalPolicy: policy, permissionMode,
        networkApprovalState: { networkDeniedForTurn: true },
      })
      assert.equal(decision.action, 'deny', `${permissionMode}: ${command}`)
      assert.equal(decision.denyReason, 'network_denied_for_turn')
    }
  }
})

test('--offline still runs a package the project lacks, from the cache: warning and no remembered grant', (t) => {
  const root = makeProject(t)
  for (const command of ['npm exec --offline --yes -- cowsay hi', 'npx --offline cowsay hi']) {
    const policy = buildRunCommandPolicySummary(root, { command, cwd: '.' })
    assert.equal(policy.packageRunner?.fromCache, true, command)
    assert.equal(policy.networkIntent, 'none', command)
    assert.ok(policy.riskSignals.includes('package_runner_cached'), command)
    assert.equal(isProjectScopedRunCommandPolicy({ ...policy, policyDecision: 'allow' }), false, command)
    const view = getRunCommandPolicyView({ toolName: 'run_command', policy })
    assert.ok(view.warnings.includes('Runs cowsay from the package cache; it is not installed in this project.'), command)
  }
  // --prefer-offline can still reach the registry, so it stays a download.
  assert.equal(buildRunCommandPolicySummary(root, { command: 'npx --prefer-offline cowsay hi', cwd: '.' }).networkIntent, 'registry_only')
  // An installed binary is the project's own code.
  installLocalBin(root, 'cowsay')
  assert.equal(detectPackageRunnerDownload('npm exec --offline -- cowsay hi', { projectRoot: root }), null)
})
