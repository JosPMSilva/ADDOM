// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
// The process entry. It settles the profile folder and takes the single-instance lock (which is per
// profile folder) before the rest of main loads, so a second launch only hands its focus request to
// the running app and quits, without loading the hundreds of modules and SDKs main imports.
// The rest is awaited here, so its top-level setup still runs before the app's ready event
// (electronjs.org/docs/latest/tutorial/esm and the deep-links tutorial, read 2026-12-02).
import { app } from 'electron'
import { applyStartupUserData, resolveStartupProfile } from './startup-profile.mjs'

const profile = resolveStartupProfile(app)
applyStartupUserData(app, profile)
// Chromium 156 still draws 2D canvases with its older engine on Windows, which drops the whole
// window to a few frames a second when a mockup draws many large shapes.
if (process.platform === 'win32') app.commandLine.appendSwitch('enable-features', 'SkiaGraphite')
if (!profile.isPackagedSmoke && !app.requestSingleInstanceLock()) app.quit()
else await import('./index.mjs')
