import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

import {
  ensurePlaywrightChromiumRuntime,
  ensurePlaywrightFfmpegRuntime,
  installPlaywrightChromiumRuntime,
  resolvePlaywrightCliPath,
} from '../../src/main/tools/browser-runtime-installer.mjs'

async function createChromiumInstall(rootDir, installDir = 'chromium-3000') {
  const executablePath = path.join(rootDir, installDir, 'chrome-win', 'chrome.exe')
  await fs.mkdir(path.dirname(executablePath), { recursive: true })
  await fs.writeFile(executablePath, 'browser')
  return executablePath
}

function createSpawnStub(handler) {
  const calls = []
  const spawnImpl = (command, args, options) => {
    const child = new EventEmitter()
    calls.push({ command, args, options })
    queueMicrotask(async () => {
      try {
        await handler({ command, args, options, child, callCount: calls.length })
      } catch (error) {
        child.emit('error', error)
      }
    })
    return child
  }
  return { spawnImpl, calls }
}

test('ensurePlaywrightChromiumRuntime returns an existing runtime without spawning an install', async () => {
  const installRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-browser-runtime-existing-'))
  const executablePath = await createChromiumInstall(installRoot)
  const { spawnImpl, calls } = createSpawnStub(async () => {
    throw new Error('spawn should not be called when a runtime already exists')
  })

  try {
    const runtime = await ensurePlaywrightChromiumRuntime({
      installRoot,
      spawnImpl,
      platform: 'win32',
    })

    assert.equal(runtime.installed, false)
    assert.equal(runtime.executablePath, executablePath)
    assert.equal(calls.length, 0)
  } finally {
    await fs.rm(installRoot, { recursive: true, force: true })
  }
})

test('resolvePlaywrightCliPath derives the CLI from the Playwright package root', async () => {
  const cliPath = resolvePlaywrightCliPath()
  assert.match(cliPath, /playwright-core[\\/]+cli\.js$/i)
  const stats = await fs.stat(cliPath)
  assert.equal(stats.isFile(), true)
})

test('ensurePlaywrightChromiumRuntime shares one install and sets the Playwright browser env for Electron', async () => {
  const installRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-browser-runtime-install-'))
  const { spawnImpl, calls } = createSpawnStub(async ({ options, child }) => {
    await createChromiumInstall(options.env.PLAYWRIGHT_BROWSERS_PATH)
    setTimeout(() => child.emit('exit', 0), 10)
  })

  try {
    const [first, second] = await Promise.all([
      ensurePlaywrightChromiumRuntime({
        installRoot,
        cliPath: 'playwright-core/cli.js',
        spawnImpl,
        platform: 'win32',
        processVersions: { electron: '40.6.0' },
      }),
      ensurePlaywrightChromiumRuntime({
        installRoot,
        cliPath: 'playwright-core/cli.js',
        spawnImpl,
        platform: 'win32',
        processVersions: { electron: '40.6.0' },
      }),
    ])

    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].args, ['playwright-core/cli.js', 'install', 'chromium'])
    assert.equal(calls[0].options.env.PLAYWRIGHT_BROWSERS_PATH, installRoot)
    assert.equal(calls[0].options.env.ELECTRON_RUN_AS_NODE, '1')
    assert.equal(first.installed, true)
    assert.equal(second.installed, true)
    assert.equal(first.executablePath, second.executablePath)
  } finally {
    await fs.rm(installRoot, { recursive: true, force: true })
  }
})

test('installPlaywrightChromiumRuntime fails when Playwright exits successfully but no browser executable is produced', async () => {
  const installRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-browser-runtime-missing-exe-'))
  const { spawnImpl } = createSpawnStub(async ({ child }) => {
    setTimeout(() => child.emit('exit', 0), 10)
  })

  try {
    await assert.rejects(
      () => installPlaywrightChromiumRuntime({
        installRoot,
        cliPath: 'playwright-core/cli.js',
        spawnImpl,
        platform: 'win32',
      }),
      /no browser executable was found/i,
    )
  } finally {
    await fs.rm(installRoot, { recursive: true, force: true })
  }
})

test('a caller arriving after executable creation still shares the unfinished install', async () => {
  const installRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-browser-runtime-inflight-'))
  let executableReady
  const ready = new Promise((resolve) => { executableReady = resolve })
  let finishInstall
  const finished = new Promise((resolve) => { finishInstall = resolve })
  const { spawnImpl, calls } = createSpawnStub(async ({ options, child }) => {
    await createChromiumInstall(options.env.PLAYWRIGHT_BROWSERS_PATH)
    executableReady()
    await finished
    child.emit('exit', 0)
  })
  const options = { installRoot, cliPath: 'playwright-core/cli.js', spawnImpl, platform: 'win32' }
  try {
    const first = ensurePlaywrightChromiumRuntime(options)
    await ready
    const later = ensurePlaywrightChromiumRuntime(options)
    finishInstall()
    const results = await Promise.all([first, later])
    assert.equal(calls.length, 1)
    assert.deepEqual(results[1], results[0])
    assert.equal(results[1].installed, true)
    assert.equal((await ensurePlaywrightChromiumRuntime(options)).installed, false)
  } finally {
    finishInstall()
    await fs.rm(installRoot, { recursive: true, force: true })
  }
})

test('recording installs Playwright ffmpeg into the same folder once, and retries after a failure', async () => {
  const installRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-browser-runtime-ffmpeg-'))
  let fail = true
  const { spawnImpl, calls } = createSpawnStub(async ({ child }) => {
    setTimeout(() => child.emit('exit', fail ? 1 : 0), 5)
  })
  const options = { installRoot, cliPath: 'playwright-core/cli.js', spawnImpl, processVersions: { electron: '40.6.0' } }
  try {
    await assert.rejects(() => ensurePlaywrightFfmpegRuntime(options), /ffmpeg install failed/)
    fail = false
    await Promise.all([ensurePlaywrightFfmpegRuntime(options), ensurePlaywrightFfmpegRuntime(options)])
    await ensurePlaywrightFfmpegRuntime(options)
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1].args, ['playwright-core/cli.js', 'install', 'ffmpeg'])
    assert.equal(calls[1].options.env.PLAYWRIGHT_BROWSERS_PATH, installRoot)
    assert.equal(calls[1].options.env.ELECTRON_RUN_AS_NODE, '1')
  } finally {
    await fs.rm(installRoot, { recursive: true, force: true })
  }
})

test('an empty install folder is refused instead of resolving to the current folder', async () => {
  const { spawnImpl, calls } = createSpawnStub(async ({ child }) => {
    setTimeout(() => child.emit('exit', 0), 5)
  })
  for (const installRoot of ['', '   ', undefined]) {
    await assert.rejects(
      () => ensurePlaywrightFfmpegRuntime({ installRoot, cliPath: 'playwright-core/cli.js', spawnImpl }),
      /install root is required/,
    )
    await assert.rejects(
      () => ensurePlaywrightChromiumRuntime({ installRoot, cliPath: 'playwright-core/cli.js', spawnImpl }),
      /install root is required/,
    )
  }
  assert.equal(calls.length, 0)
})
