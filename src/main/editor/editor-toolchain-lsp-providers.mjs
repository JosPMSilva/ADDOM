// Rust (rust-analyzer) and Go (gopls): language servers that come with their toolchains.
// Both need a project marker to work, and both use the shared LSP session.
import { createLspProviderSession } from './editor-lsp-provider-session.mjs'

export const TOOLCHAIN_LSP_LANGUAGES = Object.freeze([
  Object.freeze({
    providerId: 'rust-analyzer',
    languageId: 'rust',
    projectMarkers: Object.freeze(['Cargo.toml', 'rust-project.json']),
    projectLabel: 'a Cargo project',
  }),
  Object.freeze({
    providerId: 'gopls',
    languageId: 'go',
    projectMarkers: Object.freeze(['go.mod', 'go.work']),
    projectLabel: 'a Go module',
  }),
])

export const TOOLCHAIN_LSP_PROVIDER_IDS = Object.freeze(TOOLCHAIN_LSP_LANGUAGES.map((entry) => entry.providerId))

export function toolchainLspForLanguage(language = '') {
  const id = String(language || '').trim().toLowerCase()
  return TOOLCHAIN_LSP_LANGUAGES.find((entry) => entry.languageId === id) || null
}

export function toolchainLspForProvider(providerId = '') {
  const id = String(providerId || '').trim()
  return TOOLCHAIN_LSP_LANGUAGES.find((entry) => entry.providerId === id) || null
}

export function createToolchainProjectContextMessage(entry = null, featureLabel = 'Semantic editor features') {
  if (!entry) return ''
  const verb = featureLabel.endsWith('s') ? 'require' : 'requires'
  return `${featureLabel} ${verb} ${entry.projectLabel} (${entry.projectMarkers.join(', ')}).`
}

export function createToolchainLspProviderSession(resolution = {}, {
  workspaceRoot = '',
  onFailure = null,
  spawnProcess,
  diagnosticsWaitMs,
} = {}) {
  const entry = toolchainLspForProvider(resolution?.id)
  if (!entry) return null
  return createLspProviderSession(resolution, {
    providerLabel: entry.providerId,
    workspaceRoot,
    onFailure,
    spawnProcess,
    diagnosticsWaitMs,
    getLanguageId() {
      return entry.languageId
    },
  })
}
