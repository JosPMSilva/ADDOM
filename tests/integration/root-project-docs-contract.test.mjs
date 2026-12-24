import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function readFile(relPath) {
  return fs.readFileSync(path.resolve(relPath), 'utf8')
}

test('root project docs exist', () => {
  assert.equal(fs.existsSync(path.resolve('README.md')), true)
  assert.equal(fs.existsSync(path.resolve('CONTRIBUTING.md')), true)
  assert.equal(fs.existsSync(path.resolve('CHANGELOG.md')), true)
})

test('README says how to install, start, stay private and build from source', () => {
  const source = readFile('README.md')

  assert.match(source, /^\[!\[ADDOM, /, 'the banner names the app in its alternative text')
  for (const section of ['Install', 'Start', 'Privacy', 'Run From Source', 'License']) {
    assert.match(source, new RegExp(`^## ${section}$`, 'm'))
  }
  assert.match(source, /Node\.js 24/)
  assert.match(source, /npm ci/)
  for (const target of ['docs/README.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'PRIVACY.md', 'SECURITY.md', 'LICENSE']) {
    assert.ok(source.includes(`](./${target})`), `README links ${target}`)
  }
})

test('CONTRIBUTING includes the contributor workflow commands', () => {
  const source = readFile('CONTRIBUTING.md')

  assert.match(source, /npm run dev/)
  assert.match(source, /npm run test:integration/)
  assert.match(source, /npm run check:docs-links/)
  assert.match(source, /npm run check:public-docs/)
  assert.match(source, /config\/public-documents\.json/)
  assert.match(source, /Internal design rationale/)
  assert.match(source, /npm run check:max-lines/)
  assert.match(source, /Node\.js 24/)
  assert.match(source, /npm ci/)
  assert.match(source, /800-line source guard/)
  assert.match(source, /STRICT_MAX_LINES/)
  assert.doesNotMatch(source, /runtime switch|switches? .*native/i)
})

test('CHANGELOG includes the baseline structure', () => {
  const source = readFile('CHANGELOG.md')

  assert.match(source, /^# Changelog$/m)
  assert.match(source, /^## Unreleased$/m)
})

test('docs link checker includes the new root docs', () => {
  const source = readFile('scripts/check-doc-links.mjs')

  assert.match(source, /README\.md/)
  assert.match(source, /CONTRIBUTING\.md/)
  assert.match(source, /CHANGELOG\.md/)
})

test('public documentation does not advertise removed surfaces or commands', () => {
  const markdownFiles = [
    'README.md',
    'CONTRIBUTING.md',
    ...fs.readdirSync(path.resolve('docs'), { recursive: true })
      .filter((entry) => String(entry).endsWith('.md'))
      .map((entry) => path.join('docs', String(entry))),
  ]
  const source = markdownFiles.map(readFile).join('\n')

  assert.doesNotMatch(source, /Providers & Models|Tools & Safety|Data & Privacy|Guardrails & Diagnostics/)
  assert.doesNotMatch(source, /delegate_to_workers|worker-runtime-tooling|worker-runtime\.mjs/)
  assert.doesNotMatch(source, /design:spec|design:diff|coverage-matrix\.md/)
  assert.doesNotMatch(source, /latest Phase \d|latest Windows validation machine|follow-up release|planned separately/i)
})

test('user cleanup guides point to available delete and reset controls', () => {
  for (const file of ['chat-guide.md', 'command-palette-and-shortcuts.md', 'settings-reference.md', 'updates-backup-reset.md', 'workspace-threads-guide.md']) {
    const source = readFile(`docs/${file}`)
    assert.doesNotMatch(source, /Clear Current Conversation|\*\*Clear history\*\*| {3}- Clear history/, file)
  }
})
