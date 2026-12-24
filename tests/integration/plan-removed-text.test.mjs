import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let components = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/final-document/final-answer-markdown-components.jsx')
  components = mod.createFinalAnswerMarkdownComponents()
})

after(async () => {
  await closeViteSsrLoader()
})

const render = (text, removed = 'true') => renderToStaticMarkup(
  React.createElement(components.del, removed ? { 'data-plan-removed': removed } : {}, text))

test('a few removed words show in full, with nothing to press', () => {
  assert.equal(render('set,'), '<del data-plan-removed="true">set,</del>')
})

test('a long removed passage shows its opening and a button for the rest', () => {
  const passage = `Opening words of the passage ${'and more of it '.repeat(30)}LAST`
  const html = render(passage)
  assert.match(html, /<del data-plan-removed="true">Opening words of the passage [^<]{40,110}…<\/del>/)
  assert.doesNotMatch(html, /LAST/)
  assert.match(html, /<button type="button" aria-expanded="false"[^>]*>Show removed text<\/button>/)
})

test('text struck through by the author is left alone, however long', () => {
  const passage = 'an old idea '.repeat(40)
  assert.equal(render(passage, ''), `<del>${passage}</del>`)
})
