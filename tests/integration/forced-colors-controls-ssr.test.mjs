import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

test('window controls use stroked glyphs and the chat mode is named in text in forced colors', async () => {
  try {
    const { default: TitleBar } = await ssrLoadRendererModule('/components/TitleBar.jsx')
    const { default: ComposerModeMenu } = await ssrLoadRendererModule('/components/chat/ComposerModeMenu.jsx')
    const titlebar = renderToStaticMarkup(React.createElement(TitleBar))
    assert.equal((titlebar.match(/data-ui="window-control-glyph"/g) || []).length, 3)
    assert.equal((titlebar.match(/data-ui="window-control-glyph"><path [^>]*stroke="currentColor"/g) || []).length, 3)
    for (const label of ['Minimize', 'Maximize', 'Close']) {
      assert.match(titlebar, new RegExp(`aria-label="${label}" title="${label}" data-ui="window-control"`))
    }
    // The current mode is the trigger's text, not a colour, so forced colours keep it.
    const mode = renderToStaticMarkup(React.createElement(ComposerModeMenu, { t: (key, options = {}) => String(options.defaultValue ?? key) }))
    assert.match(mode, /aria-label="Chat mode: Execute"[^>]*data-ui="composer-mode-menu-trigger"><svg [^>]*aria-hidden="true"[^>]*>.*?<\/svg><span class="[^"]*">Execute<\/span><\/button>/)
  } finally {
    await closeViteSsrLoader()
  }
})
