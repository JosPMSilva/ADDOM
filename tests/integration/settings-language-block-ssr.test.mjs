import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let LanguageBlock = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/settings/SettingsBlocks.jsx')
  LanguageBlock = mod?.LanguageBlock || null
})

after(async () => {
  await closeViteSsrLoader()
})

function renderLanguageBlock(props = {}) {
  assert.equal(typeof LanguageBlock, 'function')
  return renderToStaticMarkup(React.createElement(LanguageBlock, {
    uiLocale: 'en',
    onChangeUiLocale: () => {},
    ...props,
  }))
}

test('LanguageBlock exposes shipped release locales in the selector', () => {
  const html = renderLanguageBlock({ uiLocale: 'pt-BR' })

  assert.equal((html.match(/<option\b/g) || []).length, 16)
  assert.match(html, /<option[^>]*>System default<\/option>/)
  assert.match(html, /<option[^>]*>English<\/option>/)
  assert.match(html, /<option[^>]*>Español<\/option>/)
  assert.match(html, /<option[^>]*>Português \(Brasil\)<\/option>/)
  assert.match(html, /<option[^>]*>Français<\/option>/)
  assert.match(html, /<option[^>]*>Deutsch<\/option>/)
  assert.match(html, /<option[^>]*>日本語<\/option>/)
  assert.match(html, /<option[^>]*>简体中文<\/option>/)
  assert.match(html, /<option[^>]*>한국어<\/option>/)
  assert.match(html, /<option[^>]*>Italiano<\/option>/)
  assert.match(html, /<option[^>]*>Nederlands<\/option>/)
  assert.match(html, /<option[^>]*>Polski<\/option>/)
  assert.match(html, /<option[^>]*>Türkçe<\/option>/)
  assert.match(html, /<option[^>]*>Українська<\/option>/)
  assert.match(html, /<option[^>]*>Bahasa Indonesia<\/option>/)
  assert.match(html, /<option[^>]*>Tiếng Việt<\/option>/)
  assert.doesNotMatch(html, /saved only/i)
  assert.doesNotMatch(html, /currently ships English renderer strings only/i)
})

test('LanguageBlock keeps the pseudo locale hidden from normal release exposure', () => {
  const html = renderLanguageBlock({ uiLocale: 'en-XA' })

  assert.equal((html.match(/<option\b/g) || []).length, 16)
  assert.doesNotMatch(html, /<option[^>]*>Pseudo \(Accented\)<\/option>/)
  assert.match(html, /validation locale/i)
})
