// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import { execFileSync } from 'node:child_process'
import { advanceCanonicalFinalText, projectStreamingFinalDocument } from '../../src/common/chat/final-document-stream-projector.mjs'

const root = path.resolve('tests/fixtures/cross-provider-final-answer')
const cases = [
  { name: 'agent-lifecycle', min: 14_000, max: 18_500, headings: 6, tables: [[46, 3], [10, 2], [21, 3]], lists: [], diagrams: 1 },
  { name: 'event-persistence', min: 14_000, max: 18_500, headings: 5, tables: [[32, 6], [6, 2]], lists: [[true, 7], [true, 5]], diagrams: 1 },
  { name: 'pager-ux', min: 7_000, max: 10_000, headings: 6, tables: [[5, 2], [16, 3], [13, 2]], lists: [[false, 5], [false, 4]], diagrams: 0 },
]
const hash = value => crypto.createHash('sha256').update(value).digest('hex')

for (const spec of cases) {
  test('synthetic long answer retains provenance, length, Markdown and final-stream shape: ' + spec.name, () => {
    const dir = path.join(root, 'long-answers', spec.name)
    const content = fs.readFileSync(path.join(dir, 'content.md'), 'utf8')
    const canonicalBytes = fs.readFileSync(path.join(dir, 'canonical-parts.json'), 'utf8')
    const canonical = JSON.parse(canonicalBytes)
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'))
    assert.equal(meta.sourceClass, 'synthetic-repo-authored')
    assert.equal(meta.authorship.license, 'MPL-2.0')
    assert.equal(meta.authorship.generator, 'scripts/generate-synthetic-final-answer-fixtures.mjs')
    assert.equal(meta.captureProvenance, undefined)
    assert.equal(canonical.sourceEventMetadata, undefined)
    assert.equal(meta.streamShape, 'mixed-opaque')
    assert.equal(meta.semanticOwnership, 'final-answer')
    assert.equal(meta.contentSha256, hash(content))
    assert.equal(meta.canonicalPartsSha256, hash(canonicalBytes))
    assert.equal(canonical.finalMarkdownSha256, hash(content))
    assert.equal(canonical.threadId, 'fixture-thread-' + spec.name)
    assert.equal(canonical.canonicalParts.length, 1)
    const part = canonical.canonicalParts[0]
    assert.deepEqual(Object.keys(part).sort(), [
      'appendOrder', 'kind', 'messageId', 'ownership', 'partId', 'sequence', 'status', 'text', 'threadId', 'turnId',
    ])
    assert.equal(part.partId, 'fixture-part-' + spec.name)
    for (const key of ['messageId', 'threadId', 'turnId']) assert.equal(part[key], canonical[key])
    assert.deepEqual(canonical.canonicalParts.map(part => ({
      kind: part.kind, ownership: part.ownership, status: part.status, sequence: part.sequence, appendOrder: part.appendOrder,
    })), [{ kind: 'final_markdown', ownership: 'final-document', status: 'completed', sequence: 1, appendOrder: 1 }])
    assert.equal(canonical.canonicalParts[0].text, content)
    assert.ok(content.length >= spec.min && content.length <= spec.max, spec.name + ': ' + content.length)
    const ast = unified().use(remarkParse).use(remarkGfm).parse(content)
    assert.equal(ast.children.filter(node => node.type === 'heading').length, spec.headings)
    assert.deepEqual(ast.children.filter(node => node.type === 'table')
      .map(node => [node.children.length, node.children[0].children.length]), spec.tables)
    assert.deepEqual(ast.children.filter(node => node.type === 'list')
      .map(node => [node.ordered, node.children.length]), spec.lists)
    assert.equal(ast.children.filter(node => node.type === 'code' && node.lang === 'mermaid').length, spec.diagrams)
    const inline = []
    const visit = node => { inline.push(node.type); node.children?.forEach(visit) }
    visit(ast)
    assert.ok(inline.includes('inlineCode') && inline.includes('strong'))
    if (spec.name === 'event-persistence') assert.ok(inline.includes('emphasis'))
  })

  test('synthetic long answer reconstructs through mixed streaming, completion and reload: ' + spec.name, () => {
    const text = fs.readFileSync(path.join(root, 'long-answers', spec.name, 'content.md'), 'utf8')
    const sizes = [17, 127, 997, 509]
    let progression = null
    let projection = null
    let offset = 0
    let sequence = 0
    while (offset < text.length) {
      const start = offset
      offset = Math.min(text.length, offset + sizes[sequence % sizes.length])
      sequence += 1
      const cumulative = sequence % 3 === 0
      const event = {
        operation: cumulative ? 'cumulative' : 'append',
        text: cumulative ? text.slice(0, offset) : text.slice(start, offset),
        sequence, eventId: spec.name + '-event-' + sequence,
      }
      progression = advanceCanonicalFinalText(progression, event)
      assert.equal(advanceCanonicalFinalText(progression, event), progression)
      projection = projectStreamingFinalDocument({ previous: projection, messageId: spec.name, text: progression.text })
      assert.equal(projection.blocks.map(block => block.text).join('') + projection.tail.text, text.slice(0, offset))
    }
    progression = advanceCanonicalFinalText(progression, {
      operation: 'replace', text, final: true, sequence: sequence + 1, eventId: spec.name + '-final',
    })
    const settled = projectStreamingFinalDocument({ previous: projection, messageId: spec.name, text: progression.text, settled: true })
    const reloaded = projectStreamingFinalDocument({ messageId: spec.name, text, settled: true })
    assert.equal(settled.blocks.map(block => block.text).join(''), text)
    assert.deepEqual(settled.blocks.map(block => block.id), reloaded.blocks.map(block => block.id))
    assert.equal(settled.tail.text, '')
  })
}

test('fixtures are project-authored and unused bytecode is absent', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'))
  assert.equal(manifest.longAnswerProvenance.sourceClass, 'synthetic-repo-authored')
  assert.equal(fs.existsSync('tests/fixtures/__pycache__/long_python_fixture.cpython-313.pyc'), false)
  const manual = JSON.parse(fs.readFileSync('build/legal/manual-attributions.json', 'utf8'))
  assert.ok(manual.projectAuthored.some(item => item.id === 'synthetic-final-answers' && item.license === 'MPL-2.0'))
  const notice = fs.readFileSync('NOTICE', 'utf8').replace(/\s+/g, ' ')
  assert.match(notice, /external provider brand graphics; no project copyright or MPL grant is asserted/)
})

test('synthetic fixture generator reproduces the checked-in content and hashes without writes', () => {
  execFileSync(process.execPath, ['scripts/generate-synthetic-final-answer-fixtures.mjs', '--check'])
})
