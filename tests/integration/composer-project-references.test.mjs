import './renderer-locales-fixture.mjs'
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'
import {
  splitComposerRoleMentions,
  insertComposerReference,
  resolveComposerReferenceQuery,
  composerDraftSizeWarning,
  attachComposerProjectFile,
  isSensitiveComposerFilePath,
} from '../../src/renderer/components/chat/composer-reference-utils.mjs'
import { stageComposerAttachmentFiles } from '../../src/renderer/components/chat/chat-panel-attachment-staging.mjs'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'

let Draft, Bubble, UserAttachments
before(async () => {
  Draft = (await ssrLoadRendererModule('/components/chat/ChatComposerDraftTextarea.jsx')).ChatComposerDraftTextarea
  Bubble = (await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')).MessageBubble
  UserAttachments = (await ssrLoadRendererModule('/components/chat/MessageBubbleUserAttachments.jsx')).default
})
after(closeViteSsrLoader)

test('sensitive references include environment variants, hidden paths and common secret/key names', () => {
  for (const filePath of [
    '.env',
    '.env.local',
    'config/.ENV.production',
    '.npmrc',
    '.aws/config',
    'config/secrets.json',
    'credentials.json',
    'client-secret.txt',
    'api_key.txt',
    'private-key.pem',
    'id_rsa',
    'id_ed25519.pub',
    'certificates/server.key',
    'service-account.json',
    'firebase-adminsdk-project.json',
    'secretKey.json',
    'clientSecret.json',
    'keys.json',
  ]) {
    assert.equal(isSensitiveComposerFilePath(filePath), true, filePath)
  }
  for (const filePath of ['src/math.js', 'src/keyboard.js', 'secretary.txt', 'monkey.js', 'README.md']) {
    assert.equal(isSensitiveComposerFilePath(filePath), false, filePath)
  }
})

test('sensitive file confirmation precedes every read; cancellation preserves draft and never reads or stages', async () => {
  const events = []
  const options = {
    filePath: '.env',
    projectFolder: 'project',
    api: {
      readAttachment: async () => {
        events.push('read')
        return { ok: true, base64: btoa('PRIVATE=1'), mediaType: 'text/plain' }
      },
    },
    onAttachFiles: async () => {
      events.push('stage')
      return [{ id: 'secret' }]
    },
    confirmSensitiveFile: async (filePath) => {
      assert.equal(filePath, '.env')
      events.push('confirm')
      return false
    },
  }
  assert.deepEqual(await attachComposerProjectFile(options), [])
  assert.deepEqual(events, ['confirm'])
  events.length = 0
  assert.deepEqual(await attachComposerProjectFile({ ...options, confirmSensitiveFile: undefined }), [])
  assert.deepEqual(events, [])
  const rows = await attachComposerProjectFile({
    ...options,
    confirmSensitiveFile: async () => {
      events.push('confirm')
      return true
    },
  })
  assert.equal(rows[0].id, 'secret')
  assert.deepEqual(events, ['confirm', 'read', 'stage'])
})

test('a sensitive-file approval cannot read or stage after leaving the originating scope', async () => {
  let scope = 'original-thread',
    approve
  const pending = attachComposerProjectFile({
    filePath: '.env.local',
    projectFolder: 'project',
    isCurrent: () => scope === 'original-thread',
    confirmSensitiveFile: () =>
      new Promise((resolve) => {
        approve = resolve
      }),
    api: { readAttachment: async () => assert.fail('stale approval must not read') },
    onAttachFiles: async () => assert.fail('stale approval must not stage'),
  })
  scope = 'other-thread'
  approve(true)
  assert.deepEqual(await pending, [])
})

test('leaving the originating project while a read is pending prevents staging', async () => {
  let current = true,
    finishRead
  const pending = attachComposerProjectFile({
    filePath: 'README.md',
    projectFolder: 'original-project',
    isCurrent: () => current,
    api: {
      readAttachment: () =>
        new Promise((resolve) => {
          finishRead = resolve
        }),
    },
    onAttachFiles: async () => assert.fail('stale read must not stage'),
  })
  current = false
  finishRead({ ok: true, base64: btoa('README'), mediaType: 'text/plain' })
  assert.deepEqual(await pending, [])
})

test('structured role selections display removable chips without rewriting the draft', () => {
  const canonical = 'Check this source HEAD@{1}'
  const targets = [{ id: 'review', name: 'Reviewer' }, { id: 'test', name: 'Tester' }]
  const { roles, text } = splitComposerRoleMentions(canonical, targets)
  assert.deepEqual(roles, ['Reviewer', 'Tester'])
  assert.equal(text, canonical)
  assert.equal(splitComposerRoleMentions('  indented source').text, '  indented source')
  const html = renderToStaticMarkup(React.createElement(Draft, { composerDraftText: canonical, composerRoleTargets: targets }))
  assert.match(html, /composer-role-chips/)
  assert.match(html, /Remove Reviewer role/)
  assert.match(html, /title="Reviewer">Reviewer<\/span>/)
  assert.match(html, /<textarea[^>]*>Check this source HEAD@\{1\}<\/textarea>/)
  assert.doesNotMatch(html, /@\{Reviewer\}/)
})

test('typed and pasted brace syntax remains literal in drafts and sent messages', () => {
  for (const text of ['git reset --hard HEAD@{1}', 'stash@{0}', '$h = @{a=1}', '{a}@{b}', '@{Reviewer} literal', '@{a=1}', '@types/node @property me@example.com @(1)']) {
    assert.deepEqual(splitComposerRoleMentions(text), { roles: [], text })
    const draft = renderToStaticMarkup(React.createElement(Draft, { composerDraftText: text }))
    assert.doesNotMatch(draft, /composer-role-chips/, text)
    const message = renderToStaticMarkup(React.createElement(Bubble, { message: { id: 'literal', role: 'user', content: text } }))
    assert.doesNotMatch(message, /composer-role-chips/, text)
    const attached = renderToStaticMarkup(React.createElement(UserAttachments, { parts: [{ type: 'text', text }] }))
    assert.doesNotMatch(attached, /composer-role-chips/, text)
  }
})

test('sent role metadata displays chips beside unchanged string and attached user messages', () => {
  const targets = [{ id: 'review', name: 'Reviewer' }]
  const message = { id: 'role-message', role: 'user', content: 'Check HEAD@{1}', status: 'done', composerRoleTargets: targets }
  const html = renderToStaticMarkup(React.createElement(Bubble, { message }))
  assert.match(html, /composer-role-chips/)
  assert.match(html, /Reviewer/)
  assert.doesNotMatch(html, /@\{Reviewer\}/)
  const attached = renderToStaticMarkup(
    React.createElement(Bubble, { message: { ...message, content: [{ type: 'text', text: 'Check HEAD@{1}' }] } }),
  )
  assert.match(attached, /composer-role-chips/)
  assert.doesNotMatch(attached, /@\{Tester\}/)
})

test('reference query identifies the current standalone @ token without treating email addresses or selections as mentions', () => {
  assert.deepEqual(resolveComposerReferenceQuery('Review @saj', 11), { query: 'saj', start: 7, end: 11 })
  assert.equal(resolveComposerReferenceQuery('me@example.com', 14), null)
  assert.equal(resolveComposerReferenceQuery('@src', 4, 3), null)
})

test('project references attach actual source with its relative path and never clear on read or staging failure', async () => {
  let staged
  const rows = await attachComposerProjectFile({
    projectFolder: 'project',
    filePath: 'src/Alpha.js',
    api: {
      readAttachment: async (project, filePath) => {
        assert.equal(project, 'project')
        assert.equal(filePath, 'src/Alpha.js')
        return { ok: true, base64: btoa('const value = 42'), mediaType: 'text/plain' }
      },
    },
    onAttachFiles: async (files) => {
      staged = files[0]
      return [{ id: 'attachment-id' }]
    },
  })
  assert.equal(staged.name, 'src/Alpha.js')
  assert.equal(await staged.text(), 'const value = 42')
  assert.equal(staged.type, 'text/plain')
  assert.equal(rows[0].id, 'attachment-id')
  await assert.rejects(
    attachComposerProjectFile({ api: { readAttachment: async () => ({ ok: false, error: 'File not found.' }) } }),
    /File not found/,
  )
  await assert.rejects(
    attachComposerProjectFile({
      api: { readAttachment: async () => ({ ok: true, base64: btoa('x'), mediaType: 'text/plain' }) },
      onAttachFiles: async () => [],
    }),
    /file_attach_failed/,
  )
  const binary = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0, 255, 128])
  await attachComposerProjectFile({
    api: {
      readAttachment: async () => ({
        ok: true,
        base64: Buffer.from(binary).toString('base64'),
        mediaType: 'application/pdf',
      }),
    },
    filePath: 'docs/guide.pdf',
    onAttachFiles: async (files) => {
      assert.equal(files[0].type, 'application/pdf')
      assert.deepEqual(new Uint8Array(await files[0].arrayBuffer()), binary)
      return [{ id: 'pdf' }]
    },
  })
})

test('a 440 KB draft shows the attachment byte limit without offering an unsupported conversion', () => {
  const text = 'x'.repeat(440 * 1024)
  assert.equal(composerDraftSizeWarning(text, 1_050_000).visible, true)
  assert.equal(composerDraftSizeWarning('Small question', 258_400).visible, false)
  const html = renderToStaticMarkup(
    React.createElement(Draft, {
      composerDraftText: text,
      selectedProvider: 'openai',
      selectedModel: 'gpt-6.1-sol',
      attachDisabled: false,
      onAttachFiles() {},
    }),
  )
  assert.match(html, /composer-large-draft-warning/)
  assert.doesNotMatch(html, /Attach draft as a file/)
  assert.match(html, /64 KiB/)
  assert.match(html, /approximately/)
  assert.ok(html.includes(text))
})

test('staging returns descriptors and prevents a completed attachment from being applied after its thread becomes stale', async () => {
  const previousWindow = globalThis.window,
    previousReader = globalThis.FileReader
  let current = true,
    writes = 0
  globalThis.FileReader = class {
    readAsDataURL() {
      this.onload({ target: { result: 'data:text/plain;base64,eA==' } })
    }
  }
  globalThis.window = {
    addom: {
      attachments: {
        stage: async () => {
          current = false
          return { attachments: [{ attachmentId: 'cached', fileName: 'src/file.txt' }] }
        },
      },
    },
  }
  try {
    const rows = await stageComposerAttachmentFiles({
      activeProjectId: 'project-id',
      activeThreadId: 'thread-id',
      fileAttachmentsEnabled: true,
      files: [new File(['x'], 'src/file.txt', { type: 'text/plain' })],
      isCurrent: () => current,
      setAttachedImages() {
        writes += 1
      },
    })
    assert.deepEqual(rows, [])
    assert.equal(writes, 0)
  } finally {
    globalThis.window = previousWindow
    globalThis.FileReader = previousReader
  }
})

test('text-only attachment selection rejects binary text with localized display-name guidance before staging', async () => {
  const previousWindow = globalThis.window
  let staged = 0
  const notices = []
  globalThis.window = { addom: { attachments: { stage: () => { staged += 1 } } } }
  try {
    for (const file of [
      new File([new Uint8Array([0xff])], 'binary.txt', { type: 'text/plain' }),
      new File(['binary\0text'], 'binary.txt', { type: 'text/plain' }),
      new File(['x'.repeat(64 * 1024 + 1)], 'large.txt', { type: 'text/plain' }),
      new File(['%PDF'], 'file.pdf', { type: 'application/pdf' }),
    ]) {
      await stageComposerAttachmentFiles({ activeProjectId: 'project', activeThreadId: 'thread',
        selectedProvider: 'deepseek', selectedModel: 'deepseek-flash', files: [file],
        t: createRendererTranslator({ locale: 'pt-BR' }), pushNotice: (notice) => notices.push(notice) })
    }
    assert.equal(staged, 0)
    assert.equal(notices.length, 4)
    for (const notice of notices) assert.doesNotMatch(notice.text, /deepseek\/|Remove|retry/)
    assert.match(notices[0].text, /^binary\.txt não foi anexado porque DeepSeek V4.1 Flash não aceita esse formato\.$/)
    assert.match(notices[1].text, /^binary\.txt não foi anexado/)
    assert.match(notices[2].text, /^large\.txt não foi anexado porque excede o limite de 64 KiB para anexos de texto\.$/)
    assert.match(notices[3].text, /^file\.pdf não foi anexado porque DeepSeek V4.1 Flash não aceita esse formato\.$/)
  } finally { globalThis.window = previousWindow }
})

test('a chosen file keeps its place in the sentence', () => {
  const pick = (text, caret) => insertComposerReference(text, resolveComposerReferenceQuery(text, caret), 'src/app.ts')
  assert.deepEqual(pick('It is dark. @ap works it out', 15), { text: 'It is dark. src/app.ts works it out', caret: 22 })
  assert.deepEqual(pick('Look at @ap', 11), { text: 'Look at src/app.ts ', caret: 19 })
  assert.equal(pick('Look at @ap, then stop', 11).text, 'Look at src/app.ts, then stop')
})
