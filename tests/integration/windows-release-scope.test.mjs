import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { resolveReleasePackageMatrix } from '../../scripts/release-package-matrix.mjs'
import { assertWindowsReleaseAssetNames, checkWindowsReleaseAssetDirectory } from '../../scripts/check-release-assets.mjs'

const version = '0.3.0-beta'
const installer = `ADDOM-Setup-${version}.exe`
const assets = [installer, `${installer}.blockmap`, 'latest.yml']

test('release packaging defaults to Windows and retains explicit development targets', () => {
  const released = resolveReleasePackageMatrix()
  assert.deepEqual(released.include.map((entry) => entry.target), ['--win'])
  assert.equal(released.include[0].update_provider, 'github')
  const development = resolveReleasePackageMatrix('true')
  assert.deepEqual(development.include.map((entry) => [entry.os, entry.arch]), [
    ['windows-latest', '--x64'], ['ubuntu-latest', '--x64'],
    ['macos-15-intel', '--x64'], ['macos-15', '--arm64'],
  ])
  for (const entry of development.include.slice(1)) {
    assert.match(entry.artifact_name, /^ADDOM-Development-/)
    assert.equal(entry.update_provider, undefined)
  }
  assert.deepEqual(resolveReleasePackageMatrix('false'), released)
  assert.throws(() => resolveReleasePackageMatrix('yes'), /Invalid development/)
})

test('matrix CLI writes a usable GitHub output with Windows as the default', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-release-matrix-'))
  try {
    const output = path.join(directory, 'output')
    execFileSync(process.execPath, ['scripts/release-package-matrix.mjs'], {
      env: { ...process.env, GITHUB_OUTPUT: output, DEVELOPMENT_PLATFORMS: '' },
    })
    const matrix = JSON.parse(fs.readFileSync(output, 'utf8').trim().slice('matrix='.length))
    assert.deepEqual(matrix, resolveReleasePackageMatrix())
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('Windows release guard accepts the installer, blockmap and update metadata', () => {
  assert.doesNotThrow(() => assertWindowsReleaseAssetNames(assets, version))
  assert.throws(() => assertWindowsReleaseAssetNames([], version), /installer/)
  assert.throws(() => assertWindowsReleaseAssetNames([installer], version), /latest.yml/)
  assert.throws(() => assertWindowsReleaseAssetNames(assets, ''), /version/)
})

test('Windows release guard rejects mixed platforms, stale versions and unexpected files', () => {
  for (const extra of [
    `ADDOM-${version}-mac-arm64.dmg`, `ADDOM-${version}-mac-x64.zip`,
    `ADDOM-${version}-linux-x64.AppImage`, `ADDOM-${version}-linux-x64.deb`,
    'latest-mac.yml', 'latest-linux.yml', 'ADDOM-Setup-0.2.0-beta.exe',
    'arbitrary.exe', 'payload.zip', 'latest.yml/elsewhere',
  ]) {
    assert.throws(() => assertWindowsReleaseAssetNames([...assets, extra], version), /Unexpected/)
  }
})

test('release workflow selects the tested policy, guards before upload, and keeps CI portable', () => {
  const workflow = fs.readFileSync('.github/workflows/package-release-artifacts.yml', 'utf8')
  assert.match(workflow, /development_platforms:[\s\S]*type: boolean[\s\S]*default: false/)
  assert.match(workflow, /node scripts\/release-package-matrix.mjs/)
  assert.match(workflow, /matrix: \$\{\{ fromJSON\(needs\.select-platforms\.outputs\.matrix\) \}\}/)
  const guardIndex = workflow.indexOf('node scripts/check-release-assets.mjs')
  assert.ok(guardIndex > 0 && guardIndex < workflow.indexOf('uses: actions/upload-artifact'))
  assert.match(workflow, /if: matrix\.target == '--win'/)
  assert.match(workflow, /--publish never/)
  const ci = fs.readFileSync('.github/workflows/ci-cross-platform.yml', 'utf8')
  assert.match(ci, /package:\s*\n\s*needs: \[validate, integration\][\s\S]*runs-on: windows-latest/)
  assert.doesNotMatch(ci, /macos|--mac|--linux/)
  // Several commands in one step must stop at the first failure, so the step runs in bash.
  assert.match(ci, /- name: Build Windows app\s*\n\s*shell: bash\n/)
})

test('asset-directory guard ignores only builder work products and rejects extra files or folders', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-release-assets-'))
  try {
    for (const name of [...assets, 'builder-debug.yml', 'builder-effective-config.yaml']) {
      fs.writeFileSync(path.join(directory, name), '')
    }
    fs.mkdirSync(path.join(directory, 'win-unpacked'))
    assert.deepEqual(checkWindowsReleaseAssetDirectory(directory, version).sort(), assets.toSorted())
    fs.writeFileSync(path.join(directory, 'latest-mac.yml'), '')
    assert.throws(() => checkWindowsReleaseAssetDirectory(directory, version), /Unexpected/)
    fs.unlinkSync(path.join(directory, 'latest-mac.yml'))
    fs.mkdirSync(path.join(directory, 'other-platform'))
    assert.throws(() => checkWindowsReleaseAssetDirectory(directory, version), /Unexpected non-file/)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
