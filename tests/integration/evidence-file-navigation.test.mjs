import test from 'node:test'
import assert from 'node:assert/strict'

import * as evidenceNavigation from '../../src/renderer/components/chat/evidence-file-navigation.mjs'
import { resolveProjectFileReference } from '../../src/renderer/components/editor/editor-markdown-preview-utils.mjs'

const { resolveAbsoluteEvidenceFileReference } = evidenceNavigation

test('absolute Windows evidence paths preserve identity and optional source location', () => {
  assert.deepEqual(
    resolveAbsoluteEvidenceFileReference('C:\\Users\\me\\.codex\\skills\\SKILL.md:18'),
    {
      ok: true,
      absolutePath: 'C:/Users/me/.codex/skills/SKILL.md',
      directoryPath: 'C:/Users/me/.codex/skills',
      filePath: 'SKILL.md',
      line: 18,
      column: 1,
    },
  )
})

test('relative and directory evidence targets remain project-scoped', () => {
  assert.equal(resolveAbsoluteEvidenceFileReference('package.json').ok, false)
  assert.equal(resolveAbsoluteEvidenceFileReference('C:/Users/me/.codex/skills').ok, false)
})

test('project document companion targets accept Markdown files and reject editor files', () => {
  assert.equal(typeof evidenceNavigation.resolveProjectDocumentCompanionTarget, 'function')
  assert.deepEqual(
    evidenceNavigation.resolveProjectDocumentCompanionTarget({
      projectId: 'project-addom',
      filePath: 'docs/HARDWARE_TOOL_IMPROVEMENT_PLAN.md',
    }),
    {
      projectId: 'project-addom',
      filePath: 'docs/HARDWARE_TOOL_IMPROVEMENT_PLAN.md',
    },
  )
  assert.equal(evidenceNavigation.resolveProjectDocumentCompanionTarget({
    projectId: 'project-addom',
    filePath: 'src/main/index.mjs',
  }), null)
  assert.equal(evidenceNavigation.resolveProjectDocumentCompanionTarget({
    projectId: '',
    filePath: 'docs/PLAN.md',
  }), null)
})

test('a cited range or list of lines leads to its first line', () => {
  const at = (filePath) => {
    const { ok, filePath: path, line, column } = resolveProjectFileReference({ filePath, projectFolder: 'C:/work/app' })
    return ok ? [path, line, column] : null
  }
  assert.deepEqual(at('src/clock.ts:55-57'), ['src/clock.ts', 55, 1])
  assert.deepEqual(at('src/clock.ts:55–57'), ['src/clock.ts', 55, 1])
  assert.deepEqual(at('src/clock.ts:133,156–158'), ['src/clock.ts', 133, 1])
  assert.deepEqual(at('src/clock.ts:12:5'), ['src/clock.ts', 12, 5])
  assert.deepEqual(at('src/clock.ts#L12-L20'), ['src/clock.ts', 12, 1])
  assert.deepEqual(at('C:/work/app/src/clock.ts:12-20'), ['src/clock.ts', 12, 1])
  const linked = resolveProjectFileReference({ href: 'src/clock.ts#L12-L20', projectFolder: 'C:/work/app' })
  assert.deepEqual([linked.filePath, linked.line], ['src/clock.ts', 12])
  assert.deepEqual(
    evidenceNavigation.tokenizeProjectFileReferences('See (src/clock.ts:55–57, src/dial.css:23-25,40-42).')
      .filter(({ type }) => type === 'file').map(({ value }) => value),
    ['src/clock.ts:55–57', 'src/dial.css:23-25,40-42'],
  )
  assert.deepEqual(evidenceNavigation.tokenizeProjectFileReferences('at 12:30-14:00').map(({ type }) => type), ['text'])
})
