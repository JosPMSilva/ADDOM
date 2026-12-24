import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)
test('Interface scale exposes an application zoom control that can reach 200%', async () => {
  const Block = (await ssrLoadRendererModule('/components/settings/SettingsUiScalingBlock.jsx')).default
  const html = renderToStaticMarkup(React.createElement(Block))
  assert.match(html, /Application zoom/)
  assert.match(html, /aria-label="Application zoom"/)
  // Sliders work in factors: 3 = 300%.
  assert.match(html, /id="application-zoom-percent"[^>]*max="3"|max="3"[^>]*id="application-zoom-percent"/)
  assert.match(html, /type="range"/)
})

test('Interface density and text size are percentage sliders with a match-display switch', async () => {
  const Block = (await ssrLoadRendererModule('/components/settings/SettingsUiScalingBlock.jsx')).default
  const html = renderToStaticMarkup(React.createElement(Block, {
    uiScale: 1.05,
    uiScalingSettings: { mode: 'auto', scale: 1 },
    chatTypographySettings: { scale: 1.1 },
  }))
  assert.match(html, /data-ui="settings-ui-density"/)
  assert.match(html, /data-ui="settings-chat-text-size"/)
  assert.match(html, /role="switch" aria-checked="true"/)
  // While matching the display the density slider shows the automatic value.
  assert.match(html, /105%/)
  assert.match(html, /110%/)
  assert.doesNotMatch(html, /type="number"/)
})
