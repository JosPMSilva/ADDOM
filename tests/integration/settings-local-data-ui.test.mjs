import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let DataResetBlock = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/settings/SettingsBlocks.jsx')
  DataResetBlock = mod?.DataResetBlock || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('data reset settings block renders production data actions without maintenance dashboards', () => {
  assert.equal(typeof DataResetBlock, 'function')

  const html = renderToStaticMarkup(React.createElement(DataResetBlock, {
    activeProjectId: 'project_1',
    activeThreadId: 'thread_1',
    localDataSummary: {
      profileKind: 'packaged',
      configuredProviderCount: 3,
      workspaceDataPresent: true,
      settingsPresent: true,
      attachmentCachePresent: true,
      userDataPath: 'C:\\Users\\example\\AppData\\Roaming\\ADDOM',
    },
    onClearCurrentThread: () => {},
    onClearCurrentProject: () => {},
    onClearMemoryAndTranscript: () => {},
    onExportCurrentThread: () => {},
    onImportThread: () => {},
    onDeleteApiKeysNow: () => {},
    onResetLocalDataAndRestart: () => {},
  }))

  assert.match(html, /Data Reset &amp; Cleanup/)
  assert.match(html, /Export and import conversations/)
  assert.doesNotMatch(html, /Current Conversation/)
  assert.doesNotMatch(html, /Project Conversation History/)
  assert.match(html, /Local profile reset/)
  assert.match(html, /Delete saved API keys/)
  assert.match(html, />Reset and restart</)
  assert.doesNotMatch(html, /Profile:\s*<strong[^>]*>packaged<\/strong>/)
  assert.doesNotMatch(html, /Providers:\s*<strong[^>]*>3 stored<\/strong>/)
  assert.doesNotMatch(html, /\$HOME_REF:/)
})
