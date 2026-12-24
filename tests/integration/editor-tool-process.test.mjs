import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnEditorTool } from '../../src/main/editor/editor-tool-process.mjs'

const output = (child) => new Promise((resolve, reject) => {
  let text = ''
  child.stdout.on('data', (chunk) => { text += chunk })
  child.stderr.on('data', (chunk) => { text += chunk })
  child.on('error', reject)
  child.on('close', () => resolve(text))
})

test('a language tool starts from a folder whose name holds spaces and shell characters', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom tool & echo INJECTED & '))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const script = path.join(folder, 'print.mjs')
  fs.writeFileSync(script, 'console.log(JSON.stringify(process.argv.slice(2)))')
  const args = ['--stdio', 'two words', 'a & echo INJECTED']
  let command = process.execPath, commandArgs = [script, ...args]
  if (process.platform === 'win32') {
    command = path.join(folder, 'tool.cmd')
    commandArgs = args
    fs.writeFileSync(command, `@"${process.execPath}" "%~dp0print.mjs" %*\r\n`)
  }
  assert.deepEqual(JSON.parse(await output(spawnEditorTool(command, commandArgs))), args)
})
