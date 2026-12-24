// The composer shows one status at a time: the problem that blocks a send first, then hints.
// A problem hides what follows from it: with no provider connected, a missing model or unverified
// tool support says nothing new. A missing project folder replaces the composer with its own card,
// so no status shows above it.
export function resolveComposerStatus({
  folderMissing = false,
  providersLoaded = true,
  configuredProvidersCount = 0,
  hasConversation = false,
  selectedProvider = '',
  activeThreadId = '',
  selectedModelMissing = false,
  modelToolWarning = '',
  imagesDisabled = false,
} = {}) {
  // Until the providers are read, nothing can be said about them or the model.
  if (folderMissing || !providersLoaded) return null
  // An empty thread already offers this action in its empty state.
  if (configuredProvidersCount === 0) return hasConversation ? { id: 'connectProvider', level: 'blocker' } : null
  if (!selectedProvider) return { id: 'selectProvider', level: 'blocker' }
  if (!activeThreadId) return { id: 'selectThread', level: 'blocker' }
  if (selectedModelMissing) return { id: 'selectedModelMissing', level: 'blocker' }
  if (modelToolWarning) return { id: modelToolWarning, level: 'hint' }
  if (imagesDisabled) return { id: 'imagesDisabled', level: 'hint' }
  return null
}
