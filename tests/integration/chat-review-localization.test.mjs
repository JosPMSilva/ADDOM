import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { formatProviderSwitchComplianceNotice } from '../../src/renderer/components/chat/provider-switch-compliance-copy.mjs'
import { getWorkspaceThreadDisplayTitle } from '../../src/renderer/components/workspace/workspace-thread-display-title.mjs'

const require = createRequire(import.meta.url)
const { createWorkspaceApi } = require('../../src/preload/preload-workspace-api.cjs')
const normalizers = require('../../src/preload/preload-normalizers.cjs')

const t = (key, options) => ({
  'core:threadDrawer.defaultTitle': 'Nova conversa',
  'core:threadDrawer.fallbackTitle': 'Conversa sem título',
  'core:chat.compliance.previousProvider': 'provedor anterior',
  'core:chat.compliance.newProvider': 'novo provedor',
  'core:chat.compliance.providerSwitch': 'Provedor: {{from}} → {{to}}',
  'core:chat.compliance.modelSwitch': 'Modelo: {{from}} → {{to}}',
}[key] || options.defaultValue).replace(/\{\{(\w+)\}\}/g, (_, name) => options[name])

test('default thread titles translate without renaming manual or generated titles', () => {
  assert.equal(getWorkspaceThreadDisplayTitle({ title: 'New Thread', titleSource: 'default' }, t), 'Nova conversa')
  for (const title of ['new thread', 'New thread', ' NEW THREAD ']) {
    assert.equal(getWorkspaceThreadDisplayTitle({ title, titleSource: 'default' }, t), 'Nova conversa')
  }
  for (const titleSource of ['manual', 'auto', undefined]) {
    assert.equal(getWorkspaceThreadDisplayTitle({ title: 'New Thread', titleSource }, t), 'New Thread')
  }
  assert.equal(getWorkspaceThreadDisplayTitle({ title: 'Inspect sockets', titleSource: 'auto' }, t), 'Inspect sockets')
  assert.equal(getWorkspaceThreadDisplayTitle({}, t), 'Conversa sem título')
})

test('provider notices translate durable metadata, including legacy English fallbacks', () => {
  assert.equal(formatProviderSwitchComplianceNotice({ noticeType: 'provider_switch', fromProviderId: 'anthropic', toProviderId: 'openai', fromModelId: 'claude', toModelId: 'gpt' }, t), 'Provedor: claude (anthropic) → gpt (openai)')
  assert.equal(formatProviderSwitchComplianceNotice({ noticeType: 'provider_switch', fromProviderId: 'openai', fromProviderName: 'OpenAI', fromModelId: 'gpt-6-luna', fromModelLabel: 'GPT-6 Luna', toProviderId: 'gemini', toProviderName: 'Google Gemini' }, t), 'Provedor: GPT-6 Luna (OpenAI) → Google Gemini')
  assert.equal(formatProviderSwitchComplianceNotice({ noticeType: 'provider_switch', fromProviderId: 'ollama', fromProviderName: 'Ollama (local)', fromModelId: 'qwen4:35b', toProviderId: 'openai' }, t), 'Provedor: qwen4:35b (Ollama) → openai')
  assert.equal(formatProviderSwitchComplianceNotice({ noticeType: 'provider_model_switch', fromProviderId: 'openai', toProviderId: 'openai', fromModelId: 'old', toModelId: 'new' }, t), 'Modelo: old (openai) → new (openai)')
  assert.equal(formatProviderSwitchComplianceNotice({ noticeType: 'provider_switch', fromProviderId: 'previous provider', toProviderId: 'new provider' }, t), 'Provedor: provedor anterior → novo provedor')
  assert.equal(formatProviderSwitchComplianceNotice({ noticeType: 'other' }, t), null)
})

test('preload preserves an explicit manual title choice through the create-thread IPC payload', () => {
  const calls = []
  const api = createWorkspaceApi({ ...normalizers, invokeVersioned: (channel, payload) => calls.push({ channel, payload }) })
  api.createThread('project', 'New Thread', { titleSource: 'manual', notifyRenderer: false })
  api.createThread('project', 'New Thread')
  assert.deepEqual(calls, [
    { channel: 'workspace:create-thread', payload: { projectId: 'project', title: 'New Thread', titleSource: 'manual', notifyRenderer: false } },
    { channel: 'workspace:create-thread', payload: { projectId: 'project', title: 'New Thread' } },
  ])
})
