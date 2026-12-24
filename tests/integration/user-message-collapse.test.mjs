import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import i18next from 'i18next'
import ICU from 'i18next-icu'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let UserMessageCollapse = null
before(async () => { UserMessageCollapse = (await ssrLoadRendererModule('/components/chat/UserMessageCollapse.jsx')).default })
after(async () => { await closeViteSsrLoader() })

test('a long request keeps its whole text in the page; folding is display only', () => {
  const text = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`).join('\n')
  const html = renderToStaticMarkup(React.createElement(UserMessageCollapse, null, text))
  assert.match(html, /data-ui="user-message-body"/)
  assert.ok(html.includes('line 60'), 'the last line is rendered, so copy and find still see it')
  // Nothing folds before the browser has measured the text.
  assert.doesNotMatch(html, /data-collapsed|user-message-expand/)
})

test('before it is measured, a request is held to the fold threshold, never laid out at full height', () => {
  // The timeline reads a row's height as it mounts, before the fold re-renders it.
  // A pasted request read at full height there threw the reader back to the bottom.
  const text = Array.from({ length: 4000 }, (_, i) => `pasted line ${i + 1}`).join('\n')
  const html = renderToStaticMarkup(React.createElement(UserMessageCollapse, { stateKey: 'm-unmeasured' }, text))
  assert.match(html, /class="overflow-hidden"[^>]*style="max-height:20lh"/)
  assert.ok(html.includes('pasted line 4000'), 'the capped box still holds the whole text')
})

test('every locale has the toggle labels, and the plural form formats', async () => {
  const root = path.resolve('src/renderer/i18n/locales')
  for (const locale of fs.readdirSync(root).filter(name => fs.existsSync(path.join(root, name, 'core.json')))) {
    const strings = JSON.parse(fs.readFileSync(path.join(root, locale, 'core.json'), 'utf8')).chat.userMessage
    assert.ok(strings?.showLess, `${locale} showLess`)
    const i18n = i18next.createInstance()
    await i18n.use(ICU).init({ lng: locale === 'en-XA' ? 'en' : locale, resources: { [locale === 'en-XA' ? 'en' : locale]: { core: { s: strings.showFull } } }, ns: ['core'], defaultNS: 'core' })
    for (const count of [1, 2, 5, 42]) {
      const out = i18n.t('s', { count })
      assert.ok(out.includes(String(count)), `${locale} showFull formats ${count}: ${out}`)
    }
  }
})
