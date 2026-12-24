import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'

import { browserPreviewShapeChanged } from '../../src/renderer/components/chat/browser-preview-view-model.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let receiveBrowserPreviewState = null
let useAppStore = null
let useBrowserPreviewStore = null

before(async () => {
  receiveBrowserPreviewState = (await ssrLoadRendererModule('/components/chat/use-browser-preview-bridge.js')).receiveBrowserPreviewState
  useAppStore = (await ssrLoadRendererModule('/store/useAppStore.js')).default
  useBrowserPreviewStore = (await ssrLoadRendererModule('/store/useBrowserPreviewStore.js')).default
})

after(async () => {
  await closeViteSsrLoader()
})

const page = (preset, width, height, extra = {}) => ({ threadId: 't1', open: true, viewport: { width, height }, preset, ...extra })

test('a page shape counts as new when a fixed size opens or changes, not for fit or same-shape updates', () => {
  assert.equal(browserPreviewShapeChanged(null, page('desktop', 1440, 900)), true)
  assert.equal(browserPreviewShapeChanged(page('desktop', 1440, 900), page('desktop', 1440, 900, { title: 'New' })), false)
  assert.equal(browserPreviewShapeChanged(page('desktop', 1440, 900), page('phone', 390, 844)), true)
  assert.equal(browserPreviewShapeChanged(page('phone', 390, 844), page('fit', 600, 400)), false)
  assert.equal(browserPreviewShapeChanged(page('fit', 600, 400), page('laptop', 1280, 800)), true)
})

test('a new page shape on screen replaces an earlier divider position; other threads and updates keep it', () => {
  useAppStore.setState({ activeThreadId: 't1', chatCompanionSplitRatio: 0.47 })
  receiveBrowserPreviewState(page('desktop', 1440, 900))
  assert.equal(useAppStore.getState().chatCompanionSplitRatio, null)
  assert.equal(useBrowserPreviewStore.getState().statesByThreadId.t1.preset, 'desktop')

  useAppStore.setState({ chatCompanionSplitRatio: 0.3 })
  receiveBrowserPreviewState(page('desktop', 1440, 900, { title: 'Loaded' }))
  assert.equal(useAppStore.getState().chatCompanionSplitRatio, 0.3)
  receiveBrowserPreviewState({ ...page('phone', 390, 844), threadId: 't2' })
  assert.equal(useAppStore.getState().chatCompanionSplitRatio, 0.3)
  receiveBrowserPreviewState(page('phone', 390, 844))
  assert.equal(useAppStore.getState().chatCompanionSplitRatio, null)
})
