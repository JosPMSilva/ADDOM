import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { runCommand } from '../../src/main/tools/command-tools-runner.mjs'
import {
  listBackgroundCommands,
  refreshBackgroundCommands,
  stopBackgroundCommand,
  takeBackgroundJobNotices,
} from '../../src/main/tools/command-tools-background.mjs'
import { disposeForegroundJobSupervisor } from '../../src/main/tools/windows-foreground-job-supervisor.mjs'
import { readBackgroundProcessIdentities, stopVerifiedBackgroundProcess } from '../../src/main/tools/background-command-process-identity.mjs'

function createTempProject(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-fg-job-'))
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, name), content)
  }
  return root
}

async function removeTempProject(root) {
  assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()))
  assert.match(path.basename(root), /^addom-fg-job-/)
  await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 30, retryDelay: 150 })
}

async function waitForFile(filePath, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (fs.existsSync(filePath)) {
      const text = fs.readFileSync(filePath, 'utf8').trim()
      if (text) return text
    }
    await delay(25)
  }
  return ''
}

test.after(async () => {
  await disposeForegroundJobSupervisor()
})

test('foreground Job Object preserves exit codes, stdout/stderr, UTF-8 encoding, and Store-alias shells', { skip: process.platform !== 'win32', timeout: 30_000 }, async (t) => {
  const root = createTempProject({
    'echo.cjs': `
      console.log('UTF8_OUT: café 日本語')
      console.error('UTF8_ERR: detalhe')
      process.exit(Number(process.argv[2] || 0))
    `,
  })
  t.after(() => removeTempProject(root))

  const okOut = await runCommand(root, { command: 'node echo.cjs 0', shell: 'cmd' }, { commandSafety: {} })
  assert.match(okOut, /UTF8_OUT: café 日本語/)
  assert.match(okOut, /UTF8_ERR: detalhe/)

  const failOut = await runCommand(root, { command: 'node echo.cjs 7', shell: 'cmd' }, { commandSafety: {} })
  assert.match(failOut, /Command exited with code 7 \(cmd\)\./)
  assert.match(failOut, /UTF8_OUT: café 日本語/)

  const psOut = await runCommand(root, { command: 'Write-Output "PS_UTF8: ação 界"', shell: 'powershell' }, { commandSafety: {} })
  assert.match(psOut, /PS_UTF8: ação 界/)
})

test('concurrent foreground commands run cleanly without leaking pipe handles across commands', { skip: process.platform !== 'win32', timeout: 25_000 }, async (t) => {
  const root = createTempProject()
  t.after(() => removeTempProject(root))

  const results = await Promise.all(
    Array.from({ length: 6 }, (_, index) => runCommand(
      root,
      { command: `node -e "setTimeout(() => console.log('WORKER_${index}'), ${(6 - index) * 40})"`, shell: 'cmd' },
      { commandSafety: {} },
    )),
  )
  results.forEach((output, index) => {
    assert.match(output, new RegExp(`WORKER_${index}`))
    for (let other = 0; other < 6; other++) {
      if (other !== index) assert.doesNotMatch(output, new RegExp(`WORKER_${other}`))
    }
  })
})

test('foreground timeout kills the entire job including an orphaned descendant whose parent exited', { skip: process.platform !== 'win32', timeout: 25_000 }, async (t) => {
  const marker = 'grandchild.pid'
  const root = createTempProject({
    'grandchild.cjs': `
      const fs = require('node:fs')
      fs.writeFileSync(${JSON.stringify(marker)}, String(process.pid))
      setTimeout(() => {}, 60000)
    `,
    // Intermediate launcher exits immediately after spawning a detached grandchild;
    // the outer script sleeps so the command hits timeout while the grandchild is orphaned.
    'parent.cjs': `
      const { spawn } = require('node:child_process')
      const child = spawn(process.execPath, ['grandchild.cjs'], { stdio: 'ignore', detached: true, windowsHide: true })
      child.unref()
      process.exit(0)
    `,
    'outer.cjs': `
      const { spawnSync } = require('node:child_process')
      spawnSync(process.execPath, ['parent.cjs'], { stdio: 'inherit' })
      setTimeout(() => {}, 60000)
    `,
  })
  t.after(() => removeTempProject(root))

  const markerPath = path.join(root, marker)
  await assert.rejects(
    () => runCommand(root, { command: 'node outer.cjs', shell: 'cmd', timeout_ms: 1_500 }, { commandSafety: {} }),
    /Command timed out after 1500 ms/,
  )

  const grandchildPid = Number(fs.existsSync(markerPath) ? fs.readFileSync(markerPath, 'utf8').trim() : 0)
  assert.ok(grandchildPid > 0, 'grandchild started before timeout')
  const identities = await readBackgroundProcessIdentities([grandchildPid])
  assert.equal(identities[grandchildPid], null, 'orphaned grandchild must already be terminated when timeout rejects')
})

test('foreground cancellation kills the entire job including an orphaned descendant whose parent exited', { skip: process.platform !== 'win32', timeout: 25_000 }, async (t) => {
  const marker = 'grandchild.pid'
  const root = createTempProject({
    'grandchild.cjs': `
      const fs = require('node:fs')
      fs.writeFileSync(${JSON.stringify(marker)}, String(process.pid))
      setTimeout(() => {}, 60000)
    `,
    'parent.cjs': `
      const { spawn } = require('node:child_process')
      const child = spawn(process.execPath, ['grandchild.cjs'], { stdio: 'ignore', detached: true, windowsHide: true })
      child.unref()
      process.exit(0)
    `,
    'outer.cjs': `
      const { spawnSync } = require('node:child_process')
      spawnSync(process.execPath, ['parent.cjs'], { stdio: 'inherit' })
      setTimeout(() => {}, 60000)
    `,
  })
  t.after(() => removeTempProject(root))

  const markerPath = path.join(root, marker)
  const controller = new AbortController()
  const runPromise = runCommand(
    root,
    { command: 'node outer.cjs', shell: 'cmd', timeout_ms: 30_000 },
    { signal: controller.signal, commandSafety: {} },
  )

  const grandchildPid = Number(await waitForFile(markerPath, 8_000))
  assert.ok(grandchildPid > 0, 'grandchild started before cancellation')
  controller.abort()

  await assert.rejects(runPromise, (error) => error?.name === 'AbortError' || /Command cancelled/.test(String(error?.message || '')))
  const identities = await readBackgroundProcessIdentities([grandchildPid])
  assert.equal(identities[grandchildPid], null, 'orphaned grandchild must already be terminated when cancellation rejects')
})

test('a normal foreground command with no leftovers registers no job row and adds no extra text', { skip: process.platform !== 'win32', timeout: 20_000 }, async (t) => {
  const root = createTempProject()
  t.after(() => removeTempProject(root))

  const output = await runCommand(root, { command: 'node -e "console.log(\'CLEAN_DONE\')"', shell: 'cmd' }, { commandSafety: {}, threadId: 'fg-clean' })
  assert.equal(output.trim(), 'stdout:\nCLEAN_DONE')
  assert.deepEqual(listBackgroundCommands({ projectRoot: root }), [])
})

test('all four detached launchers appear as foreground leftover jobs and Stop ends their whole tree', { skip: process.platform !== 'win32', timeout: 60_000 }, async (t) => {
  const root = createTempProject({
    'sleeper.cjs': `
      const fs = require('node:fs')
      const marker = process.argv[2]
      if (marker) fs.writeFileSync(marker, String(process.pid))
      setTimeout(() => {}, 60000)
    `,
    'node-detached.cjs': `
      const { spawn } = require('node:child_process')
      const child = spawn(process.execPath, ['sleeper.cjs', 'detached.pid'], { stdio: 'ignore', detached: true, windowsHide: true })
      child.unref()
      console.log('SPAWNED_DETACHED=' + child.pid)
    `,
    'http-server.cjs': `
      const fs = require('node:fs')
      const http = require('node:http')
      const server = http.createServer((req, res) => { res.end('ok') })
      server.listen(0, '127.0.0.1', () => {
        fs.writeFileSync('http.json', JSON.stringify({ pid: process.pid, port: server.address().port }))
      })
    `,
    'daemon-launcher.cjs': `
      const fs = require('node:fs')
      const { spawn } = require('node:child_process')
      const child = spawn(process.execPath, ['http-server.cjs'], { stdio: 'ignore', detached: true, windowsHide: true })
      child.unref()
      const deadline = Date.now() + 8000
      while (!fs.existsSync('http.json') && Date.now() < deadline) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25)
      }
      console.log('DAEMON_READY')
    `,
  })
  const startedJobIds = []
  t.after(async () => {
    for (const id of startedJobIds) await stopBackgroundCommand(id, { force: true }).catch(() => {})
    takeBackgroundJobNotices('fg-leftovers')
    await removeTempProject(root)
  })

  const cases = [
    {
      name: 'Start-Process',
      command: "Start-Process -FilePath 'node' -ArgumentList 'sleeper.cjs','startproc.pid' -WindowStyle Hidden",
      shell: 'powershell',
      marker: 'startproc.pid',
    },
    {
      name: 'Node detached: true',
      command: 'node node-detached.cjs',
      shell: 'cmd',
      marker: 'detached.pid',
    },
    {
      name: 'cmd /c start /b',
      command: 'start "" /b node sleeper.cjs cmdstart.pid',
      shell: 'cmd',
      marker: 'cmdstart.pid',
    },
    {
      name: 'self-daemonizing HTTP server',
      command: 'node daemon-launcher.cjs',
      shell: 'cmd',
      jsonMarker: 'http.json',
    },
  ]

  for (const entry of cases) {
    const output = await runCommand(
      root,
      { command: entry.command, shell: entry.shell, timeout_ms: 20_000 },
      { commandSafety: {}, threadId: 'fg-leftovers' },
    )
    const jobId = /\[job (bg-\d+-\d+)\]/.exec(output)?.[1] || ''
    assert.ok(jobId, `${entry.name}: expected leftover job id in output:\n${output}`)
    startedJobIds.push(jobId)
    assert.match(output, /a process it started is still running/, `${entry.name}: expected factual leftover note`)
    assert.match(output, /\bnode\b/i, `${entry.name}: expected program name in result line`)

    let pid = 0
    let port = 0
    if (entry.jsonMarker) {
      const info = JSON.parse(await waitForFile(path.join(root, entry.jsonMarker), 8_000))
      pid = Number(info.pid)
      port = Number(info.port)
    } else {
      pid = Number(await waitForFile(path.join(root, entry.marker), 8_000))
    }
    assert.ok(pid > 0, `${entry.name}: leftover process wrote pid`)

    const row = listBackgroundCommands({ projectRoot: root }).find((job) => job.id === jobId)
    assert.ok(row, `${entry.name}: leftover row present in the Commands panel`)
    assert.equal(row.origin, 'foreground_leftover', `${entry.name}: marked as foreground_leftover`)
    assert.equal(row.canStop, true, `${entry.name}: row is stoppable`)
    assert.equal(row.program.toLowerCase(), 'node', `${entry.name}: reports program name`)
    assert.ok(row.processIds.includes(pid), `${entry.name}: tracks leftover pid ${pid}`)
    if (port > 0) {
      assert.ok(row.ports.includes(port), `${entry.name}: reports listening port ${port} (got ${JSON.stringify(row.ports)})`)
    }

    const stopped = await stopBackgroundCommand(jobId, { projectRoot: root })
    assert.equal(stopped.stopped, true, `${entry.name}: Stop succeeds`)
    assert.equal(stopped.job.status, 'stopped', `${entry.name}: job finalized as stopped`)
    assert.equal((await readBackgroundProcessIdentities([pid]))[pid], null, `${entry.name}: 0 survivors after Stop`)

    if (port > 0) {
      const replacement = net.createServer()
      await new Promise((resolve, reject) => {
        replacement.once('error', reject)
        replacement.listen(port, '127.0.0.1', resolve)
      })
      await new Promise((resolve) => replacement.close(resolve))
    }
  }
  assert.deepEqual(listBackgroundCommands({ projectRoot: root }), [])
  assert.deepEqual(takeBackgroundJobNotices('fg-leftovers'), [], 'stopped leftover jobs do not emit failure notices')
})

test('a foreground leftover that exits on its own clears from running jobs on refresh', { skip: process.platform !== 'win32', timeout: 25_000 }, async (t) => {
  const root = createTempProject({
    'short-leftover.cjs': `
      const fs = require('node:fs')
      const { spawn } = require('node:child_process')
      const child = spawn(process.execPath, ['-e', 'const fs=require("node:fs");const t=setInterval(()=>{if(fs.existsSync("stop.flag")){clearInterval(t);process.exit(0)}},25)'], { stdio: 'ignore', detached: true, windowsHide: true })
      child.unref()
      console.log('PID=' + child.pid)
    `,
  })
  let jobId = ''
  t.after(async () => {
    fs.writeFileSync(path.join(root, 'stop.flag'), '1')
    if (jobId) await stopBackgroundCommand(jobId, { force: true }).catch(() => {})
    takeBackgroundJobNotices('fg-self-exit')
    await removeTempProject(root)
  })

  const output = await runCommand(root, { command: 'node short-leftover.cjs', shell: 'cmd' }, { commandSafety: {}, threadId: 'fg-self-exit' })
  jobId = /\[job (bg-\d+-\d+)\]/.exec(output)?.[1] || ''
  assert.ok(jobId, output)
  assert.ok(listBackgroundCommands({ projectRoot: root }).some((row) => row.id === jobId))

  fs.writeFileSync(path.join(root, 'stop.flag'), '1')
  const deadline = Date.now() + 8_000
  while (Date.now() < deadline) {
    await refreshBackgroundCommands({ statusOnly: true })
    if (!listBackgroundCommands({ projectRoot: root }).some((row) => row.id === jobId)) break
    await delay(100)
  }
  const finished = listBackgroundCommands({ projectRoot: root, includeFinished: true }).find((row) => row.id === jobId)
  assert.equal(finished?.status, 'exited')
  assert.equal(finished?.origin, 'foreground_leftover')
})

test('foreground leftover jobs survive Leave running shutdown and remain stoppable after relaunch', { skip: process.platform !== 'win32', timeout: 35_000 }, async (t) => {
  const userDataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-fg-leave-data-'))
  const project = createTempProject({
    'server.cjs': `
      const fs = require('node:fs')
      const http = require('node:http')
      const server = http.createServer((req, res) => { res.end('ok') })
      server.listen(0, '127.0.0.1', () => {
        fs.writeFileSync('server.json', JSON.stringify({ pid: process.pid, port: server.address().port }))
      })
    `,
    'start.cjs': `
      const fs = require('node:fs')
      const { spawn } = require('node:child_process')
      const child = spawn(process.execPath, ['server.cjs'], { stdio: 'ignore', detached: true, windowsHide: true })
      child.unref()
      const deadline = Date.now() + 8000
      while (!fs.existsSync('server.json') && Date.now() < deadline) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25)
      }
    `,
  })

  const runnerUrl = new URL('../../src/main/tools/command-tools-runner.mjs', import.meta.url).href
  const shutdownUrl = new URL('../../src/main/app-runtime-shutdown.mjs', import.meta.url).href
  const bgUrl = new URL('../../src/main/tools/command-tools-background.mjs', import.meta.url).href

  const sessionCode = `
    import fs from 'node:fs'
    import path from 'node:path'
    import { runCommand } from ${JSON.stringify(runnerUrl)}
    import { prepareAppRuntimeShutdown } from ${JSON.stringify(shutdownUrl)}
    import { refreshBackgroundCommands } from ${JSON.stringify(bgUrl)}
    const output = await runCommand(${JSON.stringify(project)}, { command: 'node start.cjs', shell: 'cmd' }, { commandSafety: {} })
    const jobId = /\\[job (bg-\\d+-\\d+)\\]/.exec(output)?.[1] || ''
    const info = JSON.parse(fs.readFileSync(path.join(${JSON.stringify(project)}, 'server.json'), 'utf8'))
    await prepareAppRuntimeShutdown(null)
    // The window still polls while the app closes; with the supervisor gone, that refresh must not
    // file the kept job as exited.
    await refreshBackgroundCommands()
    console.log(JSON.stringify({ jobId, pid: info.pid, port: info.port }))
  `

  const manager = spawn(process.execPath, ['--input-type=module', '-e', sessionCode], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    env: { ...process.env, ADDOM_USER_DATA_PATH: userDataRoot },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  let err = ''
  manager.stdout.on('data', (chunk) => { out += chunk.toString('utf8') })
  manager.stderr.on('data', (chunk) => { err += chunk.toString('utf8') })
  const [exitCode] = await once(manager, 'close')
  assert.equal(exitCode, 0, err)
  const owned = JSON.parse(out.trim())
  assert.ok(owned.jobId && owned.pid > 0 && owned.port > 0, out)

  const previousUserData = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = userDataRoot
  t.after(async () => {
    if (previousUserData === undefined) delete process.env.ADDOM_USER_DATA_PATH
    else process.env.ADDOM_USER_DATA_PATH = previousUserData
    const ids = await readBackgroundProcessIdentities([owned.pid]).catch(() => null)
    if (ids?.[owned.pid]) await stopVerifiedBackgroundProcess(owned.pid, ids[owned.pid]).catch(() => {})
    await removeTempProject(project)
    await fs.promises.rm(userDataRoot, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 })
  })

  // Confirm the leftover process actually survived ADDOM's Leave-running quit.
  const aliveIdentities = await readBackgroundProcessIdentities([owned.pid])
  assert.match(String(aliveIdentities?.[owned.pid] || ''), /^\d+$/, 'leftover server must survive Leave running quit')

  // Relaunch a fresh registry and verify recovery + Stop work identically to background jobs.
  const recoveredRegistry = await import(`${bgUrl}?fg-leave-recovery-${Date.now()}`)
  await recoveredRegistry.refreshBackgroundCommands()
  const rows = recoveredRegistry.listBackgroundCommands({ projectRoot: project })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, owned.jobId)
  assert.equal(rows[0].origin, 'foreground_leftover')
  assert.equal(rows[0].recovered, true)
  assert.equal(rows[0].canStop, true)
  assert.equal(rows[0].program, 'node')
  assert.ok(rows[0].ports.includes(owned.port))

  const stopped = await recoveredRegistry.stopBackgroundCommand(owned.jobId, { projectRoot: project })
  assert.equal(stopped.stopped, true)
  assert.equal((await readBackgroundProcessIdentities([owned.pid]))[owned.pid], null, 'recovered leftover server must exit after Stop')
})

test('concurrent Store-alias PowerShell commands succeed without ACCESS_DENIED and keep child ownership', { skip: process.platform !== 'win32', timeout: 25_000 }, async (t) => {
  const root = createTempProject()
  t.after(() => removeTempProject(root))

  const [first, second] = await Promise.all([
    runCommand(root, { command: 'Start-Sleep -Milliseconds 600; Write-Output PS_CONC_ONE', shell: 'powershell', timeout_ms: 15_000 }, { commandSafety: {} }),
    (async () => {
      await delay(150)
      return runCommand(root, { command: 'Write-Output PS_CONC_TWO', shell: 'powershell', timeout_ms: 15_000 }, { commandSafety: {} })
    })(),
  ])
  assert.match(first, /PS_CONC_ONE/)
  assert.match(second, /PS_CONC_TWO/)
})
