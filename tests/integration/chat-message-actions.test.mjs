import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let useActions, MessageBubble, appStore, chatStore
before(async () => {
  useActions = (await ssrLoadRendererModule('/components/chat/use-chat-panel-composer-actions.mjs'))
    .useChatPanelComposerActions
  MessageBubble = (await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')).MessageBubble
  appStore = (await ssrLoadRendererModule('/store/useAppStore.js')).default
  chatStore = (await ssrLoadRendererModule('/store/useChatStore.js')).default
})
after(closeViteSsrLoader)
const messages = [
  { id: 'first-user', role: 'user', content: 'Earlier question' },
  { id: 'first-answer', role: 'assistant', status: 'done', content: 'Earlier answer' },
  {
    id: 'last-user',
    role: 'user',
    content: [
      { type: 'text', text: 'Explain this image' },
      { type: 'image', kind: 'image', attachmentId: 'image-ref', mediaType: 'image/png', filename: 'diagram.png' },
    ],
  },
  { id: 'last-answer', role: 'assistant', status: 'done', content: '**Latest answer**' },
]
function probe(options = {}) {
  let actions
  function Probe() {
    actions = useActions({
      activeThreadId: 'thread-fixture',
      selectedProvider: 'anthropic',
      selectedModel: 'fixture',
      fileAttachmentsEnabled: true,
      imageAttachmentsEnabled: true,
      getChatState: () => ({ messages }),
      ...options,
    })
    return null
  }
  renderToStaticMarkup(React.createElement(Probe))
  return actions
}
test('messages accurately name actions that create a new message', () => {
  const user = renderToStaticMarkup(React.createElement(MessageBubble, { message: messages[0], onEdit: () => {} }))
  assert.match(user, /title="Copy" aria-label="Copy"/)
  assert.match(user, /data-icon="copy"/)
  // Edit is a pencil icon; its name and tooltip keep the full wording.
  assert.match(user, /<button type="button" class="inline-flex size-6[^"]*" aria-label="Edit as new message" title="Edit as new message"><svg [^>]*data-icon="pencil-simple"/)
  const reply = renderToStaticMarkup(
    React.createElement(MessageBubble, { message: messages[3], onRetry: () => {}, canRetry: true }),
  )
  assert.match(reply, /aria-label="Retry"/)
  assert.doesNotMatch(
    renderToStaticMarkup(
      React.createElement(MessageBubble, { message: messages[3], onRetry: () => {}, canRetry: false }),
    ),
    /aria-label="Retry"/,
  )
  assert.doesNotMatch(
    renderToStaticMarkup(React.createElement(MessageBubble, { message: { ...messages[3], status: 'streaming' } })),
    /aria-label="Copy"/,
  )
})
test('message actions reveal on desktop hover and keyboard focus, while touch retains visible 24 px targets', async () => {
  const { readFile } = await import('node:fs/promises')
  const html = renderToStaticMarkup(React.createElement(MessageBubble, { message: messages[0], onEdit: () => {} }))
  const css = await readFile('src/renderer/styles/chat-turn-shell.css', 'utf8')
  assert.match(html, /data-ui="chat-message"/)
  assert.match(css, /\[data-ui='message-actions'\] button\s*\{[^}]*min-width: 24px;[^}]*min-height: 24px;/)
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)/)
  assert.match(css, /\[data-ui='chat-message'\] \[data-ui='message-actions'\]\s*\{\s*opacity: 0;/)
  assert.match(css, /\[data-ui='chat-message'\]:hover \[data-ui='message-actions'\]/)
  assert.match(css, /\[data-ui='chat-message'\]:focus-within \[data-ui='message-actions'\]\s*\{\s*opacity: 1;/)
  assert.doesNotMatch(css, /\[data-ui='message-actions'\][^{]*\{[^}]*(?:display: none|visibility: hidden)/)
})
test('user message text keeps typed operators without font ligature substitutions', async () => {
  const { readFile } = await import('node:fs/promises')
  const content = '()=>console.log(value !== null)'
  const html = renderToStaticMarkup(React.createElement(MessageBubble, { message: { ...messages[0], content } }))
  const css = await readFile('src/renderer/styles/chat-turn-shell.css', 'utf8')
  assert.match(html, /chat-typo-user-body/)
  assert.match(html, /\(\)=&gt;console\.log\(value !== null\)/)
  assert.match(css, /\.chat-typo-user-body,[\s\S]*?\.chat-typo-user-body code,[\s\S]*?\.chat-typo-user-body pre\s*\{[^}]*font-variant-ligatures: none;[^}]*font-feature-settings: 'liga' 0, 'calt' 0;/)
  const code = renderToStaticMarkup(React.createElement(MessageBubble, {
    message: { ...messages[0], content: '`()=>console.log(value !== null)`' },
  }))
  assert.match(code, /<code[^>]*>/)
  assert.match(code, /\(\)=&gt;console\.log\(value !== null\)/)
})
test('editing restores the original text and attachment references to the composer', async () => {
  let text, attachments
  const actions = probe({
    setComposerFromMarkdownText: (value) => {
      text = value
    },
    setAttachedImages: (value) => {
      attachments = value
    },
  })
  assert.equal(typeof actions.handleEditMessage, 'function')
  assert.equal(await actions.handleEditMessage(messages[2]), true)
  assert.equal(text, 'Explain this image')
  assert.equal(attachments[0].attachmentId, 'image-ref')
  assert.equal(attachments[0].fileName, 'diagram.png')
})
test('retry sends the original multimodal prompt with current history, without clearing a draft or rewriting messages', () => {
  const originalWindow = globalThis.window
  const streams = []
  let clears = 0
  try {
    globalThis.window = { addom: { chat: { stream: (...args) => streams.push(args) } } }
    const actions = probe({
      setAttachedImages: () => {
        clears += 1
      },
      setComposerDraftText: () => {
        clears += 1
      },
      consumePendingContextPrefix: () => {
        clears += 1
      },
    })
    assert.equal(typeof actions.handleRetryMessage, 'function')
    assert.equal(actions.handleRetryMessage(messages[3]), true)
    assert.equal(streams.length, 1)
    assert.deepEqual(
      streams[0][2].map((row) => row.content),
      [...messages, messages[2]].map((row) => row.content),
    )
    assert.equal(clears, 0)
    assert.equal(messages.length, 4)
    assert.equal(actions.handleRetryMessage(messages[1]), false)
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})
test('the header Retry resends the newest prompt when the stopped turn saved no reply', () => {
  const originalWindow = globalThis.window
  const streams = []
  try {
    globalThis.window = { addom: { chat: { stream: (...args) => streams.push(args) } } }
    const replyless = messages.slice(0, 3)
    assert.equal(probe({ getChatState: () => ({ messages: replyless }) }).handleRetryMessage(null), true)
    assert.equal(streams.length, 1)
    assert.deepEqual(streams[0][2].at(-1).content, messages[2].content)
    assert.equal(probe({ getChatState: () => ({ messages: replyless }) }).handleRetryMessage(), true)
    const command = [...messages.slice(0, 2), { id: 'cmd', role: 'user', content: '/compact' }]
    assert.equal(probe({ getChatState: () => ({ messages: command }) }).handleRetryMessage(null), false)
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})
test('empty-composer ArrowUp recalls the latest prompt without sending; blocks and nonempty drafts keep their keys', async () => {
  for (const [draft, blocks, shouldRecall] of [
    ['', [], true],
    ['unsent', [], false],
    ['', [{ type: 'code', text: 'unsent code' }], false],
  ]) {
    let recalled,
      prevented = 0
    const actions = probe({
      composerDraftTextRef: { current: draft },
      composerBlocksRef: { current: blocks },
      setComposerFromMarkdownText: (value) => {
        recalled = value
      },
    })
    await actions.handleKeyDown(
      {
        key: 'ArrowUp',
        preventDefault: () => {
          prevented += 1
        },
      },
      { editorKind: 'draft' },
    )
    assert.equal(prevented, shouldRecall ? 1 : 0)
    assert.equal(recalled, shouldRecall ? 'Explain this image' : undefined)
  }
})

test('editing preserves an existing draft on Cancel and cannot apply a decision to a different thread', async () => {
  for (const [approve, activeThread] of [
    [false, 'thread-fixture'],
    [true, 'different-thread'],
    [true, 'thread-fixture'],
  ]) {
    let changes = 0
    chatStore.setState({ activeThreadId: 'thread-fixture' })
    const actions = probe({
      composerDraftTextRef: { current: 'My unsent draft' },
      setComposerFromMarkdownText: () => {
        changes += 1
      },
      setAttachedImages: () => {
        changes += 1
      },
    })
    const editing = actions.handleEditMessage(messages[0])
    assert.equal(changes, 0)
    assert.equal(appStore.getState().confirmDialog?.title, 'Replace current draft?')
    chatStore.setState({ activeThreadId: activeThread })
    appStore.getState().resolveConfirmDialog(approve)
    assert.equal(await editing, approve && activeThread === 'thread-fixture')
    assert.equal(changes, approve && activeThread === 'thread-fixture' ? 2 : 0)
  }
})

test('active turns block Edit and Retry', async () => {
  let changes = 0
  const actions = probe({
    isStreaming: true,
    setComposerFromMarkdownText: () => {
      changes += 1
    },
  })
  assert.equal(await actions.handleEditMessage(messages[0]), false)
  assert.equal(actions.handleRetryMessage(messages[3]), false)
  assert.equal(changes, 0)
})

test('Up and Down walk through earlier messages, also while a turn runs, and back to the empty box', () => {
  const composerDraftTextRef = { current: '' }
  const composerBlocksRef = { current: [] }
  const attachedImagesRef = { current: [] }
  const actions = probe({
    isStreaming: true,
    composerDraftTextRef,
    composerBlocksRef,
    attachedImagesRef,
    setComposerFromMarkdownText: (value) => { composerDraftTextRef.current = value },
    setAttachedImages: (value) => { attachedImagesRef.current = value },
  })
  const press = (key) => actions.handleKeyDown({ key, preventDefault() {}, stopPropagation() {} }, { editorKind: 'draft' })
  press('ArrowUp')
  assert.equal(composerDraftTextRef.current, 'Explain this image')
  assert.equal(attachedImagesRef.current[0].attachmentId, 'image-ref')
  press('ArrowUp')
  assert.equal(composerDraftTextRef.current, 'Earlier question')
  assert.deepEqual(attachedImagesRef.current, [])
  press('ArrowUp')
  assert.equal(composerDraftTextRef.current, 'Earlier question')
  press('ArrowDown')
  assert.equal(composerDraftTextRef.current, 'Explain this image')
  press('ArrowDown')
  assert.equal(composerDraftTextRef.current, '')
  assert.deepEqual(attachedImagesRef.current, [])
  press('ArrowUp')
  // Once edited, the text is the user's own.
  composerDraftTextRef.current = 'Explain this image again'
  press('ArrowUp')
  assert.equal(composerDraftTextRef.current, 'Explain this image again')
})

test('Ctrl+S sets the whole draft aside and brings it back in an empty box', () => {
  const draft = { text: 'Half a thought', blocks: [{ id: 'chip', type: 'text', text: 'pasted' }], roles: [{ name: 'Reviewer' }], images: [{ id: 'img' }] }
  const composerDraftTextRef = { current: draft.text }
  const composerBlocksRef = { current: draft.blocks }
  const composerRoleTargetsRef = { current: draft.roles }
  const attachedImagesRef = { current: draft.images }
  let handled = 0
  const actions = probe({
    composerDraftTextRef,
    composerBlocksRef,
    composerRoleTargetsRef,
    attachedImagesRef,
    setComposerFromMarkdownText: (value) => { composerDraftTextRef.current = value },
    setComposerDraftText: (value, { roleTargets } = {}) => { composerDraftTextRef.current = value; composerRoleTargetsRef.current = roleTargets },
    setComposerBlocks: (value) => { composerBlocksRef.current = value },
    setAttachedImages: (value) => { attachedImagesRef.current = value },
  })
  const press = () => actions.handleKeyDown(
    { key: 's', code: 'KeyS', ctrlKey: true, preventDefault() { handled += 1 }, stopPropagation() {} }, { editorKind: 'draft' })
  const now = () => ({ text: composerDraftTextRef.current, blocks: composerBlocksRef.current, roles: composerRoleTargetsRef.current, images: attachedImagesRef.current })
  press()
  assert.deepEqual(now(), { text: '', blocks: [], roles: [], images: [] })
  press()
  assert.deepEqual(now(), draft)
  assert.equal(handled, 2)
  // Choosing an earlier message sets the draft aside first, so it is not lost.
  actions.promptHistory.pick({ id: 'x', text: 'Older', attachments: [], roleTargets: [] })
  assert.deepEqual(now(), { text: 'Older', blocks: [], roles: [], images: [] })
  composerDraftTextRef.current = ''
  press()
  assert.deepEqual(now(), draft)
})

test('retry preserves an attachment-only prompt without depending on pending composer attachments', () => {
  const originalWindow = globalThis.window
  const streams = []
  const attachmentPrompt = { ...messages[2], content: [messages[2].content[1]] }
  try {
    globalThis.window = { addom: { chat: { stream: (...args) => streams.push(args) } } }
    const actions = probe({ getChatState: () => ({ messages: [attachmentPrompt, messages[3]] }) })
    assert.equal(actions.handleRetryMessage(messages[3]), true)
    assert.deepEqual(streams[0][2].at(-1).content, attachmentPrompt.content)
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})

test('retry does not send incompatible attachments after selecting a different model', () => {
  let notices = 0
  const actions = probe({
    imageAttachmentsEnabled: false,
    pushNotice: (notice) => {
      assert.equal(notice.type, 'warning')
      notices += 1
    },
  })
  assert.equal(actions.handleRetryMessage(messages[3]), false)
  assert.equal(notices, 1)
})

test('a header retry is bound to its saved request instead of the latest older prompt', () => {
  const originalWindow = globalThis.window
  const streams = []
  try {
    globalThis.window = { addom: { chat: { stream: (...args) => streams.push(args) } } }
    const prompt = { ...messages[2], streamMeta: { turnId: 'old' } }
    const actions = probe({ getChatState: () => ({ messages: [prompt] }) })
    assert.equal(actions.handleRetryMessage(null, { turnId: 'new' }), false)
    assert.equal(streams.length, 0)
    assert.equal(actions.handleRetryMessage(null, { turnId: 'old' }), true)
    assert.deepEqual(streams[0][2].at(-1).content, prompt.content)
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})

test('message action callbacks reach the memoized timeline and composer actions', async () => {
  const { readFile } = await import('node:fs/promises')
  const panel = await readFile('src/renderer/components/ChatPanel.jsx', 'utf8')
  const view = await readFile('src/renderer/components/chat/ChatPanelView.jsx', 'utf8')
  const timeline = await readFile('src/renderer/components/chat/ChatPanelTimelineArea.jsx', 'utf8')
  // The memoized turn row builds the bubble from the callbacks the timeline passes on.
  const turnBlocks = await readFile('src/renderer/components/chat/TimelineTurnBlocks.jsx', 'utf8')
  assert.match(panel, /handleEditMessage, handleRetryMessage,/)
  assert.match(view, /onEditMessage=\{handleEditMessage\} onRetryMessage=\{handleRetryMessage\}/)
  assert.match(timeline, /onEditMessage=\{onEditMessage\}\s+onRetryMessage=\{onRetryMessage\}/)
  assert.match(turnBlocks, /onEdit=\{onEditMessage\} onRetry=\{onRetryMessage\}/)
})
test('the hover row mirrors its message: time on the outer edge, copy on the inner end', () => {
  const at = Date.now() - 60_000
  const order = (html, names) => names.map((name) => html.indexOf(name))
  const prompt = renderToStaticMarkup(React.createElement(MessageBubble, { message: { ...messages[0], createdAt: at }, onEdit: () => {} }))
  const [copyAt, editAt, timeAt] = order(prompt, ['aria-label="Copy"', 'aria-label="Edit as new message"', 'data-ui="message-time"'])
  assert.ok(copyAt > 0 && copyAt < editAt && editAt < timeAt, 'prompt row: copy, edit, time')
  assert.match(prompt, /class="[^"]*-mr-1\.5 justify-end"[^>]*data-ui="message-actions"/)
  // Figures and capitals read larger than the lowercase labels, so the time is one step smaller.
  assert.match(prompt, /<time [^>]*class="inline-flex h-6 items-center rounded-md px-1\.5 text-\[11px\] leading-none text-text-tertiary" data-ui="message-time"/)
  assert.doesNotMatch(prompt, /tabular-nums/)
  const reply = renderToStaticMarkup(React.createElement(MessageBubble, {
    message: { ...messages[1], createdAt: at },
  }))
  const [replyTime, replyCopy] = order(reply, ['data-ui="message-time"', 'aria-label="Copy"'])
  assert.ok(replyTime > 0 && replyTime < replyCopy, 'reply row: time, copy')
})

test('a reply has one line under it: its changed files, then its time and copy', () => {
  const html = renderToStaticMarkup(React.createElement(MessageBubble, {
    message: { ...messages[1], createdAt: Date.now() - 60_000 }, turnChanges: React.createElement('i', null, '1 file'),
  }))
  assert.match(html, /data-ui="message-footer"><i>1 file<\/i><div [^>]*data-ui="message-actions"/)
  assert.equal(html.match(/data-ui="message-actions"/g).length, 1)
})
