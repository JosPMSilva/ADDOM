// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
// Which profile this process runs on, read from the environment before anything else in main loads.
import path from 'node:path'

export function resolveStartupProfile(app, env = process.env) {
  // IS_DEV: true when running via `npm run dev` (Vite dev server is up).
  // Set ADDOM_DEV=1 explicitly, or it falls back to checking if app is packaged.
  const isDev = env.ADDOM_DEV === '1' || (!app.isPackaged && env.ADDOM_DEV !== '0')
  const explicitUserDataPath = String(env.ADDOM_USER_DATA_PATH || '').trim()
  const isPackagedBrowserSmoke = app.isPackaged && env.ADDOM_PACKAGED_BROWSER_SMOKE === '1'
  const isPackagedTerminalSmoke = app.isPackaged && env.ADDOM_PACKAGED_TERMINAL_SMOKE === '1'
  return { isDev, explicitUserDataPath, isPackagedBrowserSmoke, isPackagedTerminalSmoke,
    isPackagedSmoke: isPackagedBrowserSmoke || isPackagedTerminalSmoke }
}

// A separate user data directory in dev, so the dev instance never conflicts with the installed
// production app's cache, database or single-instance lock.
export function applyStartupUserData(app, { isDev, explicitUserDataPath }) {
  if (explicitUserDataPath) app.setPath('userData', path.resolve(explicitUserDataPath))
  else if (isDev) app.setPath('userData', path.join(app.getPath('appData'), 'addom-dev'))
}
