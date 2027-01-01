import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
let useActions, chatStore, appStore
before(async () => {
  useActions = (await ssrLoadRendererModule('/components/chat/use-chat-panel-composer-actions.mjs')).useChatPanelComposerActions
  chatStore = (await ssrLoadRendererModule('/store/useChatStore.js')).default
  appStore = (await ssrLoadRendererModule('/store/useAppStore.js')).default
})
after(closeViteSsrLoader)

test('recovery compaction dispatches a tool-free command while preserving the draft, attachments and pending context', async () => {
  const originalWindow = globalThis.window
  const streams = []
  let actions, cleared = 0, consumed = 0
  try {
    globalThis.window = { addom: { chat: { stream: (...args) => streams.push(args) } } }
    chatStore.setState({ activeThreadId: 'compact-fixture', chatMode: 'execute' })
    function Probe() {
      actions = useActions({
        activeThreadId: 'compact-fixture', isStreaming: false, selectedProvider: 'deepseek', selectedModel: 'fixture',
        attachedImagesRef: { current: [{ id: 'pending-image', mediaType: 'image/png' }] },
        setAttachedImages: () => { cleared += 1 },
        setComposerDraftText: () => { cleared += 1 },
        consumePendingContextPrefix: () => { consumed += 1 },
        getChatState: () => ({ messages: [{ role: 'user', content: 'Older request' }] }),
      })
      return null
    }
    renderToStaticMarkup(React.createElement(Probe))
    assert.equal(await actions.sendCompactionCommand('/compact', undefined, { preserveComposerContext: true }), true)
    assert.equal(streams.length, 1)
    assert.deepEqual(streams[0][2], [{ role: 'user', content: 'Older request' }])
    assert.equal(streams[0].at(-1).openai.forceManualCompaction, true)
    assert.equal(streams[0].at(-1).openai.commandOnly, true)
    assert.equal(streams[0].at(-1).command.disableTools, true)
    assert.equal(cleared, 0)
    assert.equal(consumed, 0)
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})

test('Cancel preserves the running turn, draft and attachments; confirmation alone can send', async () => {
  const originalWindow = globalThis.window
  try {
    for (const approve of [false, true]) {
      const streams = [], clearedDrafts = [], clearedAttachments = []
      globalThis.window = { addom: { chat: { stream: (...args) => streams.push(args) } } }
      chatStore.setState({ activeThreadId: 'thread-example', chatMode: 'execute' })
      const attachments = { current: [{ id: 'image-example', mediaType: 'image/png', dataUrl: 'data:image/png;base64,ZXhhbXBsZQ==', fileName: 'example.png' }] }
      let actions
      function Probe() {
        actions = useActions({
          activeThreadId: 'thread-example', isStreaming: true, canSend: true,
          selectedProvider: 'example-provider', selectedModel: 'example-model',
          fileAttachmentsEnabled: true, imageAttachmentsEnabled: true,
          composerBlocksRef: { current: [] }, composerDraftTextRef: { current: '/review' }, attachedImagesRef: attachments,
          setComposerDraftText: (value) => clearedDrafts.push(value), setAttachedImages: (value) => clearedAttachments.push(value),
        })
        return null
      }
      renderToStaticMarkup(React.createElement(Probe))
      const sending = actions.send()
      assert.equal(streams.length, 0)
      assert.equal(clearedDrafts.length, 0)
      assert.equal(clearedAttachments.length, 0)
      assert.equal(appStore.getState().confirmDialog?.confirmLabel, 'Stop and send')
      appStore.getState().resolveConfirmDialog(approve)
      await sending
      assert.equal(streams.length, approve ? 1 : 0)
      assert.equal(clearedDrafts.length, approve ? 1 : 0)
      assert.equal(clearedAttachments.length, approve ? 1 : 0)
    }
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
    appStore.getState().clearConfirmDialog()
  }
})
