// The renderer loads a locale's strings when it becomes the UI language (src/renderer/i18n/index.mjs).
// Tests that read or translate several locales synchronously import this first: every locale is
// loaded before the test module runs.
import { RENDERER_I18N_LOCALES, loadRendererLocaleResources } from '../../src/renderer/i18n/index.mjs'

await Promise.all(RENDERER_I18N_LOCALES.map(loadRendererLocaleResources))
