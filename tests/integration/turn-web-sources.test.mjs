import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { collectTurnWebSources } from '../../src/renderer/components/chat/turn-web-sources.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let MessageBubble
before(async () => { MessageBubble = (await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')).MessageBubble })
after(closeViteSsrLoader)

const search = (output, extra = {}) => ({ type: 'result', toolName: 'web_search', output, ...extra })
const activities = [
  search({ action: { type: 'search', query: 'moon' }, sources: [
    { type: 'url', url: 'https://www.example.org/moon/?utm_source=openai' }, { type: 'url', url: 'https://example.net/tides' },
    { type: 'url', url: 'https://example.net/tides#today' }, { type: 'url', url: 'javascript:alert(1)' }, { type: 'api', name: 'weather' },
  ] }),
  search({ action: { type: 'openPage', url: 'https://www.example.org/moon/#phases' } }),
  search({ action: { type: 'findInPage', url: 'https://www.example.org/moon/', pattern: 'new' } }),
  search({ action: { type: 'openPage', url: 'https://example.com/gone' } }, { isError: true }),
  { type: 'result', toolName: 'read_file', output: { sources: [{ url: 'https://example.com/other' }] } },
]

test('a turn lists each page its web searches opened once, apart from the other results', () => {
  const { opened, found } = collectTurnWebSources(activities)
  assert.deepEqual(opened.map((source) => source.url), ['https://www.example.org/moon/'])
  assert.deepEqual(found.map((source) => source.url), ['https://example.net/tides'])
  assert.equal(opened[0].host + opened[0].path, 'example.org/moon')
})

test('an answer that used the web shows its sources, and one that did not shows none', () => {
  const message = { id: 'answer', role: 'assistant', status: 'done', content: 'New moon on Friday.' }
  const render = (props) => renderToStaticMarkup(React.createElement(MessageBubble, { message, ...props }))
  assert.match(render({ turnActivities: activities }), /data-ui="turn-web-sources".*aria-expanded="false".*Sources/s)
  assert.doesNotMatch(render({ turnActivities: [activities.at(-1)] }), /turn-web-sources/)
  assert.doesNotMatch(render({ turnActivities: activities, message: { ...message, status: 'streaming' } }), /turn-web-sources/)
})
