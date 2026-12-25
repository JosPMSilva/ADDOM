// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

const GENERAL_SOURCE_PATHS = [
  'src/renderer/components/settings/SettingsCommonBlocks.jsx',
  'src/renderer/components/settings/SettingsUiScalingBlock.jsx',
  'src/renderer/components/settings/SettingsTerminalBlock.jsx',
  'src/renderer/components/settings/SettingsUpdateSection.jsx',
  'src/renderer/components/settings/SettingsBlocksGovernance.jsx',
]

const generalSources = GENERAL_SOURCE_PATHS.map((filePath) => readFileSync(
  new URL(`../../${filePath}`, import.meta.url),
  'utf8',
))

let SettingsTerminalBlock = null
let SettingsBlocksGovernance = null

before(async () => {
  const [terminalMod, governanceMod] = await Promise.all([
    ssrLoadRendererModule('/components/settings/SettingsTerminalBlock.jsx'),
    ssrLoadRendererModule('/components/settings/SettingsBlocksGovernance.jsx'),
  ])
  SettingsTerminalBlock = terminalMod?.default || null
  SettingsBlocksGovernance = governanceMod || null
})

after(async () => {
  await closeViteSsrLoader()
})

// The update status and its one action live on the About version row; this returns that row.
function renderUpdateRow(props) {
  const html = renderToStaticMarkup(React.createElement(SettingsBlocksGovernance.AboutBlock, { version: '1.0.0', ...props }))
  return html.split('data-ui="settings-row"')[1] || ''
}

test('general settings use rows without card chrome', () => {
  const terminalHtml = renderToStaticMarkup(React.createElement(SettingsTerminalBlock, {
    terminalSettings: {
      fontSize: 12,
      fontFamily: 'geist_mono',
      defaultShell: 'default',
      defaultCwdBehavior: 'project_root',
      copyOnSelection: false,
      scrollback: 5000,
      pasteConfirmationLineThreshold: 12,
    },
    onChange: () => {},
  }))
  const updateHtml = renderUpdateRow({
    updateStatus: 'available',
    updateInfo: { version: '1.2.3' },
    updatePct: 0,
    onDownloadUpdate: () => {},
  })

  assert.doesNotMatch(terminalHtml, /<details/)
  assert.doesNotMatch(terminalHtml, /rounded-xl|shadow-sm|shadow-inner/)
  assert.doesNotMatch(updateHtml, /text-warning|bg-warning|rounded-xl|shadow-sm/)
  assert.match(updateHtml, /Update available/)
})

test('general setting sources avoid decorative container chrome', () => {
  for (const source of generalSources) {
    assert.doesNotMatch(source, /bg-gradient|rounded-xl|hover:shadow|shadow-inner/)
  }
  assert.doesNotMatch(generalSources.join('\n'), /version \?\? '1\.0\.0'/)
})

test('dense settings surfaces keep consistent vertical breathing room', () => {
  const aboutHtml = renderToStaticMarkup(React.createElement(SettingsBlocksGovernance.AboutBlock, {
    version: '1.0.0',
  }))

  assert.match(aboutHtml, /data-ui="settings-about"/)
  assert.match(aboutHtml, /data-ui="settings-row" class="[^"]*py-3/)
  assert.match(aboutHtml, /Mozilla Public License 2\.0 \(MPL-2\.0\)/)
  assert.match(aboutHtml, />Share feedback or ideas<\/button>/)
  assert.match(aboutHtml, />Report a problem<\/button>/)
  assert.match(aboutHtml, />Project license<\/button>/)
  assert.match(aboutHtml, />Corresponding source<\/button>/)
})

test('unavailable updater state uses a calm no-results message', () => {
  const html = renderUpdateRow({
    updateStatus: 'not-available',
    updateInfo: null,
    updatePct: 0,
    onCheckUpdate: () => {},
  })

  assert.match(html, /No updates found\./)
})

test('disabled updater state is truthful, neutral, and exposes no dead action', () => {
  const html = renderUpdateRow({
    updateStatus: 'unavailable',
    updateInfo: null,
    updatePct: 0,
    onCheckUpdate: () => {},
  })

  assert.match(html, /Updates are unavailable in this build\./)
  assert.doesNotMatch(html, /Check for updates|<button|text-danger/)
})

test('Microsoft Store updater state names Store ownership and exposes no dead action', () => {
  const html = renderUpdateRow({
    updateStatus: 'managed',
    updateInfo: null,
    updatePct: 0,
    onCheckUpdate: () => {},
  })

  assert.match(html, /Updates are managed automatically by Microsoft Store\./)
  assert.doesNotMatch(html, /Check for updates|<button|text-danger/)
})

test('updater failures never render upstream response details', () => {
  const unsafeDetails = '404 GET https://github.com/example/private/releases.atom set-cookie: _gh_sess=secret authorization: Bearer token'
  const html = renderUpdateRow({
    updateStatus: 'error',
    updateInfo: {
      code: 'unavailable',
      message: unsafeDetails,
    },
    updatePct: 0,
    onCheckUpdate: () => {},
  })

  assert.match(html, /The update service is not available yet\. Try again later\./)
  assert.doesNotMatch(html, /github\.com|set-cookie|_gh_sess|Bearer token|secret/i)
})

test('known-candidate errors retry download while blocked and installing states expose no action', () => {
  const retryHtml = renderUpdateRow({
    updateStatus: 'error',
    updateInfo: { version: '2.0.0', code: 'network', installBlockers: [] },
    updatePct: 0,
    onCheckUpdate: () => {},
    onDownloadUpdate: () => {},
  })
  assert.match(retryHtml, /Retry download/)
  assert.doesNotMatch(retryHtml, /Check for updates/)

  const blockedHtml = renderUpdateRow({
    updateStatus: 'blocked',
    updateInfo: {
      version: '2.0.0',
      installBlockers: [{ kind: 'running-task', label: 'One task is still running' }],
    },
    updatePct: 100,
    onInstallUpdate: () => {},
  })
  assert.match(blockedHtml, /Ready when idle/i)
  assert.doesNotMatch(blockedHtml, /<button/)

  const installingHtml = renderUpdateRow({
    updateStatus: 'installing',
    updateInfo: { version: '2.0.0', installBlockers: [] },
    updatePct: 100,
    onInstallUpdate: () => {},
  })
  assert.match(installingHtml, /Installing update/)
  assert.doesNotMatch(installingHtml, /<button/)
})

test('About reads as plain text and the system language notice names only the language in use', () => {
  const aboutHtml = renderToStaticMarkup(React.createElement(SettingsBlocksGovernance.AboutBlock, { version: '1.0.0' }))
  assert.doesNotMatch(aboutHtml, /font-mono/)
  assert.doesNotMatch(aboutHtml, / \| /)
  assert.match(aboutHtml, /Local-first AI coding workspace · Your keys or accounts · No developer telemetry/)
  const sections = readFileSync(new URL('../../src/renderer/components/settings/SettingsPanelSections.jsx', import.meta.url), 'utf8')
  // The usage guide opens from a row in About.
  assert.match(sections, /id: 'about',[\s\S]{0,600}?onOpenInstructions=/)
  const localesDir = new URL('../../src/renderer/i18n/locales/', import.meta.url)
  for (const locale of ['en', 'pt-BR', 'de', 'fr', 'ja', 'zh-CN']) {
    const settings = JSON.parse(readFileSync(new URL(`${locale}/settings.json`, localesDir), 'utf8'))
    assert.match(settings.blocks.language.systemResolvedNotice, /\{\{label\}\}/)
    assert.doesNotMatch(settings.blocks.language.systemResolvedNotice, /English|inglês|Englisch|anglais|英語|英语/, locale)
    assert.doesNotMatch(settings.blocks.about.tagline, /\|/, locale)
  }
})
