import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveComposerStatus } from '../../src/renderer/components/chat/composer-status.mjs'

const ready = {
  configuredProvidersCount: 1,
  hasConversation: true,
  selectedProvider: 'ollama',
  activeThreadId: 'thread-1',
}

test('the composer shows only the most urgent status', () => {
  const everything = {
    ...ready,
    selectedModelMissing: true,
    modelToolWarning: 'toolsUnverified',
    imagesDisabled: true,
  }
  assert.equal(resolveComposerStatus({ ...everything, folderMissing: true }), null, 'the folder card stands in for the composer')
  assert.deepEqual(resolveComposerStatus({ ...everything, configuredProvidersCount: 0 }), { id: 'connectProvider', level: 'blocker' })
  assert.deepEqual(resolveComposerStatus({ ...everything, selectedProvider: '' }), { id: 'selectProvider', level: 'blocker' })
  assert.deepEqual(resolveComposerStatus({ ...everything, activeThreadId: '' }), { id: 'selectThread', level: 'blocker' })
  assert.deepEqual(resolveComposerStatus(everything), { id: 'selectedModelMissing', level: 'blocker' })
  assert.deepEqual(resolveComposerStatus({ ...everything, selectedModelMissing: false }), { id: 'toolsUnverified', level: 'hint' })
  assert.deepEqual(resolveComposerStatus({ ...ready, imagesDisabled: true }), { id: 'imagesDisabled', level: 'hint' })
  assert.equal(resolveComposerStatus(ready), null)
})

test('no status shows until the providers are read', () => {
  assert.equal(resolveComposerStatus({ ...ready, providersLoaded: false, configuredProvidersCount: 0 }), null)
  assert.equal(resolveComposerStatus({ ...ready, providersLoaded: false, selectedModelMissing: true }), null)
})

test('with no provider connected, an empty thread leaves the action to its empty state', () => {
  assert.equal(resolveComposerStatus({ ...ready, configuredProvidersCount: 0, hasConversation: false, selectedModelMissing: true }), null)
})
