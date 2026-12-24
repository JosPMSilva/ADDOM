import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const read = (file) => fs.readFileSync(path.resolve(file), 'utf8')

test('provider and model triggers name the current choice, like the effort control', () => {
  const source = read('src/renderer/components/chat/ProviderModelSelectorMenus.jsx')
  assert.match(source, /aria-label=\{providerLabelProp \? `\$\{t\('core:uiLabels\.provider'\)\}: \$\{providerLabel\}` : providerLabel\}/)
  // A mark beside the model (Fast) adds its own name after the model's.
  assert.match(source, /aria-label=\{\[\s+selectedModelText \? `\$\{t\('core:uiLabels\.model'\)\}: \$\{selectedModelText\}` : selectedModelLabel,\s+modelTriggerMark \? modelTriggerMarkLabel : '',\s+\]\.filter\(Boolean\)\.join\(', '\)\}/)
})

test('an empty provider or model choice falls back to translated labels', () => {
  const menus = read('src/renderer/components/chat/ProviderModelSelectorMenus.jsx')
  const header = read('src/renderer/components/chat/ChatHeaderControls.jsx')
  assert.match(menus, /const providerLabel = providerLabelProp \|\| t\('core:uiLabels\.provider'\)/)
  assert.match(menus, /const selectedModelLabel = selectedModelText \|\| t\('core:uiLabels\.model'\)/)
  assert.doesNotMatch(menus, /'Provider'|\|\| 'Model'/)
  assert.doesNotMatch(header, /return 'Provider'/)
})
