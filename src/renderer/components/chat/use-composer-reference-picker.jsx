import React from 'react'
import { composerDraftLimitMessage } from './composer-draft-limit-message.mjs'
import { MAX_INLINE_TEXT_BYTES } from '../../../common/attachments/plain-text-attachment-policy.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { resolveRegistryModel } from '../../../common/api-clients/model-registry.mjs'
import { requestAppConfirm } from '../../store/useAppStore.js'
import Icon from '../ui/Icon.jsx'
import {
  COMPOSER_MENU_GROUP_LABEL,
  COMPOSER_MENU_LABEL,
  COMPOSER_MENU_LIST,
  COMPOSER_MENU_PANEL,
  COMPOSER_MENU_ROW,
  COMPOSER_MENU_WRAPPER,
  composerMenuOptionClass,
} from './composer-menu-styles.mjs'
import { useComposerMenuPlacement } from './use-composer-menu-placement.mjs'
import FileTypeIcon, { FolderTypeIcon } from '../editor/FileTypeIcon.jsx'
import {
  attachComposerProjectFile,
  composerDraftSizeWarning,
  insertComposerReference,
  resolveComposerReferenceQuery,
} from './composer-reference-utils.mjs'

export function useComposerReferencePicker({
  text,
  selection,
  hasFocus,
  disabled,
  roles,
  projectFolder,
  onAttachFiles,
  attachDisabled,
  selectedProvider,
  selectedModel,
  referenceScopeKey,
  onChange,
  onAddRole,
  focusInput,
}) {
  const { t, locale } = useRendererTranslation(['core'])
  const [files, setFiles] = React.useState({ query: '', entries: [] })
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [index, setIndex] = React.useState(0)
  const [dismissed, setDismissed] = React.useState('')
  const latestInput = React.useRef({ text, projectFolder, referenceScopeKey })
  latestInput.current = { text, projectFolder, referenceScopeKey }
  const scope = React.useRef({ projectFolder, referenceScopeKey, selectedProvider, selectedModel, version: 0, draftVersion: 0 })
  if (
    scope.current.projectFolder !== projectFolder ||
    scope.current.referenceScopeKey !== referenceScopeKey ||
    scope.current.selectedProvider !== selectedProvider ||
    scope.current.selectedModel !== selectedModel
  ) {
    scope.current = {
      projectFolder,
      referenceScopeKey,
      selectedProvider,
      selectedModel,
      version: scope.current.version + 1,
      draftVersion: scope.current.draftVersion + Number(scope.current.projectFolder !== projectFolder || scope.current.referenceScopeKey !== referenceScopeKey),
    }
  }
  React.useEffect(
    () => () => {
      scope.current.version += 1
      scope.current.draftVersion += 1
    },
    [],
  )
  const query = resolveComposerReferenceQuery(text, selection.start, selection.end)
  const token = query ? `${query.start}:${query.query}` : ''
  const open = hasFocus && !disabled && !!query && token !== dismissed
  React.useEffect(() => {
    if (!open || !projectFolder) {
      setFiles({ query: '', entries: [] })
      return undefined
    }
    let current = true
    const timeout = setTimeout(() => {
      const suggest = window.addom?.file?.suggestReferences
      if (typeof suggest !== 'function') return
      suggest(projectFolder, query.query)
        .then((result) => {
          if (current) {
            setFiles({ query: query.query, entries: result?.ok ? result.entries || [] : [] })
            setIndex(0)
          }
        })
        .catch(() => {
          if (current) setFiles({ query: query.query, entries: [] })
        })
    }, 120)
    return () => {
      current = false
      clearTimeout(timeout)
    }
  }, [open, projectFolder, query?.query, referenceScopeKey])
  React.useEffect(() => {
    setError('')
    setDismissed('')
  }, [text, projectFolder, referenceScopeKey])
  const roleItems = (roles || [])
    .filter(
      (role) =>
        role.available !== false &&
        String(role.name || '')
          .toLowerCase()
          .includes(String(query?.query || '').toLowerCase()),
    )
    .map((role) => ({ kind: 'role', label: role.name, role }))
  const matchedEntries = files.query === query?.query ? files.entries : []
  // Agents first, so a large project's files never bury them; files and folders come ranked from main.
  const items = [
    ...roleItems,
    ...matchedEntries.map((entry) => ({ kind: 'file', label: entry.path, directory: entry.kind === 'directory' })),
  ]
  const activeIndex = Math.min(index, Math.max(0, items.length - 1))
  const menuPlacement = useComposerMenuPlacement(open)
  // Arrow keys move the active option; keep it inside the list's scroll area, as the slash menu does.
  React.useEffect(() => {
    if (!open) return
    document.getElementById(`chat-composer-reference-${activeIndex}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [open, activeIndex, items.length])
  const select = async (item) => {
    if (!query || busy) return
    if (item.kind === 'role') {
      onAddRole(item.role, text.slice(0, query.start) + text.slice(query.end))
      focusInput()
      return
    }
    // A folder opens in place: "@src/" lists what is inside it.
    if (item.directory) {
      const mention = `@${item.label}`
      onChange(text.slice(0, query.start) + mention + text.slice(query.end), query.start + mention.length)
      return
    }
    if (attachDisabled || !onAttachFiles) {
      setError(
        t('core:composerReferences.attachUnavailable', {
          defaultValue: 'File attachments are unavailable for the selected model.',
        }),
      )
      return
    }
    setBusy(true)
    const originVersion = scope.current.version
    const originDraftVersion = scope.current.draftVersion
    const isCurrent = () => scope.current.version === originVersion && latestInput.current.text === text
    const isCompletionCurrent = () => scope.current.draftVersion === originDraftVersion && latestInput.current.text === text
    try {
      const route = resolveRegistryModel(selectedProvider, selectedModel)
      const rows = await attachComposerProjectFile({
        api: window.addom.file,
        projectFolder,
        filePath: item.label,
        onAttachFiles,
        isCurrent,
        isCompletionCurrent,
        confirmSensitiveFile: (filePath) =>
          requestAppConfirm({
            tone: 'warning',
            title: t('core:composerReferences.sensitiveFileTitle', {
              defaultValue: 'Attach a potentially sensitive file?',
            }),
            message: t('core:composerReferences.sensitiveFileDescription', {
              defaultValue:
                '{{filePath}} may contain secrets or private configuration. If you send this message, its full contents will be sent to {{model}} through {{provider}}. Attach it only if you intend to share those contents.',
              filePath,
              model: route?.model?.label || selectedModel,
              provider: route?.providerName || selectedProvider,
            }),
            confirmLabel: t('core:composerReferences.sensitiveFileConfirm', { defaultValue: 'Attach file' }),
            cancelLabel: t('core:common.cancel'),
          }),
      })
      if (rows.length && isCompletionCurrent()) {
        const next = insertComposerReference(text, query, item.label)
        onChange(next.text, next.caret)
      }
    } catch {
      if (!isCurrent()) return
      setError(
        t('core:composerReferences.attachError', {
          defaultValue: 'Could not attach this file. Your draft was preserved.',
        }),
      )
    } finally {
      setBusy(false)
    }
  }
  const onKeyDown = (event) => {
    if (!open) return false
    if (event.key === 'Escape') {
      event.preventDefault()
      setDismissed(token)
      return true
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setIndex((previous) => Math.max(0, Math.min(items.length - 1, previous + (event.key === 'ArrowDown' ? 1 : -1))))
      return true
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      if (items.length) void select(items[activeIndex])
      return true
    }
    return false
  }
  const windowTokens = resolveRegistryModel(selectedProvider, selectedModel)?.model?.contextWindowTokens || 0
  const warning = composerDraftSizeWarning(text, windowTokens)
  const attachDraft = async () => {
    if (busy || attachDisabled || !onAttachFiles || !warning.canAttachText) return
    setBusy(true)
    try {
      const rows = await onAttachFiles([new File([text], 'draft.txt', { type: 'text/plain' })])
      if (!Array.isArray(rows) || !rows.length) throw new Error('file_attach_failed')
      if (
        latestInput.current.text === text &&
        latestInput.current.projectFolder === projectFolder &&
        latestInput.current.referenceScopeKey === referenceScopeKey
      ) {
        onChange('')
        focusInput()
      }
    } catch {
      setError(
        t('core:composerReferences.attachError', {
          defaultValue: 'Could not attach this file. Your draft was preserved.',
        }),
      )
    } finally {
      setBusy(false)
    }
  }
  return {
    open,
    onKeyDown,
    listId: 'chat-composer-reference-list',
    activeId: items.length ? `chat-composer-reference-${activeIndex}` : undefined,
    content: (
      <>
        {open && (
          <div ref={menuPlacement.ref} className={COMPOSER_MENU_WRAPPER} style={menuPlacement.style} data-ui="composer-reference-picker">
            <div className={COMPOSER_MENU_PANEL}>
            <div
              role="listbox"
              id="chat-composer-reference-list"
              aria-label={t('core:composerReferences.picker', { defaultValue: 'Project files and agent roles' })}
              className={COMPOSER_MENU_LIST}
            >
              {['role', 'file'].filter((kind) => items.some((item) => item.kind === kind)).map((kind) => (
                <div
                  key={kind}
                  role="group"
                  className="flex flex-col gap-0.5"
                  aria-label={t(`core:composerReferences.${kind === 'file' ? 'files' : 'roles'}`, {
                    defaultValue: kind === 'file' ? 'Project files' : 'Agent roles',
                  })}
                >
                  <p className={COMPOSER_MENU_GROUP_LABEL}>
                    {t(`core:composerReferences.${kind === 'file' ? 'files' : 'roles'}`, {
                      defaultValue: kind === 'file' ? 'Project files' : 'Agent roles',
                    })}
                  </p>
                  {items.map((item, itemIndex) =>
                    item.kind !== kind ? null : (
                      <button
                        key={`${kind}:${item.label}`}
                        type="button"
                        role="option"
                        // The composer keeps focus and points at the active option; options are not Tab stops.
                        tabIndex={-1}
                        aria-selected={itemIndex === activeIndex}
                        id={`chat-composer-reference-${itemIndex}`}
                        disabled={busy}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setIndex(itemIndex)}
                        onClick={() => void select(item)}
                        className={composerMenuOptionClass(itemIndex === activeIndex)}
                      >
                        <span className={COMPOSER_MENU_ROW}>
                          {/* Icons are decorative; the option's name stays the path or role name. */}
                          {item.kind === 'role'
                            ? <Icon name="user-circle" size={14} className="shrink-0 text-text-muted" />
                            : item.directory
                              ? <FolderTypeIcon folderName={item.label.replace(/\/$/, '').split('/').pop()} />
                              : <FileTypeIcon fileName={item.label.split('/').pop()} />}
                          <span className={COMPOSER_MENU_LABEL}>{item.label}</span>
                        </span>
                      </button>
                    ),
                  )}
                </div>
              ))}
              {!items.length && (
                <p className="px-2 py-1 text-xs text-text-muted">
                  {t('core:composerReferences.noMatches', { defaultValue: 'No matching files or roles.' })}
                </p>
              )}
            </div>
            </div>
          </div>
        )}
        {warning.visible && (
          <div
            role="status"
            className="mb-1 rounded border border-warning-border px-2 py-1 text-xs text-text-secondary"
            data-ui="composer-large-draft-warning"
          >
            {warning.blocked ? composerDraftLimitMessage(warning, t, locale) : t('core:composerReferences.largeDraft', {
              defaultValue:
                'Large draft: approximately {{tokens}} tokens. This may use a substantial share of the context window.',
              tokens: new Intl.NumberFormat(locale).format(warning.estimatedTokens),
            })}
            {' '}{t('core:composerReferences.textAttachmentLimit', { limit: MAX_INLINE_TEXT_BYTES / 1024 })}
            {!attachDisabled && onAttachFiles && warning.canAttachText && (
              <button
                type="button"
                disabled={busy || disabled}
                onClick={() => void attachDraft()}
                className="ml-2 text-accent-soft underline"
              >
                {t('core:composerReferences.attachDraft', { defaultValue: 'Attach draft as a file' })}
              </button>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="mb-1 text-xs text-danger-soft">
            {error}
          </p>
        )}
      </>
    ),
  }
}
