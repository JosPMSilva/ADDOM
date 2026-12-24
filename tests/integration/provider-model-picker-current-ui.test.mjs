import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'
after(closeViteSsrLoader)

test('a single model family shows its models without a group header', async () => {
  const { default: Menus } = await ssrLoadRendererModule('/components/chat/ProviderModelSelectorMenus.jsx')
  const options = [{ id: 'flash', label: 'Flash' }, { id: 'pro', label: 'Pro' }]
  const render = (modelGroups) => renderToStaticMarkup(React.createElement(Menus, {
    activeProvider: { id: 'deepseek' }, selectedModelValue: 'flash', effectiveModelMenuOpen: true,
    modelList: options, modelGroups,
  }))
  const single = render([{ group: 'DeepSeek V4', options }])
  assert.doesNotMatch(single, /data-ui="provider-model-selector-model-group"/)
  assert.match(single, /role="listbox" aria-label="DeepSeek V4"/)
  assert.equal(single.match(/role="option"/g)?.length, 2)
  assert.equal(single.match(/aria-selected="true"/g)?.length, 1)
  // Two families keep their headers.
  const two = render([{ group: 'DeepSeek V4', options: [options[0]] }, { group: 'DeepSeek R2', options: [options[1]] }])
  assert.equal(two.match(/data-ui="provider-model-selector-model-group"/g)?.length, 2)
})
