// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import {
  buildSourceNotice, buildProjectLegalArtifacts, readSourceState, writeProjectLegalArtifacts, validateProjectLegalArtifacts,
} from '../../scripts/lib/project-legal.mjs'

test('corresponding source uses an immutable public revision and warns for unverifiable builds', () => {
  const revision = 'a'.repeat(40)
  const release = buildSourceNotice({ version: '0.3.0-beta', revision, dirty: false })
  assert.match(release, new RegExp(`/tree/${revision}`))
  assert.match(release, new RegExp(`/archive/${revision}\\.zip`))
  assert.doesNotMatch(release, /\/main\b|Development build/)
  for (const state of [{ revision, dirty: true }, { revision: '', dirty: false }, { revision: '../main', dirty: false }]) {
    const notice = buildSourceNotice({ version: '0.3.0-beta', ...state })
    assert.match(notice, /Development build/)
    assert.doesNotMatch(notice, /Source revision:|\/tree\/|\/archive\//)
  }
})

test('Windows drive-letter spelling does not mark a clean root as a development build', { skip: process.platform !== 'win32' }, (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-source-drive-case-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  fs.writeFileSync(path.join(root, 'LICENSE'), 'Fixture license\n')
  fs.writeFileSync(path.join(root, 'NOTICE'), 'Fixture notice\n')
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '0.3.0-beta' }))
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  git('init')
  git('add', '.')
  git('-c', 'user.name=Project Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'Source fixture')
  const revision = git('rev-parse', 'HEAD').trim()
  for (const driveCase of ['upper', 'lower']) {
    const equivalentRoot = root.replace(/^([a-z]):/i, (_, letter) => `${driveCase === 'upper' ? letter.toUpperCase() : letter.toLowerCase()}:`)
    assert.deepEqual(readSourceState(equivalentRoot), { revision, dirty: false }, driveCase)
    const notice = buildProjectLegalArtifacts(equivalentRoot)['ADDOM-SOURCE.txt']
    assert.match(notice, new RegExp(`Source revision: ${revision}`))
    assert.doesNotMatch(notice, /Development build/)
  }
})

test('source identity covers staged, unstaged, deleted and untracked files without confusing generated legal outputs', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-source-notice-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  git('init')
  fs.writeFileSync(path.join(root, 'source.mjs'), 'export const value = 1\n')
  fs.mkdirSync(path.join(root, 'build/legal'), { recursive: true })
  fs.writeFileSync(path.join(root, 'build/legal/OSS_CREDITS.json'), '{}\n')
  git('add', '.')
  git('-c', 'user.name=Project Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'Source fixture')
  assert.equal(readSourceState(root).dirty, false)
  assert.match(readSourceState(root).revision, /^[a-f0-9]{40}$/)
  fs.writeFileSync(path.join(root, 'build/legal/OSS_CREDITS.json'), '{"generated":true}\n')
  assert.equal(readSourceState(root).dirty, false)
  fs.writeFileSync(path.join(root, 'source.mjs'), 'export const value = 2\n')
  assert.equal(readSourceState(root).dirty, true)
  git('add', 'source.mjs')
  assert.equal(readSourceState(root).dirty, true)
  git('restore', '--staged', 'source.mjs')
  git('restore', 'source.mjs')
  fs.unlinkSync(path.join(root, 'source.mjs'))
  assert.equal(readSourceState(root).dirty, true)
  git('restore', 'source.mjs')
  fs.writeFileSync(path.join(root, 'new-source.mjs'), '// new source\n')
  assert.equal(readSourceState(root).dirty, true)
  fs.unlinkSync(path.join(root, 'new-source.mjs'))
  const nested = path.join(root, 'nested')
  fs.mkdirSync(nested)
  assert.deepEqual(readSourceState(nested), { revision: '', dirty: true })
})

test('afterPack refreshes legal resources on every platform and with updates enabled', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-legal-package-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  fs.copyFileSync('LICENSE', path.join(root, 'LICENSE'))
  fs.copyFileSync('NOTICE', path.join(root, 'NOTICE'))
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '0.3.0-beta' }))
  fs.mkdirSync(path.join(root, 'build/legal'), { recursive: true })
  fs.writeFileSync(path.join(root, 'build/legal/manual-attributions.json'), JSON.stringify({ items: [] }))
  fs.writeFileSync(path.join(root, 'build/legal/shipped-third-party-inventory.json'), JSON.stringify({ items: [] }))
  const afterPack = createRequire(import.meta.url)('../../scripts/after-pack.cjs')
  const originalProvider = process.env.ADDOM_UPDATE_PROVIDER
  t.after(() => {
    if (originalProvider === undefined) delete process.env.ADDOM_UPDATE_PROVIDER
    else process.env.ADDOM_UPDATE_PROVIDER = originalProvider
  })
  for (const provider of ['', 'github']) {
    process.env.ADDOM_UPDATE_PROVIDER = provider
    for (const relativeResources of ['win/resources', 'linux/resources', 'mac/ADDOM.app/Contents/Resources', 'store/resources']) {
      const resourcesDir = path.join(root, relativeResources)
      fs.mkdirSync(path.join(resourcesDir, 'legal'), { recursive: true })
      fs.writeFileSync(path.join(resourcesDir, 'legal/THIRD_PARTY_NOTICES.txt'), 'retained third-party text')
      fs.writeFileSync(path.join(resourcesDir, 'legal/ADDOM-SOURCE.txt'), 'stale exact-source claim')
      await afterPack({ appOutDir: root, packager: { projectDir: root, getResourcesDir: () => resourcesDir } })
      assert.deepEqual(fs.readFileSync(path.join(resourcesDir, 'legal/ADDOM-LICENSE.txt')), fs.readFileSync('LICENSE'))
      assert.match(fs.readFileSync(path.join(resourcesDir, 'legal/ADDOM-SOURCE.txt'), 'utf8'), /Development build/)
      assert.equal(fs.readFileSync(path.join(resourcesDir, 'legal/THIRD_PARTY_NOTICES.txt'), 'utf8'), 'retained third-party text')
    }
  }
})

test('legal resources preserve exact license/scope bytes and detect missing or altered copies', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-project-legal-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  fs.copyFileSync('LICENSE', path.join(root, 'LICENSE'))
  fs.copyFileSync('NOTICE', path.join(root, 'NOTICE'))
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '0.3.0-beta' }))
  assert.deepEqual(readSourceState(root), { revision: '', dirty: true })
  writeProjectLegalArtifacts(root)
  assert.deepEqual(fs.readFileSync(path.join(root, 'build/legal/ADDOM-LICENSE.txt')), fs.readFileSync('LICENSE'))
  assert.deepEqual(fs.readFileSync(path.join(root, 'build/legal/ADDOM-NOTICE.txt')), fs.readFileSync('NOTICE'))
  assert.deepEqual(validateProjectLegalArtifacts(root), [])
  fs.writeFileSync(path.join(root, 'build/legal/ADDOM-LICENSE.txt'), 'truncated')
  fs.unlinkSync(path.join(root, 'build/legal/ADDOM-SOURCE.txt'))
  assert.equal(validateProjectLegalArtifacts(root).length, 2)
})
