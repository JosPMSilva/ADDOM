import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, test } from 'node:test'

import { __testEditorLanguageServiceManagerInternals } from '../../src/main/editor/editor-language-service-manager.mjs'
import { isBenignProviderFailure } from '../../src/main/editor/editor-language-service-manager-shared.mjs'
import { resolveToolchainLspRuntime } from '../../src/main/editor/editor-provider-discovery.mjs'
import {
  createToolchainLspProviderSession,
  toolchainLspForLanguage,
} from '../../src/main/editor/editor-toolchain-lsp-providers.mjs'
import { buildLocalizedEditorCapabilityMessage } from '../../src/renderer/components/editor/editor-setup-hints.mjs'

const tempDirs = []
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true })
})

function makeProject(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-toolchain-lsp-'))
  tempDirs.push(root)
  for (const [relPath, content] of Object.entries(files)) {
    const target = path.join(root, relPath)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content)
  }
  return root
}

function fakeResolution(providerId, projectRoot) {
  return {
    id: providerId,
    available: true,
    source: 'test-double',
    workspaceRoot: projectRoot,
    command: process.execPath,
    args: [],
    env: {},
    cwd: projectRoot,
    executablePath: path.join(projectRoot, `fake-${providerId}`),
    message: `Using fake ${providerId}.`,
    reason: '',
  }
}

function fakeSession(calls, formatted) {
  return {
    async start() { return true },
    async stop() { return true },
    async updateDocument(doc) { calls.push(['update', doc.filePath]) },
    async closeDocument() {},
    async saveDocument() {},
    async requestHover() {
      return { range: null, contents: [{ value: '```rust\nfn main()\n```' }] }
    },
    async requestDefinition() { return [] },
    async requestReferences() { return [] },
    async requestSymbols() { return [] },
    async requestFormatting() {
      calls.push(['format'])
      return { changed: true, formatted }
    },
    async requestCodeActions() { return [] },
    async requestDiagnostics() {
      calls.push(['diagnostics'])
      return [{
        range: { start: { line: 0, character: 3 }, end: { line: 0, character: 7 } },
        severity: 1,
        code: 'E0425',
        message: 'cannot find value `x` in this scope',
      }]
    },
  }
}

function createManager({ calls = [], formatted = '', available = true } = {}) {
  return __testEditorLanguageServiceManagerInternals.createEditorLanguageServiceManager({
    resolveToolchainLspRuntime: (providerId, projectFolder) => (available
      ? fakeResolution(providerId, projectFolder)
      : resolveToolchainLspRuntime(providerId, projectFolder, '', { env: {}, homeDir: '', resolveSystemCommandFn: () => '' })),
    createToolchainLspProviderSession: (resolution) => {
      calls.push(['session', resolution.id])
      return fakeSession(calls, formatted)
    },
  })
}

describe('Rust and Go language services', () => {
  test('a Rust file in a Cargo project gets hover, navigation, outline, diagnostics and formatting from rust-analyzer', async () => {
    const projectRoot = makeProject({ 'Cargo.toml': '[package]\nname = "demo"\n', 'src/main.rs': 'fn main(){}\n' })
    const calls = []
    const manager = createManager({ calls, formatted: 'fn main() {}\n' })
    const doc = { projectFolder: projectRoot, filePath: path.join('src', 'main.rs'), language: 'rust' }
    manager.syncDocument({ event: 'open', ...doc, content: 'fn main(){}\n' })

    const hover = await manager.request({ kind: 'hover', ...doc, lineNumber: 1, column: 4 })
    assert.equal(hover.available, true)
    const capabilities = hover.serviceState.capabilities
    for (const kind of ['hover', 'definition', 'references', 'symbols', 'formatting', 'diagnostics']) {
      assert.equal(capabilities[kind].available, true, `${kind} is available`)
    }
    assert.equal(hover.serviceState.diagnosticOwnership.owner, 'rust-analyzer')

    const diagnostics = await manager.request({ kind: 'diagnostics', ...doc })
    assert.equal(diagnostics.available, true)
    assert.equal(diagnostics.diagnosticOwnership.owner, 'rust-analyzer')
    assert.equal(diagnostics.diagnostics.length, 1)
    assert.equal(diagnostics.diagnostics[0].source, 'rust-analyzer')
    assert.equal(diagnostics.diagnostics[0].message, 'cannot find value `x` in this scope')
    assert.equal(diagnostics.diagnostics[0].fatal, true)
    assert.equal(diagnostics.diagnostics[0].ruleId, 'E0425')

    const formatting = await manager.request({ kind: 'formatting', ...doc })
    assert.equal(formatting.available, true)
    assert.equal(formatting.source, 'rust-analyzer')
    assert.equal(formatting.formatted, 'fn main() {}\n')
    assert.ok(formatting.serviceState.health.providers.some((p) => p.id === 'rust-analyzer' && p.status === 'healthy'))
    assert.deepEqual(calls.filter(([kind]) => kind === 'session'), [['session', 'rust-analyzer']])
    await manager.dispose?.()
  })

  test('a Go file outside a module says what is missing and starts no server', async () => {
    const projectRoot = makeProject({ 'main.go': 'package main\n' })
    const calls = []
    const manager = createManager({ calls })
    const doc = { projectFolder: projectRoot, filePath: 'main.go', language: 'go' }
    manager.syncDocument({ event: 'open', ...doc, content: 'package main\n' })

    const hover = await manager.request({ kind: 'hover', ...doc, lineNumber: 1, column: 1 })
    assert.equal(hover.available, false)
    assert.match(hover.message, /require a Go module \(go\.mod, go\.work\)/)
    const formatting = await manager.request({ kind: 'formatting', ...doc })
    assert.equal(formatting.available, false)
    assert.equal(formatting.reason, 'real_provider_missing')
    assert.match(formatting.serviceState.capabilities.formatting.message, /^Formatting requires a Go module/)
    const diagnostics = await manager.request({ kind: 'diagnostics', ...doc })
    assert.equal(diagnostics.available, false)
    assert.equal(diagnostics.diagnosticOwnership.mode, 'syntax-only')
    assert.match(diagnostics.serviceState.capabilities.diagnostics.message, /^Diagnostics require a Go module/)
    assert.deepEqual(calls, [])
    await manager.dispose?.()
  })

  test('a Go module without gopls installed reports the missing binary', async () => {
    const projectRoot = makeProject({ 'go.mod': 'module demo\n', 'main.go': 'package main\n' })
    const manager = createManager({ available: false })
    const doc = { projectFolder: projectRoot, filePath: 'main.go', language: 'go' }
    manager.syncDocument({ event: 'open', ...doc, content: 'package main\n' })
    const formatting = await manager.request({ kind: 'formatting', ...doc })
    assert.equal(formatting.available, false)
    assert.equal(formatting.message, 'gopls was not found in this project or on PATH.')
    await manager.dispose?.()
  })
})

describe('toolchain server discovery', () => {
  const binaryName = (command) => (process.platform === 'win32' ? `${command}.exe` : command)

  test('finds rust-analyzer in the Cargo bin folder when it is not on PATH', () => {
    const cargoHome = makeProject({ [path.join('bin', binaryName('rust-analyzer'))]: '' })
    const projectRoot = makeProject({ 'Cargo.toml': '' })
    const resolution = resolveToolchainLspRuntime('rust-analyzer', projectRoot, 'src/main.rs', {
      env: { CARGO_HOME: cargoHome },
      homeDir: '',
      resolveSystemCommandFn: () => '',
    })
    assert.equal(resolution.available, true)
    assert.equal(resolution.source, 'system-installed')
    assert.equal(resolution.command, path.join(cargoHome, 'bin', binaryName('rust-analyzer')))
  })

  test('finds gopls under GOPATH, and prefers a project-local copy', () => {
    const goPath = makeProject({ [path.join('bin', binaryName('gopls'))]: '' })
    const projectRoot = makeProject({ 'go.mod': '' })
    const options = { env: { GOPATH: goPath }, homeDir: '', resolveSystemCommandFn: () => '' }
    assert.equal(resolveToolchainLspRuntime('gopls', projectRoot, 'main.go', options).command, path.join(goPath, 'bin', binaryName('gopls')))

    fs.mkdirSync(path.join(projectRoot, 'bin'))
    fs.writeFileSync(path.join(projectRoot, 'bin', binaryName('gopls')), '')
    const local = resolveToolchainLspRuntime('gopls', projectRoot, 'main.go', options)
    assert.equal(local.source, 'project-local')
    assert.equal(local.command, path.join(projectRoot, 'bin', binaryName('gopls')))
  })

  test('unknown ids and empty toolchains resolve as missing', () => {
    const none = { env: {}, homeDir: '', resolveSystemCommandFn: () => '' }
    assert.equal(resolveToolchainLspRuntime('zls', '', '', none).available, false)
    const missing = resolveToolchainLspRuntime('rust-analyzer', makeProject(), 'a.rs', none)
    assert.equal(missing.available, false)
    assert.equal(missing.reason, 'missing_provider_binary')
  })
})

describe('toolchain LSP session', () => {
  function encode(payload) {
    const body = Buffer.from(JSON.stringify(payload), 'utf8')
    return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'utf8'), body])
  }

  function fakeSpawn(opened, { publish = null } = {}) {
    return () => {
      const child = new EventEmitter()
      child.stdout = new EventEmitter()
      child.stderr = new EventEmitter()
      child.kill = () => { queueMicrotask(() => child.emit('exit', 0, null)); return true }
      child.stdin = {
        write(chunk, callback = () => {}) {
          const text = chunk.toString('utf8')
          const payload = JSON.parse(text.slice(text.indexOf('\r\n\r\n') + 4))
          if (payload.method === 'textDocument/didOpen') opened.push(payload.params.textDocument.languageId)
          const synced = payload.method === 'textDocument/didOpen' || payload.method === 'textDocument/didChange'
          const pushed = synced && publish ? publish(payload.params.textDocument) : null
          if (pushed) {
            setTimeout(() => child.stdout.emit('data', encode({
              jsonrpc: '2.0',
              method: 'textDocument/publishDiagnostics',
              params: { uri: payload.params.textDocument.uri, diagnostics: pushed },
            })), 5)
          }
          const reply = payload.method === 'initialize'
            ? { capabilities: {} }
            : payload.method === 'textDocument/formatting'
              ? [{ range: { start: { line: 0, character: 0 }, end: { line: 2, character: 0 } }, newText: 'package main\n\nfunc main() {}\n' }]
              : undefined
          queueMicrotask(() => {
            if (payload.id != null && reply !== undefined) child.stdout.emit('data', encode({ jsonrpc: '2.0', id: payload.id, result: reply }))
            callback(null)
          })
          return true
        },
      }
      queueMicrotask(() => child.emit('spawn'))
      return child
    }
  }

  test('gopls formatting edits apply, and documents open as Go', async () => {
    const root = path.join(os.tmpdir(), 'addom-go-demo')
    const opened = []
    const session = createToolchainLspProviderSession({ id: 'gopls', command: process.execPath, args: [], cwd: root }, {
      workspaceRoot: root,
      spawnProcess: fakeSpawn(opened),
    })
    const filePath = path.join(root, 'main.go')
    const result = await session.requestFormatting({
      uri: new URL(`file:///${filePath.replace(/\\/g, '/')}`).href,
      filePath: 'main.go',
      absoluteFilePath: filePath,
      content: 'package main\nfunc main(){}\n',
      version: 1,
    })
    assert.equal(result.changed, true)
    assert.equal(result.formatted, 'package main\n\nfunc main() {}\n')
    assert.deepEqual(opened, ['go'])
    await session.stop()
  })

  test('pushed diagnostics answer the latest edit; a quiet server keeps its last report, a never-reported file gives null', async () => {
    const root = path.join(os.tmpdir(), 'addom-rust-demo')
    const filePath = path.join(root, 'src', 'main.rs')
    const uri = new URL(`file:///${filePath.replace(/\\/g, '/')}`).href
    const doc = (content, version, target = filePath) => ({
      uri: target === filePath ? uri : new URL(`file:///${target.replace(/\\/g, '/')}`).href,
      filePath: path.relative(root, target),
      absoluteFilePath: target,
      content,
      version,
    })
    const error = (message) => [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 2 } }, severity: 1, message }]
    const session = createToolchainLspProviderSession({ id: 'rust-analyzer', command: process.execPath, args: [], cwd: root }, {
      workspaceRoot: root,
      diagnosticsWaitMs: 200,
      // The server reports on main.rs versions 1 and 2 only, as when an edit leaves the set unchanged.
      spawnProcess: fakeSpawn([], {
        publish: (textDocument) => (textDocument.uri === uri && textDocument.version < 3 ? error(`v${textDocument.version}`) : null),
      }),
    })
    assert.deepEqual((await session.requestDiagnostics(doc('fn main(){ x }', 1))).map((d) => d.message), ['v1'])
    assert.deepEqual((await session.requestDiagnostics(doc('fn main(){ y }', 2))).map((d) => d.message), ['v2'])
    assert.deepEqual((await session.requestDiagnostics(doc('fn main(){ y; }', 3))).map((d) => d.message), ['v2'])
    assert.equal(await session.requestDiagnostics(doc('pub fn lib() {}', 1, path.join(root, 'src', 'lib.rs'))), null)
    await session.stop()
  })

  test('only known toolchain ids get a session', () => {
    assert.equal(createToolchainLspProviderSession({ id: 'zls' }), null)
    assert.equal(toolchainLspForLanguage('RUST')?.providerId, 'rust-analyzer')
    assert.equal(toolchainLspForLanguage('python'), null)
  })

  test('normal log lines on stderr are not failures', () => {
    assert.equal(isBenignProviderFailure('rust-analyzer', '2026-11-04T10:00:00Z  INFO rust_analyzer: starting'), true)
    assert.equal(isBenignProviderFailure('gopls', '[WARN] cache miss\n[INFO] loaded'), true)
    assert.equal(isBenignProviderFailure('gopls', 'panic: runtime error'), false)
    assert.equal(isBenignProviderFailure('rust-analyzer', 'ERROR failed to load workspace'), false)
  })
})

describe('Rust and Go setup hints', () => {
  const t = (key, options = {}) => `${key}|${String(options.defaultValue || '').replace('{{providerLabel}}', options.providerLabel || '')}`

  test('missing project files map to their own translated hints', () => {
    const rust = buildLocalizedEditorCapabilityMessage({
      t,
      capabilityKey: 'formatting',
      capability: { source: 'rust-analyzer', reason: 'real_provider_missing', message: 'Formatting requires a Cargo project (Cargo.toml, rust-project.json).' },
    })
    assert.match(rust, /^editor\.diagnostics\.setupHints\.messages\.formatting\.rustProjectRequired\|/)
    const go = buildLocalizedEditorCapabilityMessage({
      t,
      capabilityKey: 'formatting',
      capability: { source: 'gopls', reason: 'real_provider_missing', message: 'Formatting requires a Go module (go.mod, go.work).' },
    })
    assert.match(go, /formatting\.goProjectRequired\|/)
  })

  test('the outline names the missing project files instead of claiming no service exists', () => {
    const outline = (message) => buildLocalizedEditorCapabilityMessage({
      t: (key, options = {}) => `${key}|${options.files || ''}`,
      capabilityKey: 'symbols',
      capability: { reason: 'real_provider_missing', message },
      context: 'outline',
    })
    assert.equal(outline('Semantic editor features require a Cargo project (Cargo.toml, rust-project.json).'),
      'editor.diagnostics.outline.messages.projectFileRequired|Cargo.toml, rust-project.json')
    assert.equal(outline('Semantic editor features require a Go module (go.mod, go.work).'),
      'editor.diagnostics.outline.messages.projectFileRequired|go.mod, go.work')
    assert.equal(outline('Semantic editor features require a real .csproj or .sln context.'),
      'editor.diagnostics.outline.messages.projectFileRequired|.csproj, .sln')
    assert.equal(outline('Unsupported languages stay syntax-only until a real provider ships.'),
      'editor.diagnostics.outline.messages.realProviderMissing|')
  })

  test('a missing server names itself', () => {
    const message = buildLocalizedEditorCapabilityMessage({
      t,
      capabilityKey: 'formatting',
      capability: { source: 'gopls', reason: 'missing_provider_binary', message: 'gopls was not found in this project or on PATH.' },
    })
    assert.match(message, /missingBinary\|gopls was not found/)
  })
})
