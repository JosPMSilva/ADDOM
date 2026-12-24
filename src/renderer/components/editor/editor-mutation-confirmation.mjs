export function buildEditorMutationConfirmation(t, { action, filePath, newPath, dirty }) {
  const key = action === 'delete' ? 'confirmPermanentDelete' : 'confirmRename'
  return [
    t(`core:editorBrowser.${key}`, { filePath, newPath }),
    dirty ? t('core:editorBrowser.unsavedWarning') : '',
  ].filter(Boolean).join('\n')
}
