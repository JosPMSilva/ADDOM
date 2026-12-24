import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'
import { buildRoleModelOptions } from '../../src/renderer/components/settings/moa-role-model-options.mjs'

after(closeViteSsrLoader)

test('role model search matches ID, display label and group while preserving the current choice', () => {
  const models = [
    { id: 'lab/reviewer', label: 'Deep Review', group: 'Research' },
    { id: 'lab/coder', label: 'Code', group: 'Development' },
    { id: 'lab/legacy:batch', label: 'Legacy', group: 'Saved' },
  ]
  const ids = (selected, query) => buildRoleModelOptions(models, selected, query).map((row) => row.id)
  assert.deepEqual(ids('', ' REVIEW '), ['lab/reviewer'])
  assert.deepEqual(ids('', 'deep'), ['lab/reviewer'])
  assert.deepEqual(ids('', 'develop'), ['lab/coder'])
  assert.deepEqual(ids('lab/legacy:batch', 'deep'), ['lab/reviewer', 'lab/legacy:batch'])
  assert.deepEqual(ids('custom/kept', 'no-match'), ['custom/kept'])
  assert.deepEqual(ids('', 'no-match'), [])
})

test('the role form offers searchable grouped models and retains selected custom routes', async () => {
  const Form = (await ssrLoadRendererModule('/components/settings/MoaRoleForm.jsx')).default
  const html = renderToStaticMarkup(React.createElement(Form, {
    form: { name: '', providerId: 'openrouter', model: 'custom/selected' },
    configuredProviders: [], activeFormProvider: { id: 'openrouter' },
    activeFormModels: Array.from({ length: 386 }, (_, index) => ({ id: `lab/model-${index}`, label: `Model ${index}`, group: 'Lab' })),
    setForm: () => {},
  }))
  assert.match(html, /type="search"/)
  assert.match(html, /aria-label="Search models/)
  assert.match(html, /<optgroup label="Lab"/)
  assert.match(html, /value="custom\/selected" selected=""/)
})

test('Ollama role choices show the same unverified tool-support warning as chat', async () => {
  const Form = (await ssrLoadRendererModule('/components/settings/MoaRoleForm.jsx')).default
  const html = renderToStaticMarkup(React.createElement(Form, {
    form: { name: '', providerId: 'ollama', model: 'gemma4:26b' },
    configuredProviders: [], activeFormProvider: { id: 'ollama', models: [{ id: 'gemma4:26b' }] },
    activeFormModels: [{ id: 'gemma4:26b' }], setForm: () => {},
  }))
  assert.match(html, /Tool support is unverified for this model/)
  const supported = renderToStaticMarkup(React.createElement(Form, {
    form: { name: '', providerId: 'ollama', model: 'known-tools' },
    configuredProviders: [], activeFormProvider: { id: 'ollama', models: [{ id: 'known-tools', supportsTools: true }] },
    activeFormModels: [{ id: 'known-tools', supportsTools: true }], setForm: () => {},
  }))
  assert.doesNotMatch(supported, /Tool support is unverified/)
})

test('a saved effort the route does not offer stays visible and marked, so it can be set back to Default', async () => {
  const Form = (await ssrLoadRendererModule('/components/settings/MoaRoleForm.jsx')).default
  const html = renderToStaticMarkup(React.createElement(Form, {
    form: { name: 'Fixer', providerId: 'ollama', model: 'gemma4:26b', reasoningEffort: 'none' },
    configuredProviders: [], activeFormProvider: { id: 'ollama', models: [{ id: 'gemma4:26b' }] },
    activeFormModels: [{ id: 'gemma4:26b' }], setForm: () => {},
  }))
  assert.match(html, /id="agent-role-effort"/)
  assert.match(html, /<option value="none" data-ui="agent-role-effort-unavailable" selected="">[^<]*Unavailable<\/option>/)
  assert.match(html, /<option value="">Default effort<\/option>/)
})

test('a role on a live OpenRouter model offers the levels that route accepts, like the composer', async () => {
  const { roleEffortOptions } = await ssrLoadRendererModule('/components/settings/role-effort-options.mjs')
  const provider = (reasoning) => ({ id: 'openrouter', models: [{ id: 'vendor/thinker', openrouterLive: { id: 'vendor/thinker', reasoning } }] })
  assert.deepEqual(roleEffortOptions(provider({ supported_efforts: ['low', 'high'] }), 'vendor/thinker'), ['low', 'high'])
  // A generic reasoning flag does not say which levels the route accepts.
  assert.deepEqual(roleEffortOptions(provider({ supported: true }), 'vendor/thinker'), [])
})
