import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

test('SSR loader finishes English initialization before returning a renderer fixture', async () => {
  const { default: i18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  assert.equal(i18n.isInitialized, true)
  assert.equal(i18n.resolvedLanguage, 'en')
  const { default: settings } = await ssrLoadRendererModule('/store/useSettingsStore.js')
  assert.equal(settings.getState().uiLocale, 'en')
  assert.equal(settings.getInitialState().uiLocale, 'en')
})

test('SSR fixtures preserve intentionally selected locales when loading another module', async () => {
  const { default: settings } = await ssrLoadRendererModule('/store/useSettingsStore.js')
  const { default: i18n, syncRendererUiLocale } = await ssrLoadRendererModule('/i18n/init.mjs')
  try {
    settings.setState({ uiLocale: 'pt-BR' })
    await syncRendererUiLocale('pt-BR')
    await ssrLoadRendererModule('/components/settings/settings-panel-ui-utils.mjs')
    assert.equal(settings.getState().uiLocale, 'pt-BR')
    assert.equal(i18n.resolvedLanguage, 'pt-BR')
  } finally {
    settings.setState({ uiLocale: 'en' })
    await syncRendererUiLocale('en')
  }
})
