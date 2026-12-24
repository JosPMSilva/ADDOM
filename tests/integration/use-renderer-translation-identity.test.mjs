import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'

import { initializeRendererI18n } from '../../src/renderer/i18n/init.mjs'
import useRendererTranslation from '../../src/renderer/i18n/use-renderer-translation.mjs'
import useSettingsStore from '../../src/renderer/store/useSettingsStore.js'

// Renders a hook more than once without a DOM: a minimal dispatcher that keeps hook state
// between calls, the way React does for one mounted component.
function createHookRenderer(hook) {
  const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
  const slots = []
  let index = 0
  const slot = (init) => {
    const current = index
    index += 1
    if (!(current in slots)) slots[current] = init()
    return slots[current]
  }
  const sameDeps = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => Object.is(value, b[i]))
  const dispatcher = {
    useState: (initial) => {
      const state = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }))
      return [state.value, (next) => { state.value = typeof next === 'function' ? next(state.value) : next }]
    },
    useMemo: (factory, deps) => {
      const memo = slot(() => ({ deps: null, value: undefined }))
      if (!sameDeps(memo.deps, deps)) {
        memo.value = factory()
        memo.deps = deps
      }
      return memo.value
    },
    useCallback: (callback, deps) => dispatcher.useMemo(() => callback, deps),
    useRef: (initial) => slot(() => ({ current: initial })),
    useEffect: () => { slot(() => null) },
    useLayoutEffect: () => { slot(() => null) },
    useInsertionEffect: () => { slot(() => null) },
    useDebugValue: () => {},
    useSyncExternalStore: (subscribe, getSnapshot) => { slot(() => null); return getSnapshot() },
  }
  return () => {
    const previous = internals.H
    internals.H = dispatcher
    index = 0
    try {
      return hook()
    } finally {
      internals.H = previous
    }
  }
}

test('useRendererTranslation keeps t across renders when the namespaces array is a new literal', async () => {
  useSettingsStore.setState({ uiLocale: 'en' })
  await initializeRendererI18n({ uiLocale: 'en' })
  // Components call it as useRendererTranslation(['core']): a new array on every render.
  const render = createHookRenderer(() => useRendererTranslation(['core']))
  const first = render()
  const second = render()
  assert.equal(typeof first.t, 'function')
  assert.equal(second.t, first.t)
  assert.equal(second.t('core:terminal.common.terminalTitle', { defaultValue: 'Terminal' }), first.t('core:terminal.common.terminalTitle', { defaultValue: 'Terminal' }))
})

test('useRendererTranslation gives a new t when the namespaces change', async () => {
  await initializeRendererI18n({ uiLocale: 'en' })
  let namespaces = ['core']
  const render = createHookRenderer(() => useRendererTranslation(namespaces))
  const first = render()
  namespaces = ['core', 'settings']
  const second = render()
  assert.notEqual(second.t, first.t)
  namespaces = ['core', 'settings']
  assert.equal(render().t, second.t)
})
