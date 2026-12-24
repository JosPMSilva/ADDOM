import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { availableTerminalShellOptions, TERMINAL_DEFAULT_SHELL_OPTIONS } from '../../src/common/terminal/terminal-settings.mjs'

test('settings offer only the shells this machine has', () => {
  const windows = [{ id: 'default' }, { id: 'cmd' }, { id: 'powershell' }, { id: 'pwsh' }, { id: 'git-bash' }]
  assert.deepEqual(availableTerminalShellOptions(windows, 'default'), ['default', 'cmd', 'powershell', 'pwsh', 'git-bash'])
})

test('a saved shell stays listed even when this machine lacks it', () => {
  assert.deepEqual(availableTerminalShellOptions([{ id: 'default' }, { id: 'cmd' }], 'zsh'), ['default', 'cmd', 'zsh'])
})

test('without a probe result every option stays available', () => {
  assert.deepEqual(availableTerminalShellOptions([], 'default'), [...TERMINAL_DEFAULT_SHELL_OPTIONS])
})

test('the terminal settings block probes the shells when the panel has not', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/settings/SettingsTerminalBlock.jsx'), 'utf8')
  assert.match(source, /availableTerminalShellOptions\(availableShells, settings\.defaultShell\)/)
  assert.match(source, /window\.addom\?\.terminal\?\.getRuntimeHealth\?\.\(\)/)
})
