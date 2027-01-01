import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { createReplyQuoteBlock, createTextComposerBlock } from '../../src/renderer/components/chat/composer-segments.mjs'

let useDraftState
let usePromptHistory
before(async () => {
  useDraftState = (await ssrLoadRendererModule('/components/chat/use-chat-panel-composer-draft-state.mjs')).useChatPanelComposerDraftState
  usePromptHistory = (await ssrLoadRendererModule('/components/chat/use-composer-prompt-history.mjs')).useComposerPromptHistory
})
after(closeViteSsrLoader)

const role = { id: 'reviewer', name: 'Reviewer' }

function messageBox({ messages = [] } = {}) {
  let draft
  let history
  const attachedImagesRef = { current: [] }
  function Probe() {
    draft = useDraftState({})
    history = usePromptHistory({
      ...draft,
      attachedImagesRef,
      setAttachedImages: (next) => { attachedImagesRef.current = next },
      // No window here to focus in.
      setComposerFromMarkdownText: (text, options) => draft.setComposerFromMarkdownText(text, { ...options, focusComposer: false }),
      getChatState: () => ({ messages }),
    })
    return null
  }
  renderToStaticMarkup(React.createElement(Probe))
  const press = (key) => {
    const value = draft.composerDraftTextRef.current
    return history.handleArrowKey({ key, target: { value, selectionStart: value.length, selectionEnd: value.length }, preventDefault() {} })
  }
  return { draft, press }
}

test('a message brought back to edit joins the draft and leaves its chips and roles', () => {
  const { draft } = messageBox()
  draft.setComposerBlocks([createTextComposerBlock('a long paste'), createReplyQuoteBlock({ quote: 'as said', text: 'why?' })])
  draft.setComposerRoleTargets([role])
  draft.setComposerDraftText('Look at this')
  draft.setComposerFromMarkdownText('And run the tests', { append: true })
  assert.equal(draft.composerDraftTextRef.current, 'Look at this\n\nAnd run the tests')
  assert.deepEqual(draft.composerBlocksRef.current.map((block) => block.type), ['text', 'reply_quote'])
  assert.equal(draft.composerRoleTargetsRef.current.length, 1)
  // Without it the message takes the place of the draft.
  draft.setComposerFromMarkdownText('Only this')
  assert.deepEqual([draft.composerDraftTextRef.current, draft.composerBlocksRef.current.length, draft.composerRoleTargetsRef.current.length], ['Only this', 0, 0])
})

test('Up walks the history from an empty box, never over a role chosen for the next message', () => {
  const messages = [{ id: 'a', role: 'user', content: 'First' }, { id: 'b', role: 'user', content: 'Second' }]
  const { draft, press } = messageBox({ messages })
  draft.setComposerRoleTargets([role])
  assert.equal(press('ArrowUp'), false)
  assert.equal(draft.composerRoleTargetsRef.current.length, 1)

  draft.setComposerRoleTargets([])
  assert.equal(press('ArrowUp'), true)
  assert.equal(press('ArrowUp'), true)
  assert.equal(draft.composerDraftTextRef.current, 'First')
  // A role added to a recalled message makes it the user's own again.
  draft.setComposerRoleTargets([role])
  assert.equal(press('ArrowDown'), false)
  assert.equal(draft.composerRoleTargetsRef.current.length, 1)
})
