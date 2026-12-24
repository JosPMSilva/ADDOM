import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'

import {
  isNativeRuntimePrepared,
  readNativeRuntimeMarker,
  writeNativeRuntimeMarker,
} from '../../scripts/ensure-native-runtime.mjs'

function writeBinding(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, 'binding')
}

test('on Linux the shipped node-pty and better-sqlite3 prebuilds are enough, with no source build', async () => {
  const repoRoot = await mkdtemp(path.join(os.tmpdir(), 'addom-native-runtime-linux-'))
  try {
    const options = { repoRoot, target: '99.0.0', platform: 'linux', arch: 'x64' }
    writeNativeRuntimeMarker('electron', options)
    writeBinding(path.join(repoRoot, 'node_modules', 'better-sqlite3', 'prebuilds', 'linux-x64.node'))
    assert.equal(isNativeRuntimePrepared('electron', options), false)
    writeBinding(path.join(repoRoot, 'node_modules', 'node-pty', 'prebuilds', 'linux-x64', 'pty.node'))
    assert.equal(isNativeRuntimePrepared('electron', options), true)
  } finally {
    await rm(repoRoot, { recursive: true, force: true })
  }
})

test('native runtime marker validates prepared node runtime only when portable prebuilds exist', async () => {
  const repoRoot = await mkdtemp(path.join(os.tmpdir(), 'addom-native-runtime-node-'))
  try {
    const betterSqliteBinding = path.join(repoRoot, 'node_modules', 'better-sqlite3', 'prebuilds', 'win32-x64.node')
    const nodePtyConptyBinding = path.join(repoRoot, 'node_modules', 'node-pty', 'prebuilds', 'win32-x64', 'conpty.node')
    const nodePtyConptyDll = path.join(repoRoot, 'node_modules', 'node-pty', 'prebuilds', 'win32-x64', 'conpty', 'conpty.dll')
    const nodePtyOpenConsole = path.join(repoRoot, 'node_modules', 'node-pty', 'prebuilds', 'win32-x64', 'conpty', 'OpenConsole.exe')
    const target = '99.0.0'

    assert.equal(isNativeRuntimePrepared('node', {
      repoRoot,
      target,
      platform: 'win32',
      arch: 'x64',
    }), false)

    writeNativeRuntimeMarker('node', { repoRoot, target })
    assert.equal(isNativeRuntimePrepared('node', {
      repoRoot,
      target,
      platform: 'win32',
      arch: 'x64',
    }), false)

    writeBinding(betterSqliteBinding)
    writeBinding(nodePtyConptyBinding)
    writeBinding(nodePtyConptyDll)
    writeBinding(nodePtyOpenConsole)
    assert.equal(isNativeRuntimePrepared('node', {
      repoRoot,
      target,
      platform: 'win32',
      arch: 'x64',
    }), true)

    const marker = readNativeRuntimeMarker(repoRoot)
    assert.equal(marker.runtime, 'node')
    assert.equal(marker.target, target)
  } finally {
    await rm(repoRoot, { recursive: true, force: true })
  }
})

test('native runtime marker accepts electron runtime on Windows when portable native artifacts exist', async () => {
  const repoRoot = await mkdtemp(path.join(os.tmpdir(), 'addom-native-runtime-electron-'))
  try {
    const target = '44.1.0'
    const betterSqliteBinding = path.join(repoRoot, 'node_modules', 'better-sqlite3', 'prebuilds', 'win32-x64.node')
    const nodePtyConptyBinding = path.join(repoRoot, 'node_modules', 'node-pty', 'prebuilds', 'win32-x64', 'conpty.node')
    const nodePtyConptyDll = path.join(repoRoot, 'node_modules', 'node-pty', 'prebuilds', 'win32-x64', 'conpty', 'conpty.dll')
    const nodePtyOpenConsole = path.join(repoRoot, 'node_modules', 'node-pty', 'prebuilds', 'win32-x64', 'conpty', 'OpenConsole.exe')

    writeNativeRuntimeMarker('electron', {
      repoRoot,
      target,
      platform: 'win32',
      arch: 'x64',
    })

    writeBinding(betterSqliteBinding)
    assert.equal(isNativeRuntimePrepared('electron', {
      repoRoot,
      target,
      platform: 'win32',
      arch: 'x64',
    }), false)

    writeBinding(nodePtyConptyBinding)
    writeBinding(nodePtyConptyDll)
    writeBinding(nodePtyOpenConsole)
    assert.equal(isNativeRuntimePrepared('electron', {
      repoRoot,
      target,
      platform: 'win32',
      arch: 'x64',
    }), true)
  } finally {
    await rm(repoRoot, { recursive: true, force: true })
  }
})

test('node-pty stays on a release that locks the ConPTY handle list', () => {
  // 1.1.0 crashed the main process when several terminals closed at once (quit, close all).
  const packageJson = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'package.json'), 'utf8'))
  const [, major, minor, beta] = /^(\d+)\.(\d+)\.\d+(?:-beta\.(\d+))?$/.exec(packageJson.dependencies['node-pty']) || []
  assert.ok(major, 'node-pty is pinned to an exact version')
  const fixed = Number(major) > 1 || Number(minor) > 2 || (Number(minor) === 2 && (beta === undefined || Number(beta) >= 13))
  assert.equal(fixed, true, 'node-pty must be 1.2.0-beta.13 or later')
})
