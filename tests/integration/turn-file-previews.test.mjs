import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { showFile } from '../../src/main/tools/show-file-tool.mjs'
import { collectInlineImageReferences, MAX_TURN_FILE_ARTIFACTS, stageTurnFileArtifacts } from '../../src/main/chat/turn-file-artifacts.mjs'
import { hasProviderGeneratedArtifacts, normalizeGeneratedArtifacts } from '../../src/main/chat/generated-artifact-contract.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { resolveModeCapability } from '../../src/main/chat/turn-mode.mjs'
import { BASE_TOOLS } from '../../src/main/tools/tool-definitions-base.mjs'
import {
  collectInlineImageAttachmentIds,
  orderArtifactsByMention,
  resolveGalleryImages,
  resolveGeneratedArtifactImage,
} from '../../src/renderer/components/chat/final-document/generated-artifact-image.mjs'
import { buildHydratedAssistantMessage } from '../../src/renderer/store/chat/timeline-hydration-assistant-message.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

const PNG_BYTES = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
let projectRoot = ''
let outsideRoot = ''
let MessageBubble = null

before(async () => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-turn-files-'))
  outsideRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-turn-files-outside-'))
  fs.mkdirSync(path.join(projectRoot, 'charts'), { recursive: true })
  fs.writeFileSync(path.join(projectRoot, 'charts', 'sales.png'), PNG_BYTES)
  fs.writeFileSync(path.join(projectRoot, 'charts', 'q3 summary.png'), PNG_BYTES)
  fs.writeFileSync(path.join(projectRoot, 'report.pdf'), Buffer.from('%PDF-1.4\n'))
  fs.writeFileSync(path.join(projectRoot, 'notes.txt'), 'text')
  fs.writeFileSync(path.join(outsideRoot, 'secret.png'), PNG_BYTES)
  const mod = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  MessageBubble = mod?.MessageBubble || null
})

after(async () => {
  fs.rmSync(projectRoot, { recursive: true, force: true })
  fs.rmSync(outsideRoot, { recursive: true, force: true })
  await closeViteSsrLoader()
})

function fakeStage() {
  const calls = []
  let next = 0
  const stageFile = async ({ sourcePath, mediaType, kind, fileName }) => {
    calls.push(sourcePath)
    next += 1
    return {
      ok: true,
      descriptor: {
        attachmentId: `att-${next}`,
        kind,
        mediaType,
        fileName,
        sizeBytes: 16,
        previewUrl: kind === 'image' || mediaType.startsWith('video/') ? `addom-attachment://attachment/att-${next}` : '',
      },
    }
  }
  return { calls, stageFile }
}

test('show_file shows project images, PDFs and supported videos only', async () => {
  const shown = await showFile(projectRoot, { path: 'charts/sales.png', caption: 'Sales by month' })
  assert.equal(shown.status, 'shown')
  assert.equal(shown.path, 'charts/sales.png')
  assert.equal(shown.kind, 'image')
  assert.equal(shown.caption, 'Sales by month')
  assert.equal((await showFile(projectRoot, { path: 'report.pdf' })).kind, 'file')
  await assert.rejects(showFile(projectRoot, { path: 'notes.txt' }), /PDFs and videos .* only/)
  await assert.rejects(showFile(projectRoot, { path: 'charts/missing.png' }), /File not found/)
  await assert.rejects(showFile(projectRoot, { path: path.join(outsideRoot, 'secret.png') }), /escapes the project root/)
  await assert.rejects(showFile(projectRoot, { path: '../secret.png' }), /escapes the project root/)
})

test('show_file is a read-only tool every mode allows without an approval card', () => {
  const definition = BASE_TOOLS.find((tool) => tool.name === 'show_file')
  assert.deepEqual(definition?.parameters?.required, ['path'])
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    const decision = resolveToolApprovalPromptDecision({ toolName: 'show_file', projectFolder: projectRoot, permissionMode, toolInput: { path: 'charts/sales.png' } })
    assert.equal(decision.action, 'approve', permissionMode)
  }
  for (const mode of ['execute', 'plan', 'thinking']) {
    assert.equal(resolveModeCapability('show_file', mode).allowed, true, mode)
  }
})

test('only an explicit embedded image requests a preview; names and links stay references', () => {
  const references = collectInlineImageReferences([
    'Chart: ![Sales](charts/sales.png) and [the report](./report.pdf#page=2).',
    'The summary is in `charts/q3 summary.png`; the raw file is notes.txt.',
    'See docs/diagram.svg, and ![remote](https://example.com/a.png) or ![inline](data:image/png;base64,AA).',
  ].join('\n'))
  assert.deepEqual(references, ['charts/sales.png'])
  assert.deepEqual(collectInlineImageReferences('`![example](charts/sales.png)` and \\![escaped](charts/sales.png)'), [])
  assert.deepEqual(collectInlineImageReferences('![chart][c]\n\n[c]: charts/sales.png'), ['charts/sales.png'])
})

test('the turn stages files it showed or named inside the project, once each', async () => {
  const { calls, stageFile } = fakeStage()
  const artifacts = await stageTurnFileArtifacts({
    projectFolder: projectRoot,
    projectId: 'project-1',
    threadId: 'thread-1',
    turnId: 'turn-1',
    assistantText: `Here: ![Sales](charts/sales.png), [report](report.pdf), ${path.join(outsideRoot, 'secret.png')} and charts/missing.png.`,
    turnToolResults: [
      { toolName: 'show_file', input: { path: 'charts/sales.png', caption: 'Sales by month' } },
      { toolName: 'show_file', input: { path: 'charts/q3 summary.png' }, isError: true },
    ],
    stageFile,
  })
  assert.equal(calls.length, 1)
  assert.deepEqual(artifacts.map((artifact) => [artifact.relativePath, artifact.source, artifact.kind]), [
    ['charts/sales.png', 'shown', 'image'],
  ])
  assert.equal(artifacts[0].caption, 'Sales by month')
  assert.deepEqual(artifacts[0].references, ['charts/sales.png'])
  assert.equal(hasProviderGeneratedArtifacts(artifacts), false)
  assert.equal(hasProviderGeneratedArtifacts([...artifacts, { attachmentId: 'gen' }]), true)
})

test('a turn previews at most a dozen files and skips ones already generated', async () => {
  const { stageFile } = fakeStage()
  const many = Array.from({ length: MAX_TURN_FILE_ARTIFACTS + 3 }, (_, index) => `img/${index}.png`)
  fs.mkdirSync(path.join(projectRoot, 'img'), { recursive: true })
  for (const file of many) fs.writeFileSync(path.join(projectRoot, file), PNG_BYTES)
  const artifacts = await stageTurnFileArtifacts({
    projectFolder: projectRoot,
    projectId: 'project-1',
    threadId: 'thread-1',
    assistantText: many.map((file) => `![image](${file})`).join(' '),
    existingArtifacts: [{ attachmentId: 'gen-1', sourcePath: path.join(projectRoot, 'img', '0.png') }],
    stageFile,
  })
  assert.equal(artifacts.length, MAX_TURN_FILE_ARTIFACTS)
  assert.equal(artifacts.some((artifact) => artifact.relativePath === 'img/0.png'), false)
})

test('PDF artifacts survive normalization without an image preview', () => {
  const [pdf] = normalizeGeneratedArtifacts([{ attachmentId: 'att-pdf', mediaType: 'application/pdf', fileName: 'report.pdf', source: 'named', previewUrl: '' }])
  assert.equal(pdf.kind, 'file')
  assert.equal(pdf.source, 'named')
  assert.deepEqual(normalizeGeneratedArtifacts([{ attachmentId: 'att-img', mediaType: 'image/png', previewUrl: '' }]), [])
})

test('a generated picture that was also saved into the project is listed once', () => {
  const image = (id, extra) => ({ attachmentId: id, mediaType: 'image/png', fileName: 'generated-image.png', previewUrl: `addom-attachment://attachment/${id}`, ...extra })
  const contentHash = 'a'.repeat(64)
  const saved = { contentHash, source: 'produced', relativePath: 'garden/sprites.png' }
  const artifacts = normalizeGeneratedArtifacts([image('one'), image('two'), image('one', saved), image('copy', saved)])
  assert.deepEqual(artifacts.map((artifact) => artifact.attachmentId), ['one', 'two'])
  assert.equal(artifacts[0].source, undefined)
  assert.ok(artifacts[0].references.includes('garden/sprites.png'))
})

test('successful file outputs appear beneath the reply without needing a mention in its text', async () => {
  const { stageFile } = fakeStage()
  fs.writeFileSync(path.join(projectRoot, 'walkthrough.webm'), Buffer.from('test video'))
  assert.equal((await showFile(projectRoot, { path: 'walkthrough.webm' })).mediaType, 'video/webm')
  const artifacts = await stageTurnFileArtifacts({
    projectFolder: projectRoot, projectId: 'project-1', threadId: 'thread-1', assistantText: 'Done.', stageFile,
    turnToolResults: [{ toolName: 'run_command', isError: false, fileChanges: [
      { filePath: 'charts/sales.png', changeType: 'created' },
      { filePath: 'walkthrough.webm', changeType: 'created' },
    ] }],
  })
  assert.deepEqual(artifacts.map((item) => item.fileName), ['sales.png', 'walkthrough.webm'])
  assert.ok(artifacts.every((item) => item.source === 'produced'))
  assert.equal(hasProviderGeneratedArtifacts(artifacts), false)
  assert.deepEqual(resolveGalleryImages(artifacts).map((item) => item.fileName), ['sales.png'])
  const video = artifacts[1]
  const html = renderToStaticMarkup(React.createElement(MessageBubble, {
    message: { id: 'reply-video', role: 'assistant', status: 'done', content: 'Done.', generatedArtifacts: [video] },
  }))
  assert.match(html, /<video[^>]*controls=""[^>]*preload="metadata"/)
  assert.match(html, /src="addom-attachment:\/\/attachment\//)
  assert.doesNotMatch(html, /autoplay|<img/)
  assert.match(html, /walkthrough\.webm/)
  const restored = buildHydratedAssistantMessage({ eventKey: 'reply-video', content: 'Done.', meta: JSON.parse(JSON.stringify({ generatedArtifacts: artifacts })) })
  const reloaded = renderToStaticMarkup(React.createElement(MessageBubble, { message: restored }))
  assert.match(reloaded, /<video[^>]*src="addom-attachment:\/\/attachment\//)
  assert.match(reloaded, /walkthrough\.webm/)
})

test('failed, read-only and deleted outputs are not advertised as produced files', async () => {
  const { stageFile } = fakeStage()
  const artifacts = await stageTurnFileArtifacts({
    projectFolder: projectRoot, projectId: 'project-1', threadId: 'thread-1', stageFile,
    turnToolResults: [
      { toolName: 'write_file', isError: true, input: { path: 'charts/sales.png' } },
      { toolName: 'read_file', isError: false, input: { path: 'charts/sales.png' } },
      { toolName: 'run_command', isError: false, fileChanges: [{ filePath: 'charts/sales.png', changeType: 'deleted' }] },
    ],
  })
  assert.deepEqual(artifacts, [])
})

test('a video named as a markdown image stays playable in the file strip', () => {
  const video = { attachmentId: 'clip', mediaType: 'video/webm', fileName: 'clip.webm', relativePath: 'clip.webm', previewUrl: 'addom-attachment://attachment/clip' }
  assert.equal(resolveGeneratedArtifactImage('clip.webm', [video]), null)
  assert.deepEqual([...collectInlineImageAttachmentIds('![Clip](clip.webm)', [video])], [])
  const html = renderToStaticMarkup(React.createElement(MessageBubble, {
    message: { id: 'video-reference', role: 'assistant', status: 'done', content: '![Clip](clip.webm)', generatedArtifacts: [video] },
  }))
  assert.match(html, /<video/)
  assert.doesNotMatch(html, /<img/)
})

test('video cards reject an uncached media URL from a restored artifact', () => {
  for (const previewUrl of ['https://example.com/clip.webm', 'file:///clip.webm']) {
    const html = renderToStaticMarkup(React.createElement(MessageBubble, {
      message: { id: 'uncached-video', role: 'assistant', status: 'done', content: 'Done.', generatedArtifacts: [
        { attachmentId: 'clip', mediaType: 'video/webm', fileName: 'clip.webm', previewUrl },
      ] },
    }))
    assert.doesNotMatch(html, /<video/)
  }
})

test('markdown references resolve to the staged preview and the gallery holds images only', () => {
  const artifacts = [
    { attachmentId: 'att-1', mediaType: 'image/png', relativePath: 'charts/sales.png', references: ['./charts/sales.png'], previewUrl: 'addom-attachment://attachment/att-1' },
    { attachmentId: 'att-2', mediaType: 'application/pdf', relativePath: 'report.pdf', previewUrl: '' },
    { attachmentId: 'att-3', mediaType: 'image/png', relativePath: 'charts/q3 summary.png', previewUrl: 'addom-attachment://attachment/att-3' },
  ]
  assert.equal(resolveGeneratedArtifactImage('charts/sales.png', artifacts)?.attachmentId, 'att-1')
  assert.equal(resolveGeneratedArtifactImage('./charts/sales.png', artifacts)?.attachmentId, 'att-1')
  assert.equal(resolveGeneratedArtifactImage('report.pdf', artifacts), null)
  assert.deepEqual([...collectInlineImageAttachmentIds('![a](charts/sales.png) and [b](report.pdf)', artifacts)], ['att-1'])
  assert.deepEqual(resolveGalleryImages(artifacts).map((artifact) => artifact.attachmentId), ['att-1', 'att-3'])
  assert.deepEqual(resolveGalleryImages(artifacts, new Set(['att-3'])).map((artifact) => artifact.attachmentId), ['att-3', 'att-1'])
  const mentioned = orderArtifactsByMention('First `charts/q3 summary.png`, then [r](report.pdf), then ![a](./charts/sales.png).', [...artifacts, { attachmentId: 'att-4', relativePath: 'unnamed.png' }])
  assert.deepEqual(mentioned.map((artifact) => artifact.attachmentId), ['att-3', 'att-2', 'att-1', 'att-4'])
})

test('attachment preview and open-confirm dialogs trap focus and close on Escape', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/chat/MessageBubbleUserAttachments.jsx'), 'utf8')
  assert.match(source, /useDialogFocusTrap\(!!previewImage,\s*dialogRef\)/)
  assert.match(source, /useDialogEscapeDismiss\(!!previewImage,\s*dialogRef,\s*onClose\)/)
  assert.match(source, /useDialogFocusTrap\(!!attachmentOpenConfirm,\s*dialogRef\)/)
  assert.match(source, /useDialogEscapeDismiss\(!!attachmentOpenConfirm,\s*dialogRef,\s*onClose\)/)
})

test('the answer shows inline images in place and the other turn files in a strip', () => {
  assert.equal(typeof MessageBubble, 'function')
  const html = renderToStaticMarkup(React.createElement(MessageBubble, {
    message: {
      id: 'assistant-turn-files',
      role: 'assistant',
      status: 'done',
      content: 'Sales: ![Sales](charts/sales.png)\n\nThe report is report.pdf and the summary is `charts/q3 summary.png`.',
      generatedArtifacts: [
        { attachmentId: 'att-1', mediaType: 'image/png', fileName: 'sales.png', relativePath: 'charts/sales.png', source: 'named', previewUrl: 'addom-attachment://attachment/att-1' },
        { attachmentId: 'att-2', mediaType: 'application/pdf', fileName: 'report.pdf', relativePath: 'report.pdf', source: 'named', previewUrl: '' },
        { attachmentId: 'att-3', mediaType: 'image/png', fileName: 'q3 summary.png', relativePath: 'charts/q3 summary.png', source: 'shown', caption: 'Q3 at a glance', previewUrl: 'addom-attachment://attachment/att-3' },
      ],
    },
  }))
  const strip = html.slice(html.indexOf('data-chat-render="assistant-turn-files"'))
  assert.match(html, /max-h-48[^>]*src="addom-attachment:\/\/attachment\/att-1"|src="addom-attachment:\/\/attachment\/att-1"[^>]*max-h-48/)
  assert.ok(strip.length > 0 && html.includes('data-chat-render="assistant-turn-files"'))
  assert.doesNotMatch(strip, /att-1/)
  assert.match(strip, /data-chat-render="assistant-turn-pdf"[^>]*data-attachment-id="att-2"/)
  assert.match(strip, /src="addom-attachment:\/\/attachment\/att-3"/)
  assert.match(strip, /Q3 at a glance/)
})

test('a project-path image in a chat message shows its markdown instead of a broken image', () => {
  const html = renderToStaticMarkup(React.createElement(MessageBubble, {
    message: { id: 'user-image-ref', role: 'user', content: 'Embed it as ![Logo](assets/logo.png) and ![Web](https://example.com/a.png).' },
  }))
  assert.match(html, /data-chat-markdown-image-reference="true"[^>]*>!\[Logo\]\(assets\/logo\.png\)</)
  assert.doesNotMatch(html, /<img[^>]*src="assets\/logo\.png"/)
  assert.match(html, /<img[^>]*src="https:\/\/example\.com\/a\.png"/)
})

function previewArtifact(relativePath, attachmentId = 'preview') {
  return { attachmentId, mediaType: 'image/png', fileName: relativePath, relativePath, source: 'shown', previewUrl: `addom-attachment://attachment/${attachmentId}` }
}

function renderedPreviewSources(content, generatedArtifacts, status = 'done') {
  const html = renderToStaticMarkup(React.createElement(MessageBubble, {
    message: { id: 'preview-regression', role: 'assistant', status, content, generatedArtifacts },
  }))
  return [...html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)].map((match) => match[1])
}

test('Markdown image examples in code or escaped text leave the staged preview visible', () => {
  const artifact = previewArtifact('charts/sales.png')
  for (const content of ['`![Sales](charts/sales.png)`', '```markdown\n![Sales](charts/sales.png)\n```', '    ![Sales](charts/sales.png)', '\\![Sales](charts/sales.png)']) {
    assert.deepEqual([...collectInlineImageAttachmentIds(content, [artifact])], [], content)
    assert.deepEqual(renderedPreviewSources(content, [artifact]), [artifact.previewUrl], content)
  }
})

test('full, collapsed and shortcut reference images appear inline exactly once', () => {
  const artifact = previewArtifact('charts/sales.png')
  for (const reference of ['![Sales][plot]', '![plot][]', '![plot]']) {
    const content = `${reference}\n\n[plot]: charts/sales.png "Sales chart"`
    assert.deepEqual([...collectInlineImageAttachmentIds(content, [artifact])], [artifact.attachmentId], reference)
    assert.deepEqual(renderedPreviewSources(content, [artifact]), [artifact.previewUrl], reference)
  }
  const unresolved = '![Sales][missing]\n\n[plot]: charts/sales.png'
  assert.deepEqual([...collectInlineImageAttachmentIds(unresolved, [artifact])], [])
  assert.deepEqual(renderedPreviewSources(unresolved, [artifact]), [artifact.previewUrl])
})

test('unused footnote images do not hide previews while reachable footnotes and global definitions render', () => {
  const artifact = previewArtifact('charts/sales.png')
  for (const content of ['Answer.\n\n[^unused]: ![Sales](charts/sales.png)', 'Answer.\n\n[^unused]: [^nested]\n\n[^nested]: ![Sales](charts/sales.png)']) {
    assert.deepEqual([...collectInlineImageAttachmentIds(content, [artifact])], [], content)
    assert.deepEqual(renderedPreviewSources(content, [artifact]), [artifact.previewUrl], content)
  }
  for (const content of ['Answer.[^used]\n\n[^used]: ![Sales](charts/sales.png)', '![Sales][plot]\n\n[^unused]:\n    [plot]: charts/sales.png']) {
    assert.deepEqual([...collectInlineImageAttachmentIds(content, [artifact])], [artifact.attachmentId], content)
    assert.deepEqual(renderedPreviewSources(content, [artifact]), [artifact.previewUrl], content)
  }
})

test('percent-encoded filename delimiters preserve distinct attachment identities', () => {
  const artifacts = ['chart.png', 'chart#1.png', 'chart#2.png', 'chart?1.png', 'chart%231.png']
    .map((fileName, index) => previewArtifact(fileName, `chart-${index}`))
  for (const artifact of artifacts) {
    assert.equal(resolveGeneratedArtifactImage(encodeURIComponent(artifact.relativePath), artifacts)?.attachmentId, artifact.attachmentId)
  }
  assert.equal(resolveGeneratedArtifactImage('chart.png?width=600#preview', artifacts)?.attachmentId, 'chart-0')
  assert.equal(resolveGeneratedArtifactImage('chart%231.png?width=600#preview', artifacts)?.attachmentId, 'chart-1')
  const content = '![one](chart%231.png) ![two](chart%232.png)'
  assert.deepEqual(renderedPreviewSources(content, artifacts.slice(1, 3)), artifacts.slice(1, 3).map((artifact) => artifact.previewUrl))
})

test('literal percent filenames render inline when the decoded path has no staged match', () => {
  const artifacts = ['charts/chart%231.png', 'charts/chart%232.png']
    .map((fileName, index) => previewArtifact(fileName, `literal-${index}`))
  const content = '![first](charts/chart%231.png) ![second](charts/chart%232.png)'
  assert.deepEqual([...collectInlineImageAttachmentIds(content, artifacts)], ['literal-0', 'literal-1'])
  assert.deepEqual(renderedPreviewSources(content, artifacts), artifacts.map(artifact => artifact.previewUrl))
  for (const artifact of artifacts) {
    assert.equal(resolveGeneratedArtifactImage(`${artifact.relativePath}?width=600#preview`, artifacts)?.attachmentId, artifact.attachmentId)
    assert.equal(resolveGeneratedArtifactImage(artifact.relativePath.replace(/%/g, '%25'), artifacts)?.attachmentId, artifact.attachmentId)
  }
})

test('URI decoding wins over literal percent fallback regardless of artifact order', () => {
  const literal = previewArtifact('chart%232.png', 'literal')
  const decoded = previewArtifact('chart#2.png', 'decoded')
  for (const artifacts of [[literal, decoded], [decoded, literal]]) {
    assert.equal(resolveGeneratedArtifactImage('chart%232.png', artifacts)?.attachmentId, 'decoded')
    assert.equal(resolveGeneratedArtifactImage('chart%232.png?width=600#preview', artifacts)?.attachmentId, 'decoded')
    assert.equal(resolveGeneratedArtifactImage('chart%25232.png', artifacts)?.attachmentId, 'literal')
  }
})

test('literal percent names mixed with Markdown-encoded characters render inline in settled and streaming replies', () => {
  for (const fileName of ['chart%23 1.png', 'charté%231.png', 'chart%20 summary.png', 'chart%zz 1.png']) {
    const artifact = previewArtifact(fileName)
    const content = `![image](<${fileName}>)`
    assert.deepEqual([...collectInlineImageAttachmentIds(content, [artifact])], [artifact.attachmentId], fileName)
    for (const status of ['done', 'streaming']) {
      assert.deepEqual(renderedPreviewSources(content, [artifact], status), [artifact.previewUrl], `${fileName} ${status}`)
    }
  }
})

test('Windows image paths retain encoded filename characters and path normalization', () => {
  const artifact = { ...previewArtifact('charts/q3 #1.png'), sourcePath: 'C:/project/charts/q3 #1.png' }
  assert.equal(resolveGeneratedArtifactImage('file:///C:/PROJECT/charts/q3%20%231.png', [artifact])?.attachmentId, artifact.attachmentId)
  assert.equal(resolveGeneratedArtifactImage('C:\\project\\charts\\q3%20%231.png', [artifact])?.attachmentId, artifact.attachmentId)
  assert.equal(resolveGeneratedArtifactImage('./charts/q3%20%231.png', [artifact])?.attachmentId, artifact.attachmentId)
})

test('the collapsed step header counts each kind instead of naming files', async () => {
  const { summarizeExecutionActions } = await ssrLoadRendererModule('/components/chat/execution-collapsed-summary.mjs')
  const tool = (toolKind, identity, label) => ({ kind: 'tool', toolKind, identity, fullIdentity: identity, label, state: 'succeeded' })
  const t = (key, options) => options?.defaultValue || key
  const four = [tool('file_write', 'a.svg', 'Wrote a.svg'), tool('file_write', 'b.svg', 'Wrote b.svg'), tool('file_show', 'a.svg', 'Showed a.svg'), tool('file_show', 'b.svg', 'Showed b.svg')]
  assert.equal(summarizeExecutionActions({ items: four, t }), 'Wrote 2 files · Showed 2 files')
  assert.equal(summarizeExecutionActions({ items: four.slice(0, 3), t }), 'Wrote 2 files · Showed 1 file')
  const denied = [{ ...four[1], state: 'failed', label: 'Write failed b.svg' }, ...four.slice(0, 1), ...four.slice(2)]
  assert.equal(summarizeExecutionActions({ items: denied, t }), 'Wrote 1 file · Showed 2 files · 1 step failed')
})

test('an SVG with only a viewBox gets a width, so its thumbnail does not collapse to nothing', async () => {
  const { default: GeneratedArtifactImage } = await ssrLoadRendererModule('/components/chat/final-document/GeneratedArtifactImage.jsx')
  const render = (artifact, variant) => renderToStaticMarkup(React.createElement(GeneratedArtifactImage, { artifact, variant }))
  const svg = { attachmentId: 'att_svg', previewUrl: 'addom-attachment://attachment/att_svg', mediaType: 'image/svg+xml', fileName: 'drawing.svg' }
  assert.match(render(svg, 'single'), /class="[^"]*w-\[32rem\][^"]*max-w-full/)
  assert.match(render({ ...svg, mediaType: '' }, 'inline'), /class="[^"]*w-\[18rem\][^"]*max-w-full/)
  // A raster image keeps its own size.
  assert.match(render({ ...svg, mediaType: 'image/png', fileName: 'shot.png' }, 'single'), /class="h-auto max-h-\[min\(60vh,32rem\)\] w-auto/)
})
