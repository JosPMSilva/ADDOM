import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

test('background tone runtime applies CSS variables and dataset tone', async () => {
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document

  const styleValues = new Map()
  globalThis.window = {}
  globalThis.document = {
    documentElement: {
      dataset: {},
      style: {
        setProperty(name, value) {
          styleValues.set(String(name || ''), String(value || ''))
        },
      },
    },
  }

  try {
    const runtimeUrl = pathToFileURL(path.resolve('src/renderer/background-tone-runtime.mjs')).href
    const runtime = await import(`${runtimeUrl}?background-tone-runtime-test=${Date.now()}`)
    assert.equal(typeof runtime.applyBackgroundToneSettings, 'function')

    runtime.applyBackgroundToneSettings({ tone: 'slate' })
    assert.equal(globalThis.document.documentElement.dataset.appBackgroundTone, 'slate')
    assert.equal(styleValues.get('--color-surface'), '#17191b')
    assert.equal(styleValues.get('--color-surface-panel'), '#2a2c2f')
    // Channel variables follow the tone so translucent surfaces match too.
    assert.equal(styleValues.get('--theme-surface-rgb'), '23 25 27')
    assert.equal(styleValues.get('--color-terminal-background'), '#17191b')

    // Light mode switches to the light tone and leaves the dark tone stored.
    const appearanceUrl = pathToFileURL(path.resolve('src/renderer/theme/appearance-runtime.mjs')).href
    const appearance = await import(appearanceUrl)
    appearance.applyThemeSettings({
      appearance: { mode: 'light' },
      backgroundTone: { tone: 'slate', lightTone: 'stone' },
    })
    assert.equal(globalThis.document.documentElement.dataset.appBackgroundTone, 'stone')
    assert.equal(appearance.getAppliedBackgroundToneSettings().tone, 'slate')
    appearance.applyThemeSettings({ appearance: { mode: 'dark' } })
    assert.equal(globalThis.document.documentElement.dataset.appBackgroundTone, 'slate')
    assert.equal(styleValues.get('--color-surface'), '#17191b')

    // A hover preview repaints without touching the saved tone; clearing restores it.
    appearance.previewBackgroundToneSettings({ tone: 'obsidian' })
    assert.equal(styleValues.get('--color-surface'), '#050505')
    assert.equal(globalThis.document.documentElement.dataset.appBackgroundTone, 'obsidian')
    assert.equal(globalThis.document.documentElement.dataset.appThemePreview, 'true')
    assert.equal(appearance.getAppliedBackgroundToneSettings().tone, 'slate')
    assert.equal(appearance.getResolvedThemePalette().colors.surface, '#050505')
    appearance.clearThemePreview()
    assert.equal(styleValues.get('--color-surface'), '#17191b')
    assert.equal(globalThis.document.documentElement.dataset.appBackgroundTone, 'slate')
    assert.equal(globalThis.document.documentElement.dataset.appThemePreview, undefined)
    assert.equal(appearance.clearThemePreview(), null)

    // Accent previews work the same way and never change the saved accent.
    const savedAccent = styleValues.get('--color-accent')
    appearance.previewThemeSettings({ appearance: { accent: 'teal' } })
    assert.notEqual(styleValues.get('--color-accent'), savedAccent)
    assert.equal(appearance.getAppliedAppearanceSettings().accent, 'clay')
    appearance.clearThemePreview()
    assert.equal(styleValues.get('--color-accent'), savedAccent)

    // Applying a mode alone keeps an applied accent.
    appearance.applyAppearanceSettings({ accent: 'amber' })
    appearance.applyAppearanceSettings({ mode: 'dark' })
    assert.equal(appearance.getAppliedAppearanceSettings().accent, 'amber')
    appearance.applyThemeSettings({
      appearance: { mode: 'dark', accent: 'neutral' },
      backgroundTone: { tone: 'graphite', lightTone: 'paper' },
    })
  } finally {
    globalThis.window = previousWindow
    globalThis.document = previousDocument
  }
})
