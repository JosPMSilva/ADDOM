import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let Modal
before(async () => { Modal = (await ssrLoadRendererModule('/components/chat/BackgroundJobsCompanionView.jsx')).BackgroundJobsPanelBody })
after(async () => { await closeViteSsrLoader() })

test('unverified job ownership disables Stop, hides Stop all and explains why visibly', () => {
  const reason = 'Process ownership could not be verified; stopping is unavailable.'
  const html = renderToStaticMarkup(React.createElement(Modal, { jobs: [{
    id: 'bg-123-1', command: 'Recovered background command', canStop: false, killReason: reason,
  }] }))
  // Nothing can be stopped, so there is no Stop all to offer.
  assert.doesNotMatch(html, />Stop all</)
  assert.match(html, /disabled=""[^>]*aria-label="Stop"/)
  assert.match(html, new RegExp(`>${reason}</p>`))
})

test('a verified job keeps individual and collective stop actions enabled', () => {
  const html = renderToStaticMarkup(React.createElement(Modal, { jobs: [
    { id: 'bg-123-1', command: 'node server.js', canStop: true },
    { id: 'bg-123-2', command: 'npm run watch', canStop: true },
  ] }))
  assert.doesNotMatch(html, /disabled=""[^>]*(?:aria-label="Stop"|>Stop all<)/)
  assert.match(html, />Stop all</)
  assert.match(html, /aria-label="Stop"/)
})
