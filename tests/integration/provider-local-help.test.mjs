import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

test('stopped local provider names the setup action and explains server and address configuration', async () => {
  const { default: Menus } = await ssrLoadRendererModule('/components/chat/ProviderModelSelectorMenus.jsx')
  const html = renderToStaticMarkup(React.createElement(Menus, {
    activeProvider: { id: 'lmstudio', name: 'LM Studio', noKeyRequired: true, localAvailable: false },
    onManageProviders: () => {},
  }))
  assert.match(html, /aria-label="Set up LM Studio"/)
  assert.match(html, /Start LM Studio and enable its local server/)
  assert.match(html, /Settings → Providers/)
  assert.match(html, />Not running<\/button>/)
})
