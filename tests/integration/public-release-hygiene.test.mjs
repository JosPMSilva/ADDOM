// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

const ROOT = path.resolve('.')

const EXCLUDED_RELEASE_PATHS = [
  '.agents',
  '.claude',
  '.opencode',
  '.playwright-cli',
  '.reference',
  'dev-docs',
  'dev-tools',
  'calculator.py',
  'opencode.jsonc',
  'tests/fixtures/model-catalog/opencode-reasoning-effort-matrix.json',
  'package_backup.json',
  'PLAN.md',
  'DESIGN.md',
  'docs/design-system.md',
  'docs/superpowers/specs/2026-09-04-idle-safe-application-updates-design.md',
]

const TEXT_SCAN_ROOTS = [
  'src',
  'tests',
  'scripts',
  'docs',
  '.github',
]

const TEXT_SCAN_EXCLUDED_DIRECTORIES = new Set(['node_modules'])

const TEXT_EXTENSIONS = new Set([
  '.cjs', '.css', '.html', '.js', '.json', '.jsx', '.md', '.mjs', '.ps1', '.txt', '.yml', '.yaml',
])

function walkTextFiles(relativeRoot) {
  const absoluteRoot = path.join(ROOT, relativeRoot)
  if (!fs.existsSync(absoluteRoot)) return []

  const files = []
  const pending = [absoluteRoot]
  while (pending.length > 0) {
    const current = pending.pop()
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const entryPath = path.join(current, entry.name)
      if (entry.isDirectory() && !TEXT_SCAN_EXCLUDED_DIRECTORIES.has(entry.name)) pending.push(entryPath)
      else if (TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.push(entryPath)
    }
  }
  return files
}

function containsPrivateWorkstationPath(text = '') {
  const forbidden = /C:[/\\]+Users[/\\]+(?!(?:example|me|test)[/\\]+)[a-z0-9][a-z0-9._-]*[/\\]+|\/Users\/(?!(?:example|me|test)\/)[a-z0-9][a-z0-9._-]*\//iu
  return forbidden.test(String(text || ''))
}

// Local development material may exist on disk (it is git-ignored); it must never be tracked.
function listTrackedPaths(relativePath) {
  try {
    const output = execFileSync('git', ['ls-files', '--', relativePath], { cwd: ROOT, encoding: 'utf8' })
    return output.split(/\r?\n/).filter(Boolean)
  } catch {
    // Outside a git checkout (for example an exported tree), presence itself means it shipped.
    return fs.existsSync(path.join(ROOT, relativePath)) ? [relativePath] : []
  }
}

// Every tracked top-level entry must be deliberately classified as public release material.
const PUBLIC_TOP_LEVEL_ENTRIES = new Set([
  '.editorconfig', '.gitattributes', '.githooks', '.github', '.gitignore',
  'CHANGELOG.md', 'CONTRIBUTING.md', 'LICENSE', 'NOTICE', 'PRIVACY.md', 'README.md', 'SECURITY.md',
  'assets', 'build', 'catalog-source', 'config', 'docs', 'scripts', 'src', 'tests', 'third_party',
  'electron-builder.config.cjs', 'eslint.config.mjs', 'knip.jsonc', 'package-lock.json', 'package.json',
  'postcss.config.js', 'vite.config.js',
])

function listTrackedTopLevelEntries() {
  try {
    const output = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
    return [...new Set(output.split(/\r?\n/).filter(Boolean).map((filePath) => filePath.split('/')[0]))]
  } catch {
    return null
  }
}

test('public export contains only release-owned top-level material', () => {
  const topLevelEntries = listTrackedTopLevelEntries()
  if (topLevelEntries) {
    const unclassified = topLevelEntries.filter((entry) => !PUBLIC_TOP_LEVEL_ENTRIES.has(entry))
    assert.deepEqual(unclassified, [], 'classify new top-level material as public or git-ignore it')
  }
  for (const relativePath of EXCLUDED_RELEASE_PATHS) {
    assert.deepEqual(listTrackedPaths(relativePath), [], `${relativePath} must not be public`)
  }
})

test('local development documents are git-ignored', () => {
  for (const relativePath of ['dev-docs/notes.md', 'dev-tools/tool.mjs', '.claude/settings.json', 'PLAN.md', 'DESIGN.md']) {
    const result = spawnSync('git', ['check-ignore', '--quiet', '--no-index', relativePath], { cwd: ROOT })
    if (result.error) return
    assert.equal(result.status, 0, `${relativePath} should be ignored`)
  }
})

test('public export declares the MPL license consistently and preserves earlier MIT grants', () => {
  const license = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8')
  const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const planProfiles = fs.readFileSync(path.join(ROOT, 'src/main/chat/plan-authoring-profiles.mjs'), 'utf8')
  const aboutBlock = fs.readFileSync(path.join(ROOT, 'src/renderer/components/settings/SettingsBlocksGovernance.jsx'), 'utf8')

  // Official Mozilla plaintext, https://www.mozilla.org/media/MPL/2.0/index.815ca599c9df.txt.
  assert.equal(createHash('sha256').update(license.replaceAll('\r\n', '\n')).digest('hex'),
    'fab3dd6bdab226f1c08630b1dd917e11fcb4ec5e1e020e2c16f83a0a13863e85')
  assert.equal(packageJson.license, 'MPL-2.0')
  assert.equal(packageJson.author, 'JosPMSilva')
  assert.equal(packageJson.private, true)
  assert.equal(packageJson.version, '0.3.0-beta')
  assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'))).packages[''].license, 'MPL-2.0')
  assert.doesNotMatch(planProfiles, /ADDOM-Proprietary/)
  assert.match(aboutBlock, /Mozilla Public License 2\.0/)
  assert.match(aboutBlock, /Copyright \(c\) 2026 JosPMSilva/)
  assert.doesNotMatch(aboutBlock, /Proprietary software|All rights reserved/)
  assert.match(fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8'), /previously distributed under MIT remain under their original terms/)
})

test('public text does not contain the private workstation identity or paths', () => {
  const violations = []

  for (const filePath of TEXT_SCAN_ROOTS.flatMap(walkTextFiles)) {
    if (containsPrivateWorkstationPath(fs.readFileSync(filePath, 'utf8'))) {
      violations.push(path.relative(ROOT, filePath).replaceAll('\\', '/'))
    }
  }

  assert.deepEqual(violations, [])
})

test('public path scanner rejects real profile names while allowing documented placeholders', () => {
  const windowsPrivatePath = ['C:', 'Users', 'local-account', 'Documents', 'ADDOM'].join('\\')
  const macPrivatePath = ['', 'Users', 'local-account', 'Documents', 'ADDOM'].join('/')
  const windowsExamplePath = ['C:', 'Users', 'example', 'Documents', 'ADDOM'].join('\\')
  const macExamplePath = ['', 'Users', 'me', 'Documents', 'ADDOM'].join('/')

  assert.equal(containsPrivateWorkstationPath(windowsPrivatePath), true)
  assert.equal(containsPrivateWorkstationPath(macPrivatePath), true)
  assert.equal(containsPrivateWorkstationPath(windowsExamplePath), false)
  assert.equal(containsPrivateWorkstationPath(macExamplePath), false)
})

test('public source excludes internal design inspiration and approval-process language', () => {
  const forbidden = /approval sandbox|codex-style|secondary polish reference|primary inspiration source|user remains the arbitrator/iu
  const hygieneImplementations = new Set([
    path.resolve(import.meta.dirname, 'public-release-hygiene.test.mjs'),
    path.resolve(ROOT, 'scripts/check-public-documents.mjs'),
  ])
  const rootDocuments = ['README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'SECURITY.md']
    .map((relativePath) => path.join(ROOT, relativePath))
  const violations = [...rootDocuments, ...TEXT_SCAN_ROOTS.flatMap(walkTextFiles)]
    .filter((filePath) => !hygieneImplementations.has(path.resolve(filePath)))
    .filter((filePath) => forbidden.test(fs.readFileSync(filePath, 'utf8')))
    .map((filePath) => path.relative(ROOT, filePath).replaceAll('\\', '/'))

  assert.deepEqual(violations, [])
})
