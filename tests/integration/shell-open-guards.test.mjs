import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  validateAttachmentOpenRequest,
  validateExternalHttpUrl,
  validateOpenDirectoryPath,
  validateOpenProjectPagePath,
} from '../../src/main/utils/shell-open-guards.mjs'

function createTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

test('validateOpenDirectoryPath only allows existing directories under known project roots', async () => {
  const projectRoot = createTempDir('addom-shell-open-')
  const nestedDir = path.join(projectRoot, 'docs')
  fs.mkdirSync(nestedDir, { recursive: true })

  assert.deepEqual(
    await validateOpenDirectoryPath(path.join(projectRoot, 'missing'), [projectRoot]),
    { ok: false, error: 'path_not_found' },
  )

  assert.deepEqual(
    await validateOpenDirectoryPath(nestedDir, [projectRoot]),
    // The guard opens the real folder, so a short 8.3 temp path (as on CI) comes back in full.
    { ok: true, path: fs.realpathSync.native(nestedDir) },
  )

  const outsideRoot = createTempDir('addom-shell-open-outside-')
  assert.deepEqual(
    await validateOpenDirectoryPath(outsideRoot, [projectRoot]),
    { ok: false, error: 'path_not_allowed' },
  )

  const filePath = path.join(projectRoot, 'readme.txt')
  fs.writeFileSync(filePath, 'hello', 'utf8')
  assert.deepEqual(
    await validateOpenDirectoryPath(filePath, [projectRoot]),
    { ok: false, error: 'not_a_directory' },
  )

  // With no project, nothing opens; outside a project, missing and existing folders answer alike.
  assert.deepEqual(await validateOpenDirectoryPath(outsideRoot, []), { ok: false, error: 'path_not_allowed' })
  assert.deepEqual(
    await validateOpenDirectoryPath(path.join(outsideRoot, 'missing'), [projectRoot]),
    { ok: false, error: 'path_not_allowed' },
  )
  // A junction (a directory link elsewhere) inside the project to a folder outside it does not open.
  const link = path.join(projectRoot, 'escape')
  fs.symlinkSync(outsideRoot, link, process.platform === 'win32' ? 'junction' : 'dir')
  assert.deepEqual(await validateOpenDirectoryPath(link, [projectRoot]), { ok: false, error: 'path_not_allowed' })
})

test('validateAttachmentOpenRequest blocks executable attachment types by extension or MIME type', () => {
  assert.deepEqual(
    validateAttachmentOpenRequest({ mediaType: 'application/pdf', extension: '.pdf' }),
    { ok: true },
  )

  assert.deepEqual(
    validateAttachmentOpenRequest({ mediaType: 'application/x-msdownload', extension: '.txt' }),
    {
      ok: false,
      error: 'blocked_mime_type',
      detail: 'MIME type application/x-msdownload is not allowed.',
    },
  )

  assert.deepEqual(
    validateAttachmentOpenRequest({ mediaType: 'text/plain', extension: '.ps1' }),
    {
      ok: false,
      error: 'blocked_extension',
      detail: 'Extension .ps1 is not allowed.',
    },
  )
})

test('an attached script or program is not opened from the cache, whatever type it claims', async () => {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-open-guard-'))
  const previous = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = userDataPath
  const { closeDb } = await import('../../src/main/memory/db.mjs')
  const { openCachedAttachment, stageAttachmentBatch } = await import('../../src/main/attachments/attachment-cache.mjs')
  try {
    const opened = []
    const files = [['run.bat', ''], ['tool.exe', 'application/octet-stream'], ['task.py', 'text/x-python'], ['setup.msix', ''], ['notes.csv', 'text/csv'], ['clip.webm', 'video/webm']]
    const staged = await stageAttachmentBatch({ projectId: 'p', threadId: 't', attachments: files.map(([fileName, mediaType]) => ({ kind: 'file', mediaType, fileName, data: Buffer.from(fileName).toString('base64') })) })
    const results = []
    for (const { attachmentId } of staged.attachments) results.push((await openCachedAttachment(attachmentId, async (file) => { opened.push(path.extname(file)); return '' })).error || 'opened')
    assert.deepEqual(results, ['blocked_extension', 'blocked_extension', 'blocked_extension', 'blocked_extension', 'opened', 'opened'])
    assert.deepEqual(opened, ['.csv', '.webm'])
  } finally {
    closeDb()
    if (previous === undefined) delete process.env.ADDOM_USER_DATA_PATH
    else process.env.ADDOM_USER_DATA_PATH = previous
    fs.rmSync(userDataPath, { recursive: true, force: true })
  }
})

test('the default app never gets a script; a chosen app may', async () => {
  const { openAttachmentWith } = await import('../../src/main/attachments/attachment-open-with.mjs')
  const opened = []
  const open = (file) => openAttachmentWith({ path: file }, 'default', { shellOpenPath: async (value) => { opened.push(value); return '' } })
  assert.deepEqual(await open('C:/files/run.ps1'), { ok: false, error: 'open_with_failed' })
  assert.deepEqual(await open('C:/files/notes.txt'), { ok: true })
  assert.deepEqual(opened, ['C:/files/notes.txt'])
})

test('validateExternalHttpUrl accepts normalized http/https URLs and rejects other input', () => {
  assert.deepEqual(
    validateExternalHttpUrl('https://example.com/docs?q=1'),
    { ok: true, url: 'https://example.com/docs?q=1' },
  )

  assert.deepEqual(
    validateExternalHttpUrl('  https://example.com/docs?q=1#hash  '),
    { ok: true, url: 'https://example.com/docs?q=1#hash' },
  )

  assert.deepEqual(
    validateExternalHttpUrl(''),
    { ok: false, error: 'url_required' },
  )

  assert.deepEqual(
    validateExternalHttpUrl('not a url'),
    { ok: false, error: 'invalid_url' },
  )

  assert.deepEqual(
    validateExternalHttpUrl('file:///tmp/demo.txt'),
    { ok: false, error: 'unsupported_protocol' },
  )

  assert.deepEqual(
    validateExternalHttpUrl('javascript:alert(1)'),
    { ok: false, error: 'unsupported_protocol' },
  )
})

test('a project page opens in the system browser only as a real page file inside a project', async () => {
  const projectRoot = createTempDir('addom-shell-page-')
  const page = path.join(projectRoot, 'site', 'index.html')
  fs.mkdirSync(path.dirname(page), { recursive: true })
  fs.writeFileSync(page, '<p>hi</p>', 'utf8')
  assert.deepEqual(await validateOpenProjectPagePath(page, [projectRoot]), { ok: true, path: fs.realpathSync.native(page) })

  // Anything a double click would run, or any other type, stays shut.
  for (const name of ['run.exe', 'build.bat', 'notes.md', 'script.js']) {
    const file = path.join(projectRoot, name)
    fs.writeFileSync(file, 'x', 'utf8')
    assert.deepEqual(await validateOpenProjectPagePath(file, [projectRoot]), { ok: false, error: 'not_a_page' }, name)
  }
  const outsideRoot = createTempDir('addom-shell-page-outside-')
  const outsidePage = path.join(outsideRoot, 'index.html')
  fs.writeFileSync(outsidePage, 'x', 'utf8')
  assert.deepEqual(await validateOpenProjectPagePath(outsidePage, [projectRoot]), { ok: false, error: 'path_not_allowed' })
  assert.deepEqual(await validateOpenProjectPagePath(path.join(projectRoot, 'gone.html'), [projectRoot]), { ok: false, error: 'path_not_found' })
  fs.mkdirSync(path.join(projectRoot, 'folder.html'))
  assert.deepEqual(await validateOpenProjectPagePath(path.join(projectRoot, 'folder.html'), [projectRoot]), { ok: false, error: 'not_a_file' })
  assert.deepEqual(await validateOpenProjectPagePath('', [projectRoot]), { ok: false, error: 'path_required' })
})
