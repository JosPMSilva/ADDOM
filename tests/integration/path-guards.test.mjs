import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execSync } from 'node:child_process'

import { safePath, sameProjectRoot, classifyPathAccess } from '../../src/main/tools/path-guards.mjs'
import { isPathWithinSkillReadRoots } from '../../src/main/chat/skill-read-policy.mjs'

function createTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function tryCreateDirectoryLink(targetPath, linkPath) {
  try {
    fs.symlinkSync(targetPath, linkPath, process.platform === 'win32' ? 'junction' : 'dir')
    return true
  } catch {
    return false
  }
}

test('safePath resolves normal in-project paths and preserves non-existent targets', () => {
  const projectRoot = createTempDir('addom-path-guards-')
  const nestedPath = safePath(projectRoot, 'src/components/App.jsx')
  assert.equal(nestedPath, path.resolve(projectRoot, 'src/components/App.jsx'))

  assert.equal(safePath(projectRoot, ''), path.resolve(projectRoot))
  assert.equal(safePath(projectRoot, null), path.resolve(projectRoot))
})

test('safePath rejects traversal and absolute paths outside the project root', () => {
  const projectRoot = createTempDir('addom-path-guards-')
  const outsidePath = process.platform === 'win32'
    ? path.resolve(process.env.SystemRoot || 'C:\\Windows')
    : '/etc'

  assert.throws(() => safePath(projectRoot, '../outside.txt'), /escapes the project root/i)
  assert.throws(() => safePath(projectRoot, outsidePath), /escapes the project root/i)
})

test('safePath allows host paths when allowOutsideProjectRoot is explicitly enabled', () => {
  const projectRoot = createTempDir('addom-path-guards-')
  const outsidePath = process.platform === 'win32'
    ? path.resolve(process.env.SystemRoot || 'C:\\Windows')
    : '/etc'

  assert.equal(
    safePath(projectRoot, outsidePath, { allowOutsideProjectRoot: true }),
    path.resolve(outsidePath),
  )
})

test('safePath accepts normalized paths that stay inside the project root', () => {
  const projectRoot = createTempDir('addom-path-guards-')
  const resolved = safePath(projectRoot, 'src/../docs/readme.md')
  assert.equal(resolved, path.resolve(projectRoot, 'docs/readme.md'))
})

test('safePath rejects null bytes in the requested file path', () => {
  const projectRoot = createTempDir('addom-path-guards-')
  assert.throws(
    () => safePath(projectRoot, `docs${'\0'}readme.md`),
    /null bytes/i,
  )
})

test('safePath rejects null bytes in the project root input', () => {
  const projectRoot = createTempDir('addom-path-guards-')
  assert.throws(
    () => safePath(`${projectRoot}${'\0'}suffix`, 'docs/readme.md'),
    /null bytes/i,
  )
})

test('safePath rejects symlinked paths that resolve outside the project root', (t) => {
  const projectRoot = createTempDir('addom-path-guards-')
  const outsideRoot = createTempDir('addom-path-guards-outside-')
  const linkPath = path.join(projectRoot, 'linked-outside')
  const linkCreated = tryCreateDirectoryLink(outsideRoot, linkPath)
  if (!linkCreated) {
    t.skip('symlink creation is unavailable in this environment')
    return
  }

  assert.throws(
    () => safePath(projectRoot, 'linked-outside/secret.txt'),
    /resolves outside the project root via symlink/i,
  )
})

test('sameProjectRoot compares canonical roots and remains case-insensitive on Windows', (t) => {
  const projectRoot = createTempDir('addom-path-guards-')
  const aliasRoot = path.join(path.dirname(projectRoot), `${path.basename(projectRoot)}-alias`)
  const linkCreated = tryCreateDirectoryLink(projectRoot, aliasRoot)
  if (linkCreated) {
    assert.equal(sameProjectRoot(projectRoot, aliasRoot), true)
    fs.rmSync(aliasRoot, { recursive: true, force: true })
  }

  if (process.platform !== 'win32') {
    t.skip('mixed-case comparison only applies on Windows')
    return
  }

  const chars = projectRoot.split('')
  const mixedCaseRoot = chars.map((char, index) => (index % 2 === 0 ? char.toUpperCase() : char.toLowerCase())).join('')
  assert.equal(sameProjectRoot(projectRoot, mixedCaseRoot), true)
})

// Windows can spell one folder two ways: its long name and an 8.3 short alias (CI runners give
// os.tmpdir() as C:\Users\RUNNER~1\...). Returns the alias, or '' when the volume has none.
function shortNameOf(longPath) {
  if (process.platform !== 'win32') return ''
  try {
    const short = execSync(`for %I in ("${longPath}") do @echo %~sI`, { shell: 'cmd.exe', encoding: 'utf8' }).trim()
    return short && short.toLowerCase() !== longPath.toLowerCase() ? short : ''
  } catch {
    return ''
  }
}

test('safePath treats the long and 8.3 spellings of the project folder as the same place', (t) => {
  const parent = fs.realpathSync.native(createTempDir('addom-path-guards-'))
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }))
  const longRoot = path.join(parent, 'project-with-a-long-name')
  fs.mkdirSync(longRoot)
  fs.writeFileSync(path.join(longRoot, 'fixture.txt'), 'x')
  const shortRoot = shortNameOf(longRoot)
  if (!shortRoot) {
    t.skip('8.3 names are unavailable in this environment')
    return
  }

  const longFile = path.join(longRoot, 'fixture.txt')
  const shortFile = path.join(shortRoot, 'fixture.txt')
  assert.equal(safePath(shortRoot, longFile), longFile)
  assert.equal(safePath(longRoot, shortFile), shortFile)
  assert.equal(safePath(shortRoot, path.join(longRoot, 'new', 'file.txt')), path.join(longRoot, 'new', 'file.txt'))
  assert.throws(() => safePath(shortRoot, path.join(parent, 'outside.txt')), /escapes the project root/i)
  assert.equal(isPathWithinSkillReadRoots(path.join(shortRoot, 'absent', 'SKILL.md'), [longRoot]), true)
  assert.equal(isPathWithinSkillReadRoots(path.join(longRoot, 'absent', 'SKILL.md'), [shortRoot]), true)
  const linkPath = path.join(parent, 'outside-link-with-a-long-name')
  assert.ok(tryCreateDirectoryLink(longRoot, linkPath))
  const shortLink = shortNameOf(linkPath)
  if (shortLink) {
    assert.throws(() => safePath(longRoot, path.join(shortLink, 'fixture.txt')), /escapes the project root/i)
    assert.equal(isPathWithinSkillReadRoots(path.join(shortLink, 'fixture.txt'), [longRoot]), false)
    for (const suffix of ['fixture.txt', path.join('absent', 'SKILL.md')]) {
      const longTarget = path.join(linkPath, suffix)
      const shortTarget = path.join(shortLink, suffix)
      assert.equal(safePath(linkPath, shortTarget), shortTarget)
      assert.equal(safePath(shortLink, longTarget), longTarget)
      assert.equal(isPathWithinSkillReadRoots(shortTarget, [linkPath]), true)
      assert.equal(isPathWithinSkillReadRoots(longTarget, [shortLink]), true)
    }
    const nestedRoot = path.join(linkPath, 'nested-project-with-a-long-name')
    fs.mkdirSync(nestedRoot)
    fs.writeFileSync(path.join(nestedRoot, 'fixture.txt'), 'canary')
    const shortNested = shortNameOf(nestedRoot)
    if (shortNested) {
      for (const suffix of ['fixture.txt', path.join('missing', 'SKILL.md')]) {
        assert.equal(safePath(nestedRoot, path.join(shortNested, suffix)), path.join(shortNested, suffix))
        assert.equal(safePath(shortNested, path.join(nestedRoot, suffix)), path.join(nestedRoot, suffix))
        assert.equal(isPathWithinSkillReadRoots(path.join(shortNested, suffix), [nestedRoot]), true)
        assert.equal(isPathWithinSkillReadRoots(path.join(nestedRoot, suffix), [shortNested]), true)
        assert.throws(() => safePath(longRoot, path.join(shortNested, suffix)), /escapes the project root/i)
      }
    }
  }
})

test('safePath keeps an outside link that points into the project outside', (t) => {
  const projectRoot = createTempDir('addom-path-guards-')
  const outsideRoot = createTempDir('addom-path-guards-outside-')
  t.after(() => {
    fs.rmSync(outsideRoot, { recursive: true, force: true })
    fs.rmSync(projectRoot, { recursive: true, force: true })
  })
  fs.mkdirSync(path.join(projectRoot, 'sub'))
  const linkPath = path.join(outsideRoot, 'into-project')
  if (!tryCreateDirectoryLink(path.join(projectRoot, 'sub'), linkPath)) {
    t.skip('symlink creation is unavailable in this environment')
    return
  }

  assert.throws(() => safePath(projectRoot, linkPath), /escapes the project root/i)
  fs.writeFileSync(path.join(projectRoot, 'sub', 'fixture.txt'), 'canary')
  for (const target of [linkPath, path.join(linkPath, 'fixture.txt'), path.join(linkPath, 'missing', 'file.txt')]) {
    assert.throws(() => safePath(projectRoot, target), /escapes the project root/i)
    assert.equal(classifyPathAccess(projectRoot, target).escapesProjectRoot, true)
    assert.equal(isPathWithinSkillReadRoots(target, [projectRoot]), false)
  }
  // Selecting the link itself as the root is still a valid project/skill root.
  assert.equal(safePath(linkPath, path.join(linkPath, 'fixture.txt')), path.join(linkPath, 'fixture.txt'))
  assert.equal(safePath(linkPath, path.join(projectRoot, 'sub', 'fixture.txt')), path.join(projectRoot, 'sub', 'fixture.txt'))
  assert.equal(isPathWithinSkillReadRoots(path.join(linkPath, 'missing', 'SKILL.md'), [linkPath]), true)
  assert.equal(fs.readFileSync(path.join(projectRoot, 'sub', 'fixture.txt'), 'utf8'), 'canary')
})
