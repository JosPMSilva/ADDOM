import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { buildProviderModelSelectorViewModel } from '../../src/renderer/components/chat/provider-model-selector-view-model.mjs'
import { closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'

test.after(closeViteSsrLoader)
// The picker lists OpenRouter chat routes only; these rows produce text.
const TEXT_OUT = { outputModalities: ['text'] }

test('OpenRouter combines raw and curated vendor groups, hides batch choices and preserves an explicit batch selection', () => {
  const models = [
    { id: 'anthropic/example-a', label: 'A', group: '~anthropic', capabilities: TEXT_OUT },
    { id: 'anthropic/example-b', label: 'B', group: 'Anthropic', capabilities: TEXT_OUT },
    { id: 'aion-labs/example', label: 'C', group: 'aion labs', capabilities: TEXT_OUT },
    { id: 'openai/example:batch', label: 'Batch', group: '~openai', capabilities: TEXT_OUT },
  ]
  const build = (selectedModel) => buildProviderModelSelectorViewModel({ loaded: true, selectedProvider: 'openrouter',
    selectedModel, providers: [{ id: 'openrouter', hasKey: true, models }],
    modelCatalogVisibility: { openrouter: { filters: { reviewedOnly: false, toolsOnly: false } } } })
  const vm = build('anthropic/example-a')
  assert.equal(vm.modelList.filter((entry) => entry.group === 'Anthropic').length, 2)
  assert.equal(vm.modelList.find((entry) => entry.id === 'aion-labs/example').group, 'Aion Labs')
  assert.equal(vm.modelList.some((entry) => entry.id.endsWith(':batch')), false)
  assert.equal(build('openai/example:batch').modelList.some((entry) => entry.id === 'openai/example:batch'), true)
})

test('Execute mode hides OpenRouter models that cannot use tools and counts them for the show-all option', () => {
  const models = [
    { id: 'example-lab/tool-model', label: 'Tool', openrouterInferredCapabilities: { supportsTools: true }, capabilities: TEXT_OUT },
    { id: 'example-lab/tool-model:batch', label: 'Tool batch', openrouterInferredCapabilities: { supportsTools: true }, capabilities: TEXT_OUT },
    { id: 'example-lab/image-model', label: 'Image', capabilities: TEXT_OUT },
    { id: 'example-lab/audio-model', label: 'Audio', openrouterInferredCapabilities: { supportsTools: null }, capabilities: TEXT_OUT },
  ]
  const build = (options) => buildProviderModelSelectorViewModel({ loaded: true, selectedProvider: 'openrouter',
    selectedModel: 'example-lab/tool-model', providers: [{ id: 'openrouter', hasKey: true, models }],
    modelCatalogVisibility: { openrouter: { filters: { reviewedOnly: false, toolsOnly: false } } }, ...options })
  const all = build({})
  assert.deepEqual(all.modelList.map((entry) => entry.id), ['example-lab/tool-model', 'example-lab/image-model', 'example-lab/audio-model'])
  assert.equal(all.toolLessHiddenCount, 0)
  const execute = build({ toolsOnly: true })
  assert.deepEqual(execute.modelList.map((entry) => entry.id), ['example-lab/tool-model'])
  assert.equal(execute.toolLessHiddenCount, 2)
  const chosenImage = build({ toolsOnly: true, selectedModel: 'example-lab/image-model' })
  assert.equal(chosenImage.modelList.some((entry) => entry.id === 'example-lab/image-model'), true)
})

test('only the Execute composer asks the picker to hide models that cannot use tools', () => {
  const area = fs.readFileSync(new URL('../../src/renderer/components/chat/ChatPanelComposerArea.jsx', import.meta.url), 'utf8')
  assert.match(area, /hideModelsWithoutTools=\{chatMode === 'execute'\}/)
  const header = fs.readFileSync(new URL('../../src/renderer/components/chat/ChatHeaderControls.jsx', import.meta.url), 'utf8')
  assert.match(header, /toolsOnly: hideModelsWithoutTools && !showModelsWithoutTools/)
  assert.match(header, /core:chat\.modelMenu\.showModelsWithoutTools/)
})

