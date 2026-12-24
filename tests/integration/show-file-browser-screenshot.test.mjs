import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { showFile } from '../../src/main/tools/show-file-tool.mjs'
import { stageTurnFileArtifacts } from '../../src/main/chat/turn-file-artifacts.mjs'
import { browserRecordingDir, browserScreenshotDir, resolveBrowserCaptureFile } from '../../src/main/tools/browser-capture-dir.mjs'

const JPEG_BYTES = Buffer.from('ffd8ffe000104a464946', 'hex')
const savedTemp = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR }
let fixture = ''
let projectRoot = ''
let screenshot = ''
let elsewhere = ''

before(() => {
  fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-show-screenshot-'))
  // The screenshot folder follows the OS temp folder; point it into the fixture.
  for (const name of Object.keys(savedTemp)) process.env[name] = fixture
  projectRoot = path.join(fixture, 'project')
  fs.mkdirSync(projectRoot)
  fs.mkdirSync(browserScreenshotDir(), { recursive: true })
  screenshot = path.join(browserScreenshotDir(), 'screenshot-1.jpg')
  fs.writeFileSync(screenshot, JPEG_BYTES)
  fs.mkdirSync(path.join(browserScreenshotDir(), 'nested'))
  fs.writeFileSync(path.join(browserScreenshotDir(), 'nested', 'screenshot-2.jpg'), JPEG_BYTES)
  elsewhere = path.join(fixture, 'other.jpg')
  fs.writeFileSync(elsewhere, JPEG_BYTES)
})

after(() => {
  for (const [name, value] of Object.entries(savedTemp)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  fs.rmSync(fixture, { recursive: true, force: true })
})

test('show_file shows a screenshot the browser tool saved', async () => {
  const shown = await showFile(projectRoot, { path: screenshot, caption: 'Home page' })
  assert.equal(shown.status, 'shown')
  assert.equal(shown.kind, 'image')
  assert.equal(shown.mediaType, 'image/jpeg')
  assert.equal(shown.path, 'screenshot-1.jpg')
})

test('show_file shows a recording the browser tool saved outside the project', async () => {
  const recording = path.join(browserRecordingDir(), 'recording-1.webm')
  fs.mkdirSync(browserRecordingDir(), { recursive: true })
  fs.writeFileSync(recording, 'webm')
  assert.ok(path.relative(projectRoot, recording).startsWith('..'))
  const shown = await showFile(projectRoot, { path: recording })
  assert.equal(shown.mediaType, 'video/webm')
  assert.equal(shown.path, 'recording-1.webm')
})

test('show_file still refuses other files outside the project', async () => {
  await assert.rejects(() => showFile(projectRoot, { path: elsewhere }), /escapes the project root/)
  await assert.rejects(() => showFile(projectRoot, { path: path.join(browserScreenshotDir(), 'nested', 'screenshot-2.jpg') }), /escapes the project root/)
  await assert.rejects(() => showFile(projectRoot, { path: path.join(browserScreenshotDir(), '..', 'other.jpg') }), /escapes the project root/)
  assert.equal(await resolveBrowserCaptureFile('screenshot-1.jpg'), '')
  assert.equal(await resolveBrowserCaptureFile(path.join(browserScreenshotDir(), 'missing.jpg')), '')
})

test('a shown screenshot is staged for the answer like a project image', async () => {
  const staged = []
  const artifacts = await stageTurnFileArtifacts({
    projectFolder: projectRoot,
    projectId: 'project-1',
    threadId: 'thread-1',
    turnId: 'turn-1',
    turnToolResults: [{ toolName: 'show_file', input: { path: screenshot, caption: 'Home page' } }],
    stageFile: async ({ sourcePath, kind, mediaType, fileName }) => {
      staged.push(sourcePath)
      return { ok: true, descriptor: { attachmentId: 'att-1', kind, mediaType, fileName, sizeBytes: JPEG_BYTES.length, previewUrl: 'addom-attachment://attachment/att-1' } }
    },
  })
  assert.deepEqual(staged, [fs.realpathSync.native(screenshot)])
  assert.equal(artifacts.length, 1)
  assert.equal(artifacts[0].caption, 'Home page')
})
