import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let QuestionUserCard = null
let shouldSubmitQuestionAnswer = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/QuestionUserCard.jsx')
  const keys = await ssrLoadRendererModule('/components/chat/question-answer-keys.mjs')
  QuestionUserCard = mod?.default || null
  shouldSubmitQuestionAnswer = keys?.shouldSubmitQuestionAnswer || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('QuestionUserCard calm chrome: no badge cluster, quiet options, ink well, Send + enter chip', () => {
  assert.equal(typeof QuestionUserCard, 'function')

  const html = renderToStaticMarkup(React.createElement(QuestionUserCard, {
    request: {
      header: 'Pick a package manager',
      question: 'Which package manager should I use for this install?',
      options: [
        { id: 'npm', label: 'npm', description: 'Matches the lockfile.', recommended: true },
        { id: 'pnpm', label: 'pnpm', description: 'Needs a new lockfile.' },
      ],
    },
  }))

  assert.match(html, /data-ui="chat-question-user-card"/)
  assert.match(html, /data-tone="warning"/)
  assert.match(html, /<section[^>]*border-surface-border bg-surface-panel\b/)
  assert.doesNotMatch(html, /text-warning-soft/)
  assert.match(html, /Which package manager/)

  assert.doesNotMatch(html, /Clarification Needed/)
  assert.doesNotMatch(html, /Waiting for you/i)
  assert.doesNotMatch(html, /border-success-border bg-success-bg/)
  assert.doesNotMatch(html, /Send a quick answer here/)

  assert.match(html, /Recommended/)
  assert.match(html, /data-ui="chat-question-user-option"/)
  assert.match(html, /aria-pressed="true"/)
  assert.match(html, /Write my own answer/)
  assert.match(html, /data-icon="check"/)
  assert.doesNotMatch(html, /<textarea/)
  assert.match(html, /data-ui="chat-question-user-submit"/)
  assert.match(html, /data-ui="approval-shortcut-enter"/)
  assert.match(html, /Send(?! Answer)/)
  // Send takes the quiet Allow fill and sits beside the answer box, below the options.
  assert.doesNotMatch(html, /bg-accent-hover/)
  const sendClass = html.match(/class="([^"]*)" title="Send answer \(Enter\)"/)?.[1] || ''
  assert.match(sendClass, /bg-text-primary\/8/)
  assert.doesNotMatch(sendClass, /bg-transparent|muted-strong/)
  assert.ok(html.lastIndexOf('data-ui="chat-question-user-option"') < html.indexOf('data-ui="chat-question-user-submit"'))
  // The recommendation is a tag beside the name, and the description is under both.
  assert.match(html, />npm<\/span><span class="ml-2[^"]*">Recommended<\/span><span class="[^"]*block[^"]*">Matches the lockfile\.</)
})

test('QuestionUserCard without a header leads with the question', () => {
  const html = renderToStaticMarkup(React.createElement(QuestionUserCard, {
    request: {
      question: 'Posso criar um ficheiro de boas-vindas?',
      options: [
        { id: 'yes', label: 'Sim, cria' },
        { id: 'no', label: 'Não, outro nome' },
      ],
    },
  }))

  assert.match(html, /Posso criar um ficheiro/)
  assert.doesNotMatch(html, /<h2/)
  assert.doesNotMatch(html, /font-semibold/)
  assert.match(html, /chat-typo-exec-row-label font-medium text-text-primary/)
  assert.match(html, /Sim, cria/)
})

test('QuestionUserCard opens the answer box immediately for free text and offers it alongside named choices', () => {
  const html = renderToStaticMarkup(React.createElement(QuestionUserCard, {
    request: {
      question: 'How should the import resolve conflicts?',
      options: [
        { id: 'custom', label: 'Custom rules', recommended: true },
      ],
    },
  }))

  assert.match(html, /Write my own answer/)
  assert.equal(html.split('data-ui="chat-question-user-submit"').length, 2)
  const free = renderToStaticMarkup(React.createElement(QuestionUserCard, { request: { question: 'Where?' } }))
  assert.match(free, /data-ui="chat-question-user-answer"/)
  assert.match(free, /rows="1"[^>]*class="[^"]*min-h-6 [^"]*field-sizing-content/)
  assert.doesNotMatch(free, /Write my own answer/)
})

test('QuestionUserCard does not submit Enter while an IME composition is active', () => {
  assert.equal(typeof shouldSubmitQuestionAnswer, 'function')
  assert.equal(shouldSubmitQuestionAnswer({ key: 'Enter', isComposing: true }), false)
  assert.equal(shouldSubmitQuestionAnswer({ key: 'Enter', nativeEvent: { isComposing: true } }), false)
  assert.equal(shouldSubmitQuestionAnswer({ key: 'Enter', keyCode: 229 }), false)
  assert.equal(shouldSubmitQuestionAnswer({ key: 'Enter' }), true)
  assert.equal(shouldSubmitQuestionAnswer({ key: 'Enter', shiftKey: true }), false)
})
