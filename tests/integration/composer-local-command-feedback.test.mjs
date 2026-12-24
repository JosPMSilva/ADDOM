import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { applySlashCommandSelection, resolveSlashCommandMenuState } from '../../src/renderer/components/chat/slash-command-registry.mjs'
import { parseDirectAgentCommand } from '../../src/renderer/components/chat/direct-agent-command-parser.mjs'
let useActions
before(async () => {
  useActions = (await ssrLoadRendererModule('/components/chat/use-chat-panel-composer-actions.mjs'))
    .useChatPanelComposerActions
})
after(closeViteSsrLoader)
function probe(draft, callbacks = {}) {
  let actions
  function Probe() {
    actions = useActions({
      activeThreadId: 'command-fixture',
      projectFolder: 'C:/workspace/project',
      selectedProvider: 'openai',
      selectedModel: 'gpt-6.1-sol',
      canSend: true,
      composerDraftTextRef: { current: draft },
      composerBlocksRef: { current: [] },
      ...callbacks,
    })
    return null
  }
  renderToStaticMarkup(React.createElement(Probe))
  return actions
}
test('invalid and unavailable compaction commands preserve the draft and never create a turn', async () => {
  const originalWindow = globalThis.window
  try {
    for (const draft of ['/compact please', '/compact-threshold 180000 :: Continue']) {
      let mutations = 0
      globalThis.window = {
        addom: {
          chat: {
            stream: () => {
              mutations += 1
            },
          },
        },
      }
      const actions = probe(draft, {
        setComposerDraftText: () => {
          mutations += 1
        },
        setComposerBlocks: () => {
          mutations += 1
        },
        addUserMessage: () => {
          mutations += 1
        },
        addAssistantPlaceholder: () => {
          mutations += 1
        },
      })
      await actions.send()
      assert.equal(mutations, 0, draft)
    }
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})
test('/pipeline and /pipeline list open the workflows in the slash menu without a model request', async () => {
  for (const text of ['/pipeline', '/pipeline list']) {
    let streams = 0, echoed = 0, draft = null
    const originalWindow = globalThis.window
    globalThis.window = { addom: { chat: { stream: () => { streams += 1 } } } }
    try {
      const actions = probe(text, {
        addUserMessage: () => { echoed += 1; return 'user' },
        setComposerFromMarkdownText: (value) => { draft = value },
      })
      await actions.send()
      assert.equal(streams, 0)
      assert.equal(echoed, 0)
      assert.equal(draft, '/pipeline ')
    } finally {
      if (originalWindow === undefined) delete globalThis.window
      else globalThis.window = originalWindow
    }
  }
})

test('the slash menu lists workflows after "/pipeline ", filters them, and inserts the chosen command', () => {
  const workflows = [
    { id: 'debug-fix', name: 'Debug → Fix', description: 'Find and fix.', steps: [{}, {}] },
    { id: 'analyze-document', name: 'Analyze → Document', steps: [{}] },
  ]
  const state = (draftText) => resolveSlashCommandMenuState({ draftText, workflows })
  assert.deepEqual(state('/pipeline ').items.map((item) => item.workflowId), ['debug-fix', 'analyze-document'])
  assert.deepEqual(state('/pipeline deb').items.map((item) => item.workflowId), ['debug-fix'])
  assert.equal(state('/pipeline debug-fix').open, false)
  assert.equal(state('/pipeline debug-fix auth').open, false)
  const item = state('/pipeline ').items[0]
  assert.equal(item.stepCount, 2)
  assert.equal(applySlashCommandSelection({ draftText: '/pipeline ', command: item }), '/pipeline debug-fix ')
})

test('unknown agent feedback lists role names without internal ids', () => {
  const result = parseDirectAgentCommand('/agent Nobody :: Review this', [{ id: 'internal-role-id', name: 'Reviewer' }])
  assert.match(result.message, /Available roles: Reviewer/)
  assert.doesNotMatch(result.message, /internal-role-id/)
})

test('invalid commands and a local list never interrupt an active turn', async () => {
  for (const text of ['/compact please', '/pipeline list']) {
    let mutations = 0
    const actions = probe(text, {
      isStreaming: true,
      setComposerDraftText: () => {
        mutations += 1
      },
      addAssistantPlaceholder: () => {
        mutations += 1
      },
    })
    await actions.send()
    assert.equal(mutations, 0)
  }
})
