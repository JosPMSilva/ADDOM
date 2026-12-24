import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const localesDir = path.resolve('src/renderer/i18n/locales')
const locales = fs.readdirSync(localesDir)

test('create and rename chat dialogs name the conversation once in every locale', () => {
  for (const locale of locales) {
    const core = JSON.parse(fs.readFileSync(path.join(localesDir, locale, 'core.json'), 'utf8'))
    for (const modal of ['create', 'rename']) {
      const description = core.chat.threadModals[modal].description
      // The noun is already written out; a canonical marker after it rendered as "conversation Thread".
      assert.doesNotMatch(description, /\[\[canon:/, `${locale} ${modal}`)
      assert.doesNotMatch(description, /(?<![\p{L}-])(\p{L}{3,})\s+\1(?![\p{L}-])/u, `${locale} ${modal}`)
    }
  }
})

test('rendered dialog descriptions match every locale and remain clear without resources', async () => {
  const React = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { ssrLoadRendererModule, closeViteSsrLoader } = await import('../helpers/vite-ssr-loader.mjs')
  try {
    const { default: ChatThreadModals } = await ssrLoadRendererModule('/components/chat/ChatThreadModals.jsx')
    const { default: i18n, syncRendererUiLocale } = await ssrLoadRendererModule('/i18n/init.mjs')
    const render = (modal) => renderToStaticMarkup(React.createElement(ChatThreadModals, {
      [`${modal}ThreadModalOpen`]: true,
    }))
    for (const locale of locales) {
      await syncRendererUiLocale(locale)
      const core = JSON.parse(fs.readFileSync(path.join(localesDir, locale, 'core.json'), 'utf8'))
      for (const modal of ['create', 'rename']) {
        const html = render(modal)
        const description = core.chat.threadModals[modal].description
        const escaped = renderToStaticMarkup(React.createElement('span', null, description)).slice(6, -7)
        assert.ok(html.includes(escaped), `${locale} ${modal}`)
      }
    }
    await syncRendererUiLocale('en')
    const store = i18n.services.resourceStore
    const originalData = store.data
    store.data = structuredClone(originalData)
    const descriptions = ['create', 'rename'].map((modal) => [modal, store.data.en.core.chat.threadModals[modal].description])
    for (const [modal] of descriptions) delete store.data.en.core.chat.threadModals[modal].description
    i18n.services.i18nFormat.clearCache()
    try {
      for (const [modal, description] of descriptions) {
        assert.ok(render(modal).includes(description), `${modal} fallback matches English`)
      }
    } finally {
      store.data = originalData
      i18n.services.i18nFormat.clearCache()
    }
  } finally {
    await closeViteSsrLoader()
  }
})
