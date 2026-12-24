import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useRendererTranslation } from '../../../i18n/use-renderer-translation.mjs'
import AttachmentActionsMenu from '../AttachmentActionsMenu.jsx'
import { AttachmentOpenConfirmDialog } from '../MessageBubbleUserAttachments.jsx'
import useAttachmentActions from '../use-attachment-actions.js'
import Icon from '../../ui/Icon.jsx'
import GeneratedArtifactImage from './GeneratedArtifactImage.jsx'
import GeneratedImageViewer from './GeneratedImageViewer.jsx'
import { isPdfArtifact, isVideoArtifact, resolveGalleryImages } from './generated-artifact-image.mjs'
import { TurnImageGalleryContext } from './turn-image-gallery-context.mjs'
import { turnImageRows } from './turn-image-layout.mjs'

function artifactLabel(artifact = {}) {
  return String(artifact?.caption || artifact?.fileName || artifact?.relativePath || '').trim()
}

export function TurnImageGalleryProvider({ artifacts = [], inlineAttachmentIds = null, messageId = '', children = null }) {
  const images = useMemo(() => resolveGalleryImages(artifacts, inlineAttachmentIds).map((artifact) => ({
    attachmentId: artifact.attachmentId,
    src: artifact.previewUrl,
    label: artifactLabel(artifact),
  })), [artifacts, inlineAttachmentIds])
  const [openIndex, setOpenIndex] = useState(-1)
  useEffect(() => setOpenIndex(-1), [messageId])
  const open = useCallback((attachmentId = '') => {
    const index = images.findIndex((image) => image.attachmentId === attachmentId)
    if (index < 0) return false
    setOpenIndex(index)
    return true
  }, [images])
  const value = useMemo(() => ({ open, size: images.length }), [images.length, open])
  return (
    <TurnImageGalleryContext.Provider value={value}>
      {children}
      {openIndex >= 0 ? (
        <GeneratedImageViewer
          images={images}
          index={openIndex}
          onIndexChange={setOpenIndex}
          onClose={() => setOpenIndex(-1)}
        />
      ) : null}
    </TurnImageGalleryContext.Provider>
  )
}

function TurnMediaCard({ artifact = null, messageId = '', threadId = '' }) {
  const { t } = useRendererTranslation(['core'])
  const [error, setError] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const actions = useAttachmentActions({ messageId, threadId, onError: setError })
  const fileName = String(artifact?.fileName || artifact?.relativePath || 'document.pdf').trim()
  const video = isVideoArtifact(artifact)
  const descriptor = useMemo(() => ({
    attachmentId: String(artifact?.attachmentId || '').trim(),
    kind: 'file',
    mediaType: artifact?.mediaType || 'application/pdf',
    fileName,
  }), [artifact, fileName])
  const openContextMenu = (event, point) => {
    event.preventDefault()
    setError('')
    actions.openMenu(descriptor, event.currentTarget, point)
  }
  const openNow = async () => {
    setConfirmOpen(false)
    setError('')
    const failed = t('core:chat.attachments.errors.cachedOpenFailed', { defaultValue: 'Unable to open cached attachment file.' })
    try {
      const result = await window?.addom?.attachments?.open?.(descriptor.attachmentId, { threadId })
      if (!result?.ok) setError(failed)
    } catch {
      setError(failed)
    }
  }
  const openLabel = t('core:chat.attachments.image.open', { defaultValue: 'Open {{label}}', label: fileName })
  return (
    <div className={`flex flex-col ${video ? 'w-full max-w-[40rem]' : 'max-w-[16rem]'}`}>
      {video ? (
        <video
          controls preload="metadata" src={artifact.previewUrl} aria-label={artifactLabel(artifact)}
          className="max-h-[28rem] w-full rounded-md bg-surface-panel"
          data-chat-render="assistant-turn-video"
          onContextMenu={(event) => openContextMenu(event, { x: event.clientX, y: event.clientY })}
        />
      ) : null}
      <button
        type="button"
        // A PDF asks first; a video opens straight in the system's player, as its icon says.
        onClick={() => { if (video) void openNow(); else setConfirmOpen(true) }}
        onContextMenu={(event) => openContextMenu(event, { x: event.clientX, y: event.clientY })}
        onKeyDown={(event) => {
          if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
          const rect = event.currentTarget.getBoundingClientRect()
          openContextMenu(event, { x: rect.left + 12, y: rect.top + 12 })
        }}
        className={video
          ? 'mt-1 flex max-w-full cursor-pointer items-center gap-2 self-start rounded-md px-2 py-1 text-left outline-none transition-colors hover:bg-text-primary/[0.07] focus-visible:ring-1 focus-visible:ring-accent'
          : 'flex h-[6.5rem] w-[12rem] flex-col justify-between rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-left transition-colors hover:border-border-hover focus:outline-none focus:ring-1 focus:ring-accent'}
        data-chat-render={video ? 'assistant-turn-video-open' : 'assistant-turn-pdf'}
        data-attachment-id={descriptor.attachmentId || undefined}
        title={video ? t('core:chat.attachments.file.openInPlayer', { defaultValue: 'Open in your video player' }) : artifact?.relativePath || fileName}
        aria-label={openLabel}
        aria-haspopup={video ? undefined : 'dialog'}
      >
        <span className="text-text-secondary">
          <Icon name={video ? 'arrow-square-out' : 'file-pdf'} size={video ? 14 : 22} />
        </span>
        <span className="line-clamp-2 break-all text-xs text-text-primary">{fileName}</span>
        {!video && <span className="text-[11px] text-accent-soft">
          {t('core:chat.attachments.file.clickOpenViewer', { defaultValue: 'Click to open in viewer' })}
        </span>}
      </button>
      {error ? <span className="mt-1 text-xs text-danger-soft">{error}</span> : null}
      <AttachmentOpenConfirmDialog
        attachmentOpenConfirm={confirmOpen ? { fileName } : null}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => { void openNow() }}
      />
      <AttachmentActionsMenu
        applications={actions.applications}
        applicationsLoading={actions.applicationsLoading}
        busy={actions.busy}
        menu={actions.menu}
        onClose={actions.closeMenu}
        onLoadOpenWith={actions.loadOpenWith}
        onRunAction={actions.runAction}
      />
    </div>
  )
}

/** The row that sets the grid's shared height: the widest shape for the answer's width. */
function fullestRow(rows = []) {
  return rows.reduce((best, row) => (row.ratio > best.ratio ? row : best), rows[0])
}

function TurnFileFigure({ artifact, className = '', style = undefined, children = null }) {
  return (
    <figure className={`m-0 flex flex-col gap-1 ${className}`} style={style} data-turn-file-source={artifact.source || 'generated'}>
      {children}
      {artifact.caption ? (
        <figcaption className="line-clamp-2 text-[11px] text-text-tertiary" title={artifact.caption}>{artifact.caption}</figcaption>
      ) : null}
    </figure>
  )
}

/** Rows share one height: the fullest row fits the answer width, the others match its height. */
function TurnImageGrid({ images, aspects, widthRem, onGrid, children }) {
  const rows = turnImageRows(images, aspects, widthRem)
  const fit = fullestRow(rows)
  return (
    <div
      ref={onGrid}
      className="turn-image-grid"
      data-turn-image-columns={Math.max(...rows.map((row) => row.tiles.length))}
      style={{ '--turn-image-fit-ratio': fit.ratio, '--turn-image-fit-count': fit.tiles.length }}
    >
      {rows.map(children)}
    </div>
  )
}

/** The media a turn produced, showed or named that its answer does not show inline. */
export function TurnFileStrip({ artifacts = [], inlineAttachmentIds = null, messageId = '', threadId = '' }) {
  const { t } = useRendererTranslation(['core'])
  const [aspects, setAspects] = useState({})
  const [grid, setGrid] = useState(null)
  const [gridRem, setGridRem] = useState(0)
  useEffect(() => {
    if (!grid || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(([entry]) => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      setGridRem(Math.floor(entry.contentRect.width / rem * 4) / 4)
    })
    observer.observe(grid)
    return () => observer.disconnect()
  }, [grid])
  const items = (Array.isArray(artifacts) ? artifacts : [])
    .filter((artifact) => artifact?.attachmentId && !inlineAttachmentIds?.has?.(artifact.attachmentId))
    .filter((artifact) => !isVideoArtifact(artifact) || String(artifact.previewUrl || '').startsWith('addom-attachment://attachment/'))
  if (items.length === 0) return null
  const images = items.filter((artifact) => !isPdfArtifact(artifact) && !isVideoArtifact(artifact))
  const files = items.filter((artifact) => isPdfArtifact(artifact) || isVideoArtifact(artifact))
  return (
    <div
      className="mt-3 flex flex-col gap-3"
      role="group"
      aria-label={t('core:chat.attachments.turnFiles.label', { defaultValue: 'Files from this turn' })}
      data-chat-render="assistant-turn-files"
    >
      {images.length === 1 ? (
        <TurnFileFigure artifact={images[0]} className="w-fit max-w-full">
          <GeneratedArtifactImage artifact={images[0]} messageId={messageId} threadId={threadId} variant="single" />
        </TurnFileFigure>
      ) : null}
      {images.length > 1 ? (
        <TurnImageGrid images={images} aspects={aspects} widthRem={gridRem} onGrid={setGrid}>
          {(row) => (
            <div
              key={row.tiles[0].artifact.attachmentId}
              className="turn-image-row"
              style={{ '--turn-image-row-ratio': row.ratio, '--turn-image-row-count': row.tiles.length }}
            >
              {row.tiles.map(({ artifact, aspect }) => (
                <TurnFileFigure key={artifact.attachmentId} artifact={artifact} className="turn-image-tile" style={{ '--turn-image-aspect': aspect }}>
                  <GeneratedArtifactImage
                    artifact={artifact} messageId={messageId} threadId={threadId} variant="tile" tileAspect={aspect}
                    onAspect={(value) => setAspects((current) => (current[artifact.attachmentId] === value ? current : { ...current, [artifact.attachmentId]: value }))}
                  />
                </TurnFileFigure>
              ))}
            </div>
          )}
        </TurnImageGrid>
      ) : null}
      {files.length > 0 ? (
        <div className="flex flex-wrap items-start gap-2">
          {files.map((artifact) => (
            <TurnFileFigure key={artifact.attachmentId} artifact={artifact} className={isVideoArtifact(artifact) ? 'w-full min-w-0' : 'w-min'}>
              <TurnMediaCard artifact={artifact} messageId={messageId} threadId={threadId} />
            </TurnFileFigure>
          ))}
        </div>
      ) : null}
    </div>
  )
}
