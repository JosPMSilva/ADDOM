import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(() => closeViteSsrLoader())

async function render(question) {
  const { BrowserPageQuestion } = await ssrLoadRendererModule('/components/chat/BrowserPageRequests.jsx')
  return renderToStaticMarkup(React.createElement(BrowserPageQuestion, { question: { id: 'q', site: 'example.com', ...question }, onAnswer() {} }))
}

test('a message the page wrote comes first and is signed with the page address', async () => {
  for (const type of ['alert', 'confirm', 'prompt']) {
    const html = await render({ type, message: 'What is your name?', value: '' })
    const message = html.indexOf('What is your name?')
    const site = html.indexOf('>example.com<')
    assert.ok(message >= 0 && site > message, type)
  }
})

test('leaving a page is a question from the app, so it carries no address', async () => {
  const html = await render({ type: 'leave' })
  assert.match(html, />Leave this page\?</)
  assert.match(html, />Changes you made may not be saved\.</)
  assert.doesNotMatch(html, /example\.com/)
})

test('an empty panel shows its own close button only when it is given one', async () => {
  const { default: Header } = await ssrLoadRendererModule('/components/chat/ChatCompanionAreaHeader.jsx')
  const html = (props) => renderToStaticMarkup(React.createElement(Header, { empty: true, ...props }))
  assert.doesNotMatch(html({}), /Hide panel/)
  assert.match(html({ onHidePanel() {} }), /Hide panel/)
})
