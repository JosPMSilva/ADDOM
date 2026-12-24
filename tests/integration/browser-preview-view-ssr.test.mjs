import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let BrowserPreviewView = null
let useBrowserPreviewStore = null
let normalizeBrowserPreviewState = null

before(async () => {
  BrowserPreviewView = (await ssrLoadRendererModule('/components/chat/BrowserPreviewView.jsx'))?.default || null
  useBrowserPreviewStore = (await ssrLoadRendererModule('/store/useBrowserPreviewStore.js'))?.default || null
  normalizeBrowserPreviewState = (await ssrLoadRendererModule('/components/chat/browser-preview-view-model.mjs')).normalizeBrowserPreviewState
})

after(async () => {
  await closeViteSsrLoader()
})

const button = (html, label) => html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0] || ''

const render = (threadId) => renderToStaticMarkup(React.createElement(BrowserPreviewView, {
  view: { key: `preview:${threadId}`, type: 'preview', threadId, label: 'Preview' },
}))


test('an empty preview offers the address bar and explains that the agent shares the page', () => {
  const html = render('thread-empty')
  assert.match(html, /data-ui="browser-preview-address"/)
  assert.match(html, /aria-label="Page address"/)
  assert.match(html, /placeholder="Enter an address, like localhost:5173"/)
  assert.match(html, /No page open/)
  assert.match(html, /You and the agent see and use the same page\./)
  assert.match(button(html, 'Back'), / disabled=""/)
  assert.match(button(html, 'Reload'), / disabled=""/)
  // Opening the page elsewhere, copying its address and saving it moved into the page menu.
  assert.match(button(html, 'Page actions'), /aria-haspopup="menu"/)
  assert.doesNotMatch(html, /aria-label="Open in your browser"/)
  assert.doesNotMatch(html, /role="application"/)
})

test('an open page shows the page area, its size and scale, and the keyboard hint', () => {
  // Server rendering reads a store's initial state, so the fixture seeds that one.
  useBrowserPreviewStore.getInitialState().statesByThreadId['thread-open'] = normalizeBrowserPreviewState({
    threadId: 'thread-open',
    open: true,
    url: 'http://localhost:5173/',
    title: 'Dev server',
    loading: true,
    canGoBack: true,
    canGoForward: false,
    viewport: { width: 390, height: 844 },
    preset: 'phone',
    error: 'blocked_target',
  })
  const html = render('thread-open')
  assert.match(html, /role="application"/)
  assert.match(html, /aria-label="Web page: Dev server"/)
  assert.match(html, /Keys go to the page\. Press F6 to move to the address bar\./)
  // Keys and IME text enter a real text field inside the page, described by the keyboard hint.
  const field = html.match(/<textarea[^>]*data-ui="browser-preview-input"[^>]*>/)?.[0] || ''
  assert.match(field, /aria-label="Web page: Dev server"/)
  assert.match(field, /aria-describedby="[^"]+"/)
  assert.doesNotMatch(html, /role="application"[^>]*tabindex/)
  assert.match(html, /aria-label="Page size: Phone, shown at 100%"/)
  assert.match(html, /aria-label="Stop loading"/)
  assert.match(html, /aria-busy="true"/)
  assert.match(html, /This address can&#x27;t be opened in the browser\./)
  assert.doesNotMatch(button(html, 'Back'), / disabled=""/)
  assert.match(button(html, 'Forward'), / disabled=""/)
  assert.doesNotMatch(button(html, 'Open in your browser'), / disabled=""/)
})

test('a native page leaves an empty focusable box for the app to draw the page over', () => {
  useBrowserPreviewStore.getInitialState().statesByThreadId['thread-native'] = normalizeBrowserPreviewState({
    threadId: 'thread-native',
    open: true,
    url: 'http://localhost:5173/',
    title: 'Dev server',
    viewport: { width: 390, height: 844 },
    preset: 'phone',
    error: 'blocked_target',
    native: true,
  })
  const html = render('thread-native')
  const box = html.match(/<div[^>]*data-ui="browser-preview-page"[^>]*>/)?.[0] || ''
  assert.match(box, /role="application"/)
  assert.match(box, /tabindex="0"/)
  assert.match(box, /aria-label="Web page: Dev server"/)
  assert.match(box, /aria-describedby="[^"]+"/)
  assert.match(box, /data-native="true"/)
  assert.doesNotMatch(html, /data-ui="browser-preview-input"/)
  assert.doesNotMatch(html, /<img/)
  // A notice over the box would be hidden under the page, so it takes its own row.
  const notice = html.match(/<p[^>]*data-ui="browser-preview-error"[^>]*>/)?.[0] || ''
  assert.match(notice, /shrink-0/)
  assert.doesNotMatch(notice, /absolute/)
  assert.ok(html.indexOf('data-ui="browser-preview-error"') < html.indexOf('data-ui="browser-preview-stage"'))
})

test('a page that failed to load says so in the pane instead of showing the browser error sheet', () => {
  useBrowserPreviewStore.getInitialState().statesByThreadId['thread-failed'] = normalizeBrowserPreviewState({
    threadId: 'thread-failed',
    open: true,
    url: 'http://localhost:5173/',
    viewport: { width: 390, height: 844 },
    error: 'net::ERR_CONNECTION_REFUSED at http://localhost:5173/',
    failed: true,
    native: true,
  })
  const html = render('thread-failed')
  assert.doesNotMatch(html, /data-ui="browser-preview-page"/)
  assert.doesNotMatch(html, /data-ui="browser-preview-error"/)
  const empty = html.slice(html.indexOf('data-ui="browser-preview-empty"'))
  assert.match(empty, /connect to localhost/)
  assert.match(empty, /<button[^>]*>Reload<\/button>/)
})
