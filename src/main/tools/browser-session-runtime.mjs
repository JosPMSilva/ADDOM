import fs from 'node:fs'
import { clampBrowserViewportSize } from '../../common/browser-viewports.mjs'
import { ensurePlaywrightChromiumRuntime, ensurePlaywrightFfmpegRuntime } from './browser-runtime-installer.mjs'
import { getUserDataPlaywrightBrowserRoot, resolveBundledChromiumExecutablePath } from './browser-runtime-paths.mjs'
import { browserUserAgentFor } from './browser-user-agent.mjs'
import { ensureBrowserEgressProxy } from './browser-egress-proxy.mjs'
import { fileGrantPageGuard, handleBrowserRoute, installBrowserWebSocketGuard, refreshSessionTarget } from './browser-tool-policy.mjs'
import { attachBrowserDiagnosticsToPage } from './browser-tool-diagnostics.mjs'
import { addSessionTab } from './browser-tool-tabs.mjs'

let chromium = null

async function resolveBrowserToolUserDataPath(explicitUserDataPath = '') {
  const providedPath = String(explicitUserDataPath || '').trim()
  if (providedPath) return providedPath
  if (!process.versions?.electron) return ''
  try {
    const { app } = await import('electron')
    return String(app?.getPath?.('userData') || '').trim()
  } catch {
    return ''
  }
}

/**
 * Options for the headless browser. Chromium keeps its sandbox: pages there are untrusted, and
 * Playwright turns the sandbox off unless `chromiumSandbox` is set.
 */
const USERNS_RESTRICTION_PATH = '/proc/sys/kernel/apparmor_restrict_unprivileged_userns'

/**
 * Ubuntu 23.10+ can block the user namespaces Chromium's sandbox needs. When the kernel says so,
 * name the cause and Chromium's guide, read 2026-11-19
 * (chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md).
 */
export async function linuxSandboxRestrictionHint({
  platform = process.platform,
  readFile = (filePath) => fs.promises.readFile(filePath, 'utf8'),
} = {}) {
  if (platform !== 'linux') return ''
  try {
    if (String(await readFile(USERNS_RESTRICTION_PATH)).trim() !== '1') return ''
  } catch {
    return ''
  }
  return 'This system blocks the user namespaces Chromium\'s sandbox needs (kernel.apparmor_restrict_unprivileged_userns = 1). '
    + 'Chromium\'s guide lists the ways to allow it: https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md'
}

export function headlessBrowserLaunchOptions(proxyServer = '') {
  return {
    headless: true,
    chromiumSandbox: true,
    args: [
      `--proxy-server=${proxyServer}`,
      '--disable-dev-shm-usage',
      // A sandboxed frame in a process of its own often starts before init scripts reach it, and
      // the file-page guard must run in every frame.
      '--disable-features=IsolateSandboxedIframes',
    ],
  }
}

/**
 * Chrome and Edge come first: they update themselves, while the Chromium pinned by Playwright
 * only changes when ADDOM updates it.
 */
export function buildBrowserLaunchAttempts(baseOptions = {}, executablePath = '', {
  allowSystemBrowserFallback = true,
} = {}) {
  const resolvedExecutablePath = String(executablePath || '').trim()
  return [
    ...(allowSystemBrowserFallback
      ? [
          { label: 'Chrome', options: { ...baseOptions, channel: 'chrome' } },
          { label: 'Microsoft Edge', options: { ...baseOptions, channel: 'msedge' } },
        ]
      : []),
    ...(resolvedExecutablePath
      ? [{
          label: `bundled Chromium (${resolvedExecutablePath})`,
          options: { ...baseOptions, executablePath: resolvedExecutablePath },
        }]
      : []),
    ...(allowSystemBrowserFallback
      ? [{ label: 'Playwright default browser resolution', options: baseOptions }]
      : []),
  ]
}

async function tryLaunchBrowser(engine, launchAttempts = []) {
  let browser = null
  const launchErrors = []
  for (const attempt of Array.isArray(launchAttempts) ? launchAttempts : []) {
    try {
      browser = await engine.launch(attempt.options)
      return { browser, launchErrors }
    } catch (error) {
      launchErrors.push(`${attempt.label}: ${String(error?.message || error || 'unknown launch error')}`)
    }
  }
  return { browser: null, launchErrors }
}

// Playwright fixes its browser folder from PLAYWRIGHT_BROWSERS_PATH when it first loads, and finds ffmpeg
// there. The variable is set only for that load, so commands ADDOM runs keep the user's own setting.
async function loadPlaywright(browserRoot = '') {
  if (chromium) return chromium
  const previous = process.env.PLAYWRIGHT_BROWSERS_PATH
  if (browserRoot) process.env.PLAYWRIGHT_BROWSERS_PATH = browserRoot
  try {
    const pw = await import('playwright-core')
    chromium = pw.chromium
    return chromium
  } catch (error) {
    throw new Error(
      'playwright-core is not installed. Run: npm install playwright-core\n'
      + `Import error: ${String(error?.message || error || 'unknown import error')}`,
    )
  } finally {
    if (previous === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH
    else process.env.PLAYWRIGHT_BROWSERS_PATH = previous
  }
}

/** Recording needs Playwright's ffmpeg, in ADDOM's browser folder; the first recording installs it. */
export async function ensureBrowserRecordingRuntime(options = {}) {
  const userDataPath = await resolveBrowserToolUserDataPath(options.userDataPath)
  const installRoot = String(options.browserRoot || getUserDataPlaywrightBrowserRoot({ userDataPath })).trim()
  // Outside Electron there is no such folder, and Playwright uses its own.
  if (!installRoot) return
  try {
    await ensurePlaywrightFfmpegRuntime({ installRoot, cwd: options.projectRoot || process.cwd() })
  } catch (error) {
    throw new Error(`Recording needs Playwright's ffmpeg, and installing it failed: ${String(error?.message || error)}`)
  }
}

export async function createBrowserSession(options = {}, host) {
  const { nativeHostFactory, createNativeBrowserSession, newSessionState, watchContextPages } = host
  const { width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT } = host.defaultViewport
  const userDataPath = await resolveBrowserToolUserDataPath(options.userDataPath)
  const runtimeInstallRoot = String(
    options.browserRoot
    || getUserDataPlaywrightBrowserRoot({ userDataPath }),
  ).trim()
  const engine = await loadPlaywright(runtimeInstallRoot)
  if (nativeHostFactory) return await createNativeBrowserSession(engine, options)
  const bundledExecutablePath = await resolveBundledChromiumExecutablePath({
    browserRoot: options.browserRoot,
    userDataPath,
    resourcesPath: options.resourcesPath,
    projectRoot: options.projectRoot,
  })
  // Every request off this machine leaves through the egress proxy, which connects to the address
  // the guard approved; Chromium never looks such a host up itself (DR-09).
  const egress = await ensureBrowserEgressProxy()
  const launchOptions = headlessBrowserLaunchOptions(egress.proxyServer)
  const allowSystemBrowserFallback = options.allowSystemBrowserFallback !== false

  let { browser, launchErrors } = await tryLaunchBrowser(
    engine,
    buildBrowserLaunchAttempts(launchOptions, bundledExecutablePath, {
      allowSystemBrowserFallback,
    }),
  )
  let runtimeInstallError = ''
  let installedExecutablePath = ''
  if (!browser && runtimeInstallRoot && !bundledExecutablePath) {
    try {
      const runtime = await ensurePlaywrightChromiumRuntime({
        installRoot: runtimeInstallRoot,
        cwd: options.projectRoot || process.cwd(),
      })
      if (typeof options.onRuntimeInstall === 'function') {
        try {
          options.onRuntimeInstall(runtime)
        } catch {
          // Best-effort smoke/test telemetry only.
        }
      }
      installedExecutablePath = String(runtime?.executablePath || '').trim()
      if (installedExecutablePath) {
        const retry = await tryLaunchBrowser(
          engine,
          buildBrowserLaunchAttempts(launchOptions, installedExecutablePath, {
            allowSystemBrowserFallback: false,
          }),
        )
        browser = retry.browser
        launchErrors = [...launchErrors, ...retry.launchErrors]
      }
    } catch (error) {
      runtimeInstallError = String(error?.message || error || 'unknown install error')
    }
  }
  if (!browser) {
    // Chromium that is present but will not start (a sandbox the system blocks, say) needs the
    // launch log, not advice to install it.
    const foundExecutablePath = bundledExecutablePath || installedExecutablePath
    if (foundExecutablePath) {
      const sandboxHint = await linuxSandboxRestrictionHint()
      throw new Error(`Chromium was found but could not be launched (${foundExecutablePath}).\n${sandboxHint ? `${sandboxHint}\n` : ''}${launchErrors.join('\n')}`)
    }
    const installHint = runtimeInstallError
      ? ` Automatic runtime install also failed: ${runtimeInstallError}\n`
      : ''
    throw new Error(
      `No bundled Chromium was found in the packaged resources, user-data browser cache, or .playwright-browsers.${installHint}Prepare the runtime with "npm run browser:prepare-runtime", allow ADDOM to install Chromium on first use, or install a supported system browser.\n`
      + launchErrors.join('\n'),
    )
  }

  const viewport = clampBrowserViewportSize(options.viewport) || { width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT }
  const contextOptions = { viewport }
  const userAgent = browserUserAgentFor(typeof browser.version === 'function' ? browser.version() : '')
  if (userAgent) contextOptions.userAgent = userAgent
  const context = await browser.newContext(contextOptions)
  const session = newSessionState({
    browser,
    context,
    viewport,
  })
  await context.addInitScript(fileGrantPageGuard)
  watchContextPages(session, context)
  await context.route('**/*', async (route) => {
    await handleBrowserRoute(session, route)
  })
  await installBrowserWebSocketGuard(session, context)
  session.page = await context.newPage()
  addSessionTab(session, session.page)
  attachBrowserDiagnosticsToPage(session, session.page)
  await refreshSessionTarget(session)
  return session
}

