import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { resolveChromiumExecutablePathInRoot } from './browser-runtime-paths.mjs'

const require = createRequire(import.meta.url)
const installPromisesByRoot = new Map()
const ffmpegInstallsByRoot = new Map()

export function resolvePlaywrightCliPath() {
  try {
    const packageJsonPath = require.resolve('playwright-core/package.json')
    return path.join(path.dirname(packageJsonPath), 'cli.js')
  } catch {
    return ''
  }
}

export async function installPlaywrightChromiumRuntime({
  installRoot = '',
  cliPath = resolvePlaywrightCliPath(),
  spawnImpl = spawn,
  execPath = process.execPath,
  cwd = process.cwd(),
  env = process.env,
  processVersions = process.versions,
  platform = process.platform,
} = {}) {
  const targetRoot = resolveInstallRoot(installRoot)
  if (!cliPath) {
    throw new Error(
      'playwright-core is required before installing the browser runtime. Run npm install first.',
    )
  }

  await fs.mkdir(targetRoot, { recursive: true })
  await runPlaywrightInstall('chromium', { targetRoot, cliPath, spawnImpl, execPath, cwd, env, processVersions })

  const executablePath = await resolveChromiumExecutablePathInRoot(targetRoot, { platform })
  if (!executablePath) {
    throw new Error('Playwright Chromium install completed but no browser executable was found.')
  }
  return executablePath
}

// An empty folder must not resolve to the current directory: Playwright would download into it
// (a test run outside Electron once filled the repository root this way).
function resolveInstallRoot(installRoot) {
  const raw = String(installRoot || '').trim()
  if (!raw) throw new Error('A browser runtime install root is required.')
  return path.resolve(raw)
}

// Playwright reads PLAYWRIGHT_BROWSERS_PATH both when it installs and when it runs, so ADDOM installs into
// its own folder and loads Playwright with the same folder.
function runPlaywrightInstall(name, { targetRoot, cliPath, spawnImpl, execPath, cwd, env, processVersions }) {
  return new Promise((resolve, reject) => {
    const child = spawnImpl(
      execPath,
      [cliPath, 'install', name],
      {
        cwd,
        stdio: 'inherit',
        windowsHide: true,
        env: {
          ...env,
          PLAYWRIGHT_BROWSERS_PATH: targetRoot,
          ...(processVersions?.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
        },
      },
    )
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) {
        resolve()
        return
      }
      reject(new Error(`Playwright ${name} install failed with exit code ${code || 1}.`))
    })
  })
}

// Recording video needs Playwright's ffmpeg in the same folder. Playwright skips the download when the
// right version is already there, so this runs once per folder while the app is open.
export async function ensurePlaywrightFfmpegRuntime({
  installRoot = '',
  cliPath = resolvePlaywrightCliPath(),
  spawnImpl = spawn,
  execPath = process.execPath,
  cwd = process.cwd(),
  env = process.env,
  processVersions = process.versions,
} = {}) {
  const targetRoot = resolveInstallRoot(installRoot)
  if (!cliPath) {
    throw new Error('playwright-core is required before installing the browser runtime. Run npm install first.')
  }
  let install = ffmpegInstallsByRoot.get(targetRoot)
  if (!install) {
    install = fs.mkdir(targetRoot, { recursive: true })
      .then(() => runPlaywrightInstall('ffmpeg', { targetRoot, cliPath, spawnImpl, execPath, cwd, env, processVersions }))
    ffmpegInstallsByRoot.set(targetRoot, install)
    install.catch(() => ffmpegInstallsByRoot.delete(targetRoot))
  }
  await install
}

export async function ensurePlaywrightChromiumRuntime({
  installRoot = '',
  platform = process.platform,
  ...options
} = {}) {
  const targetRoot = resolveInstallRoot(installRoot)

  // Callers that arrive together share one check and one install, so none of them mistakes the
  // others' fresh install for one that was already there.
  const existingInstallPromise = installPromisesByRoot.get(targetRoot)
  if (existingInstallPromise) {
    return await existingInstallPromise
  }

  const installPromise = (async () => {
    const existingExecutablePath = await resolveChromiumExecutablePathInRoot(targetRoot, { platform })
    if (existingExecutablePath) {
      return {
        executablePath: existingExecutablePath,
        installed: false,
      }
    }
    const executablePath = await installPlaywrightChromiumRuntime({
      installRoot: targetRoot,
      platform,
      ...options,
    })
    return {
      executablePath,
      installed: true,
    }
  })()

  installPromisesByRoot.set(targetRoot, installPromise)
  try {
    return await installPromise
  } finally {
    installPromisesByRoot.delete(targetRoot)
  }
}
