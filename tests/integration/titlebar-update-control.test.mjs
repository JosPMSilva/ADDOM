import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let UpdateButton = null

before(async () => {
  UpdateButton = (await ssrLoadRendererModule('/components/UpdateSurface.jsx'))?.UpdateButton || null
})

after(async () => {
  await closeViteSsrLoader()
})

function updateSnapshot(phase, overrides = {}) {
  return {
    phase,
    version: null,
    progressPercent: 0,
    errorCode: null,
    checkedAt: null,
    downloadedAt: null,
    installBlockers: [],
    simulation: { enabled: true, candidateVersion: '99.0.0-dev' },
    revision: 1,
    ...overrides,
  }
}

function renderUpdate(phase, overrides = {}) {
  assert.equal(typeof UpdateButton, 'function')
  return renderToStaticMarkup(React.createElement(UpdateButton, { snapshot: updateSnapshot(phase, overrides) }))
}

test('the title bar keeps the update control absent until an update candidate exists', () => {
  assert.doesNotMatch(renderUpdate('hidden'), /data-ui="titlebar-update"/)
  assert.doesNotMatch(renderUpdate('checking'), /data-ui="titlebar-update"/)
  assert.doesNotMatch(renderUpdate('unavailable'), /data-ui="titlebar-update"/)
})

test('the update control names each state', () => {
  const cases = [
    ['available', 'data-icon="download-simple"', 'Update available - v99.0.0-dev'],
    ['ready', 'data-icon="arrow-clockwise"', 'v99.0.0-dev ready to install'],
    ['installing', 'data-icon="spinner"', 'Installing update...'],
    ['error', 'data-icon="warning-circle"', 'check for updates. Try again later.'],
  ]

  for (const [phase, iconClass, accessibleStatus] of cases) {
    const html = renderUpdate(phase, { version: '99.0.0-dev' })
    assert.match(html, new RegExp(`data-update-phase="${phase}"`))
    assert.match(html, new RegExp(iconClass))
    assert.match(html, new RegExp(accessibleStatus.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
})

test('the update download state renders a determinate circular progress indicator', () => {
  const html = renderUpdate('downloading', {
    version: '99.0.0-dev',
    progressPercent: 47,
  })

  assert.match(html, /data-update-phase="downloading"/)
  assert.match(html, /role="progressbar"/)
  assert.match(html, /aria-valuenow="47"/)
  assert.match(html, /Downloading\.\.\. 47%/)
})

test('the update ready state signals blockers without hiding their explanation', () => {
  const html = renderUpdate('ready', {
    version: '99.0.0-dev',
    progressPercent: 100,
    installBlockers: [{
      kind: 'running-task',
      label: 'Simulated running task',
      simulated: true,
    }],
  })

  assert.match(html, /data-icon="clock-countdown"/)
  assert.match(html, /Simulated running task/)
})

test('update states expose disabled semantics and only ready offers a confirmation', () => {
  for (const phase of ['downloading', 'installing']) {
    assert.match(renderUpdate(phase), /aria-disabled="true"/)
    assert.doesNotMatch(renderUpdate(phase), /aria-haspopup/)
  }
  assert.match(renderUpdate('ready'), /aria-haspopup="dialog"/)
  assert.doesNotMatch(renderUpdate('available'), /aria-haspopup/)
  const blocked = renderUpdate('ready', {
    installBlockers: [{ kind: 'running-task', label: 'Running task' }],
  })
  assert.match(blocked, /aria-disabled="true"/)
  assert.doesNotMatch(blocked, /aria-haspopup/)
})

test('a blocked update state periodically rechecks readiness without installing', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/UpdateControl.jsx'), 'utf8')
  assert.match(source, /refreshInstallReadiness\(\)/)
  assert.match(source, /setInterval\(refresh, 2_000\)/)
})

test('the update tooltip stays open while the pointer rests on it', () => {
  // WCAG 1.4.13 Hoverable: leaving the button only schedules the close; entering the tooltip
  // cancels it. Leaving focus closes it at once.
  const source = fs.readFileSync(path.resolve('src/renderer/components/UpdateControl.jsx'), 'utf8')
  assert.match(source, /onMouseEnter=\{showTooltip\} onMouseLeave=\{hideSoon\}/)
  assert.match(source, /onFocus=\{showTooltip\} onBlur=\{hideNow\}/)
  assert.match(source, /role="tooltip" onMouseEnter=\{cancelHide\} onMouseLeave=\{hideSoon\}/)
  assert.match(source, /setTimeout\(\(\) => setHovered\(false\), TOOLTIP_HIDE_DELAY_MS\)/)
})

test('renderer becomes non-interactive during coordinated installer handoff', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/App.jsx'), 'utf8')
  assert.match(source, /snapshot\.phase === 'installing'/)
  assert.match(source, /inert=\{updateInstalling \|\| exiting \? true : undefined\}/)
  assert.match(source, /aria-busy=\{updateInstalling \|\| exiting \? true : undefined\}/)
})

test('only an update the user can act on now is drawn as a pill with a heavier icon', () => {
  for (const phase of ['available', 'ready']) {
    const html = renderUpdate(phase)
    assert.match(html, /data-update-actionable="true"/)
    assert.match(html, /rounded-full bg-warning-bg/)
    assert.match(html, /stroke-width="2.25"/)
  }
  const blocked = renderUpdate('ready', { installBlockers: [{ kind: 'running-task', label: 'Busy' }] })
  for (const html of [blocked, renderUpdate('downloading'), renderUpdate('installing'), renderUpdate('error')]) {
    assert.doesNotMatch(html, /data-update-actionable/)
    assert.doesNotMatch(html, /rounded-full bg-warning-bg/)
    assert.match(html, /stroke-width="2"/)
  }
})
