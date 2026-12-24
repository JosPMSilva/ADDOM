import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

// No locale fixture here: this module sees the renderer's own loading order.
const { RENDERER_I18N_RESOURCES, RENDERER_I18N_LOCALES, loadRendererLocaleResources, createRendererTranslator } = await import('../../src/renderer/i18n/index.mjs')
const { default: rendererI18n, initializeRendererI18n } = await import('../../src/renderer/i18n/init.mjs')

test('only English is loaded until a locale is asked for; a locale loads once, both namespaces', async () => {
  assert.deepEqual(Object.keys(RENDERER_I18N_RESOURCES), ['en'])
  assert.ok(RENDERER_I18N_LOCALES.includes('ja') && RENDERER_I18N_LOCALES.includes('en-XA'), 'outside a production build every locale has a loader')
  const japanese = createRendererTranslator({ locale: 'ja' })
  const key = 'settings:blocks.commandSafety.description'
  assert.equal(japanese(key), createRendererTranslator({ locale: 'en' })(key), 'a locale not loaded yet reads English')
  const [first, second] = await Promise.all([loadRendererLocaleResources('ja'), loadRendererLocaleResources('ja')])
  assert.equal(first, second)
  assert.deepEqual(Object.keys(first), ['core', 'settings'])
  assert.notEqual(createRendererTranslator({ locale: 'ja' })(key), createRendererTranslator({ locale: 'en' })(key))
  assert.equal(await loadRendererLocaleResources('xx-YY'), null)
})

test('i18next starts in the UI language with its strings, and a later switch loads the next one first', async () => {
  await initializeRendererI18n({ uiLocale: 'de' })
  assert.equal(rendererI18n.language, 'de')
  assert.ok(rendererI18n.hasResourceBundle('de', 'core') && rendererI18n.hasResourceBundle('de', 'settings'))
  assert.ok(!rendererI18n.hasResourceBundle('fr', 'core'))
  await initializeRendererI18n({ uiLocale: 'fr' })
  assert.equal(rendererI18n.language, 'fr')
  assert.ok(rendererI18n.hasResourceBundle('fr', 'settings'))
  assert.equal(rendererI18n.t('settings:blocks.commandSafety.description', { lng: 'fr' }) === rendererI18n.t('settings:blocks.commandSafety.description', { lng: 'en' }), false)
})

test('the pseudo-locale loader exists only outside production builds', () => {
  const source = fs.readFileSync(new URL('../../src/renderer/i18n/index.mjs', import.meta.url), 'utf8')
  assert.match(source, /\.\.\.\(import\.meta\.env\?\.PROD \? \{\} : \{\n\s+'en-XA': /)
  // English stays the one static import, so it is the only locale in the entry chunk.
  assert.deepEqual([...source.matchAll(/^import .* from '\.\/locales\/([^/]+)\//gm)].map((match) => match[1]), ['en', 'en'])
})
