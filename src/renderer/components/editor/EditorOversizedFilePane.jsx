import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import ActionButton from '../ui/ActionButton.jsx'
import FileTypeIcon from './FileTypeIcon.jsx'
import { fileBaseName } from '../../../common/editor/file-languages.mjs'

// Read-only placeholder for files the editor will not load as editable text: too large, or binary and
// non-UTF-8 bytes that a text buffer would replace on save. `message` replaces the default explanation,
// and `showActions` drops the buttons when there is no file left to open.
export default function EditorOversizedFilePane({ projectFolder, filePath, reason = 'file_too_large', message = '', showActions = true }) {
  const { t } = useRendererTranslation(['core'])
  const [error, setError] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const open = async () => {
    setBusy(true)
    try {
      const result = await window.addom?.file?.openExternal?.(projectFolder, filePath)
      setError(result?.ok !== true)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  // Keeps "UTF-8" whole when the sentence wraps.
  const unbroken = (value) => String(value).replaceAll('UTF-8', 'UTF\u20118')
  const reveal = () => { void window.addom?.file?.revealEntry?.(projectFolder, filePath) }
  return (
    <div className="flex flex-1 items-center justify-center bg-surface p-4">
      <div className="max-w-md space-y-3 text-sm text-text-secondary" data-ui={reason === 'file_not_text' ? 'editor-not-text-file' : 'editor-oversized-file'}>
        <div className="flex min-w-0 items-center gap-2.5">
          <FileTypeIcon fileName={filePath} size={28} />
          <span className="min-w-0 truncate text-sm font-medium text-text-primary">{fileBaseName(filePath)}</span>
        </div>
        <p>
          {message
            || (reason === 'file_not_text'
            ? unbroken(t('core:composerReferences.editorNotText', {
              defaultValue: 'This file is binary or not valid UTF-8 text, so the editor won’t open it for editing. Open it in your system application, or convert it to UTF-8 if it is text in another encoding.',
            }))
            : t('core:composerReferences.editorTooLarge', {
              defaultValue: 'This file exceeds the editor’s 2 MB limit. Open it in your system application.',
            }))}
        </p>
        <p className="break-all text-xs text-text-tertiary">{filePath}</p>
        {showActions && (
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton size="md" onClick={() => void open()} disabled={busy}>
              {t('core:composerReferences.openExternal', { defaultValue: 'Open in system application' })}
            </ActionButton>
            <ActionButton size="md" variant="ghost" onClick={reveal}>
              {t('core:editorBrowser.revealInExplorer', { defaultValue: 'Show in File Explorer' })}
            </ActionButton>
          </div>
        )}
        {error && (
          <p role="alert" className="text-danger-soft">
            {t('core:composerReferences.externalOpenError', {
              defaultValue: 'Could not open this file. Only text documents, images, PDFs, audio and video can open in a system application.',
            })}
          </p>
        )}
      </div>
    </div>
  )
}
