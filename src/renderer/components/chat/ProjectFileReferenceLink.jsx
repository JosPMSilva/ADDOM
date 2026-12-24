import React, { useEffect, useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useAppStore from '../../store/useAppStore.js'
import useEditorStore from '../../store/useEditorStore.js'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import useChatStore from '../../store/useChatStore.js'
import { writeClipboardText } from '../../utils/clipboard-write.mjs'
import { resolveProjectFileReference } from '../editor/editor-markdown-preview-utils.mjs'
import {
  isMarkdownDocumentPath,
  resolveAbsoluteEvidenceFileReference,
  resolveProjectDocumentCompanionTarget,
} from './evidence-file-navigation.mjs'
import { findProjectFileMatches } from './project-file-presence.mjs'
import PointerMenu from '../ui/PointerMenu.jsx'
import { buildFileOpenItems, isPageOnThisComputer, openAddressInAddomBrowser, runSharedFileOpenAction } from './file-open-actions.mjs'

function renderFallbackElement(tagName, { children, className, title, href }) {
  if (tagName === 'a') {
    return (
      <a href={href || '#'} className={className} title={title}>
        {children}
      </a>
    )
  }
  if (tagName === 'div') {
    return (
      <div className={className} title={title}>
        {children}
      </div>
    )
  }
  if (tagName === 'code') {
    return (
      <code className={className} title={title}>
        {children}
      </code>
    )
  }
  return (
    <span className={className} title={title}>
      {children}
    </span>
  )
}

export default function ProjectFileReferenceLink({
  reference = null,
  href = '',
  label = '',
  filePath = '',
  line = undefined,
  column = undefined,
  currentFilePath = '',
  children = null,
  className = '',
  title = undefined,
  fallbackTag = 'span',
  fallbackHref = '#',
  markAsExternalUrl = false,
  // The caller knows the file is there (a tool just read or wrote it), so no presence check runs.
  knownPresent = false,
  // Class for the plain text shown when the file is missing, so a row keeps its own look.
  missingClassName = '',
}) {
  const projectFolder = useAppStore((state) => state.projectFolder)
  const activeProjectId = useAppStore((state) => state.activeProjectId)
  const { t } = useTranslation('core')
  const [missingKey, setMissingKey] = useState('')
  const [found, setFound] = useState({ key: '', paths: [] })
  const [fileMenu, setFileMenu] = useState(null)
  const reactId = useId()
  const originId = useMemo(() => `document-origin-${reactId.replace(/[^a-z0-9_-]/gi, '')}`, [reactId])
  const resolvedReference = useMemo(
    () => (reference && typeof reference === 'object'
      ? reference
      : resolveProjectFileReference({
          href,
          label,
          filePath,
          line,
          column,
          currentFilePath,
          projectFolder,
        })),
    [reference, href, label, filePath, line, column, currentFilePath, projectFolder],
  )
  const isExternal = resolvedReference?.ok === true && resolvedReference.kind === 'external'
  const isLocalFile = resolvedReference?.ok === true && resolvedReference.kind === 'file'
  const evidenceReference = useMemo(
    () => (!isLocalFile && !isExternal ? resolveAbsoluteEvidenceFileReference(filePath || href) : null),
    [filePath, href, isExternal, isLocalFile],
  )
  // A reference to a file the project does not have (a site such as "Amazon.es", or a file an answer
  // says was never created) stays plain text.
  const localFilePath = isLocalFile ? resolvedReference.filePath : ''
  // "Missing" holds for the folder, file and folder state it was found for: after Locate moves the
  // project, or its folder comes back, the link checks again and opens once the file is there.
  const folderMissing = useWorkspaceStore((state) => Boolean(activeProjectId && state.missingProjectIds[activeProjectId]))
  const presenceKey = `${projectFolder}\n${localFilePath}\n${folderMissing}`
  const missing = !knownPresent && missingKey !== '' && missingKey === presenceKey
  useEffect(() => {
    if (knownPresent || !localFilePath || !projectFolder) return undefined
    let current = true
    void findProjectFileMatches(projectFolder, localFilePath).then(({ present, paths }) => {
      if (!current) return
      setMissingKey(present ? '' : presenceKey)
      setFound({ key: presenceKey, paths })
    })
    return () => {
      current = false
    }
  }, [knownPresent, localFilePath, presenceKey, projectFolder])

  // An answer often gives only a file's name ("index.html"): the link opens the file where it is, and
  // asks which one when the project has several.
  const matches = found.key === presenceKey ? found.paths : []
  const targetPath = matches.length === 1 ? matches[0] : localFilePath
  const openOrChoose = (link, point) => {
    if (matches.length < 2) return openLocalFile(link)
    setFileMenu({ point, choosing: true, link,
      items: matches.map((path) => ({ id: path, icon: 'file', label: path })) })
  }

  // The file's own way to open, a Markdown file in the document viewer, the rest in the editor.
  const openLocalFile = (originElement = null, path = targetPath) => {
    if (!projectFolder) return
    const documentTarget = resolveProjectDocumentCompanionTarget({
      projectId: activeProjectId,
      filePath: path,
    })
    if (documentTarget) {
      const originViewKey = originElement
        ?.closest?.('[data-companion-view-key]')
        ?.getAttribute('data-companion-view-key') || ''
      void useAppStore.getState().openDocumentCompanion?.({
        ...documentTarget,
        originSelector: `[data-document-origin-id="${originId}"]`,
        originViewKey,
      })
      return
    }
    openLocalInEditor(path)
  }
  const openLocalInEditor = (path = targetPath) => {
    const openFileAtLocation = useEditorStore.getState().openFileAtLocation
    if (!projectFolder || typeof openFileAtLocation !== 'function') return
    // Switch to the editor only once the file has opened; a name that is not a project file stays plain text.
    void openFileAtLocation(
      projectFolder,
      path,
      resolvedReference.line,
      resolvedReference.column,
      { source: 'chat_project_reference', discardIfMissing: true },
    ).then((result) => {
      if (result?.missing) setMissingKey(presenceKey)
      else useAppStore.getState().setActivePanel?.('editor')
    })
  }
  // A project file gets the same menu as its Changes row; a file outside the project only shows its folder.
  const openFileMenu = (event, items) => {
    event.preventDefault()
    setFileMenu({ point: { x: event.clientX, y: event.clientY }, items, link: event.currentTarget })
  }
  const localMenuItems = () => buildFileOpenItems({
    filePath: targetPath,
    t,
    document: Boolean(resolveProjectDocumentCompanionTarget({ projectId: activeProjectId, filePath: targetPath })),
  })
  const folderOnlyItems = [{
    id: 'folder',
    icon: 'folder-open',
    label: t('chat.attachments.actions.showInFolder', { defaultValue: 'Show in folder' }),
  }]
  const runMenuItem = (id, menu) => {
    if (menu.directoryPath) {
      if (id === 'folder') void window?.addom?.shell?.openPath?.(menu.directoryPath)
      return
    }
    if (menu.choosing) return openLocalFile(menu.link, id)
    const local = targetPath
    if (id === 'document') openLocalFile(menu.link)
    else if (id === 'editor') openLocalInEditor()
    else if (id === 'copy') void writeClipboardText(local)
    else runSharedFileOpenAction(id, { projectFolder, filePath: local, threadId: useChatStore.getState().activeThreadId })
  }
  // A sibling of the link: React events from a portal bubble to its parent, and a click here must not open the file.
  const fileMenuElement = (
    <PointerMenu
      menu={fileMenu}
      items={fileMenu?.items || []}
      label={t('chat.fileChanges.actions.menuTitle', { defaultValue: 'File actions' })}
      dataUi="file-reference-menu"
      maxHeight={320}
      onClose={(restoreFocus) => {
        if (restoreFocus) fileMenu?.link?.focus?.()
        setFileMenu(null)
      }}
      onSelect={(id) => {
        const menu = fileMenu
        setFileMenu(null)
        if (menu) runMenuItem(id, menu)
      }}
    />
  )

  if (isExternal) {
    return (
      <a
        href={resolvedReference.href}
        className={className}
        target="_blank"
        rel="noreferrer"
        title={title}
        data-chat-markdown-url={markAsExternalUrl ? 'true' : undefined}
        // A page served here opens in ADDOM's browser, as from the terminal; with Ctrl or Cmd, in the user's own.
        onClick={(event) => {
          const threadId = useChatStore.getState().activeThreadId
          if (!threadId || event.ctrlKey || event.metaKey || !isPageOnThisComputer(resolvedReference.href)) return
          event.preventDefault()
          openAddressInAddomBrowser(threadId, resolvedReference.href)
        }}
      >
        {children}
      </a>
    )
  }

  if (isLocalFile && missing) {
    return renderFallbackElement(fallbackTag === 'a' ? 'span' : fallbackTag, {
      children,
      className: missingClassName,
      title: t('chat.fileReference.notInProject', { defaultValue: 'No file with this name in this project' }),
    })
  }

  if (isLocalFile) {
    return (
      <>
      <a
        href="#"
        className={className}
        title={title}
        data-chat-file-reference="true"
        data-document-origin-id={originId}
        onClick={(event) => {
          event.preventDefault()
          // From the keyboard there is no pointer; the list opens under the link.
          const box = event.currentTarget.getBoundingClientRect()
          openOrChoose(event.currentTarget, event.detail ? { x: event.clientX, y: event.clientY } : { x: box.left, y: box.bottom })
        }}
        onContextMenu={(event) => {
          if (matches.length < 2) return openFileMenu(event, localMenuItems())
          event.preventDefault()
          openOrChoose(event.currentTarget, { x: event.clientX, y: event.clientY })
        }}
      >
        {children}
      </a>
      {fileMenuElement}
      </>
    )
  }

  if (evidenceReference?.ok === true) {
    return (
      <>
      <a
        href="#"
        className={className}
        title={title}
        data-evidence-file-reference="true"
        data-document-origin-id={originId}
        onClick={(event) => {
          event.preventDefault()
          if (isMarkdownDocumentPath(evidenceReference.filePath)) {
            const originViewKey = event.currentTarget
              .closest('[data-companion-view-key]')
              ?.getAttribute('data-companion-view-key') || ''
            void useAppStore.getState().openDocumentCompanion?.({
              evidenceFilePath: evidenceReference.absolutePath,
              originSelector: `[data-document-origin-id="${originId}"]`,
              originViewKey,
            })
            return
          }
          useAppStore.getState().setActivePanel?.('editor')
          void useEditorStore.getState().openEvidenceFileAtLocation?.(
            evidenceReference.absolutePath,
            evidenceReference.line,
            evidenceReference.column,
          )
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          setFileMenu({ point: { x: event.clientX, y: event.clientY }, items: folderOnlyItems, directoryPath: evidenceReference.directoryPath, link: event.currentTarget })
        }}
      >
        {children}
      </a>
      {fileMenuElement}
      </>
    )
  }

  return renderFallbackElement(fallbackTag, {
    children,
    className,
    title,
    href: fallbackHref,
  })
}
