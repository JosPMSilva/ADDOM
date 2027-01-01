import {
  loadArtifactsPanel,
  loadAutomationsPanel,
  loadEditorPanel,
  loadMemoryPanel,
  loadSettingsPanel,
} from '../workspace-panel-loaders.mjs'

// The app's pages, switched from the title bar.
export const APP_PAGES = Object.freeze([
  { id: 'chat', label: 'Chat', icon: 'chat-circle' },
  { id: 'editor', label: 'Editor', icon: 'code' },
  { id: 'artifacts', label: 'Artifacts', icon: 'stack' },
  { id: 'automations', label: 'Automations', icon: 'clock' },
  { id: 'memory', label: 'Memory', icon: 'book-open' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
])

const PAGE_PRELOADERS = Object.freeze({
  editor: loadEditorPanel,
  artifacts: loadArtifactsPanel,
  automations: loadAutomationsPanel,
  memory: loadMemoryPanel,
  settings: loadSettingsPanel,
})

// Pointing at or focusing a page's control starts loading that page.
export function prewarmAppPage(pageId) {
  const preloader = PAGE_PRELOADERS[String(pageId || '').trim()]
  if (typeof preloader === 'function') void preloader()
}
