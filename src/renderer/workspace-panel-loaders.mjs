export const loadEditorPanel = () => import('./components/EditorPanel.jsx')
export const loadSourceControlPanel = () => import('./components/SourceControlPanel.jsx')
export const loadArtifactsPanel = () => import('./components/ArtifactsPanel.jsx')
export const loadAutomationsPanel = () => import('./components/AutomationsPanel.jsx')
export const loadMemoryPanel = () => import('./components/MemoryPanel.jsx')
export const loadSettingsPanel = () => import('./components/SettingsPanel.jsx')

let resolvedSourceControlPanel = null
let sourceControlPanelLoadPromise = null

export function preloadSourceControlPanel() {
  if (resolvedSourceControlPanel) return Promise.resolve(resolvedSourceControlPanel)
  if (!sourceControlPanelLoadPromise) {
    sourceControlPanelLoadPromise = loadSourceControlPanel()
      .then((mod) => {
        resolvedSourceControlPanel = mod?.default || null
        return resolvedSourceControlPanel
      })
      .catch((error) => {
        sourceControlPanelLoadPromise = null
        throw error
      })
  }
  return sourceControlPanelLoadPromise
}

export function getLoadedSourceControlPanel() {
  return resolvedSourceControlPanel
}

export function getPanelLabels(t) {
  return Object.freeze({
    chat: t('core:app.panelLabels.chat', { defaultValue: 'Chat panel' }),
    editor: t('core:app.panelLabels.editor', { defaultValue: 'Editor panel' }),
    git: t('core:app.panelLabels.sourceControl', { defaultValue: 'Git details' }),
    artifacts: t('core:app.panelLabels.artifacts', { defaultValue: 'Artifacts panel' }),
    automations: t('core:automations.title'),
    memory: t('core:app.panelLabels.memory', { defaultValue: 'Memory panel' }),
    settings: t('core:app.panelLabels.settings', { defaultValue: 'Settings panel' }),
    projectEntry: t('core:app.panelLabels.projectEntry', { defaultValue: 'Project entry' }),
    agents: t('core:app.panelLabels.agents', { defaultValue: 'Agents panel' }),
  })
}
