import React, { useEffect, useState } from 'react'
import Icon from '../ui/Icon.jsx'
import IconButton from '../ui/IconButton.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useImageViewerZoom } from '../chat/final-document/use-image-viewer-zoom.mjs'
import { useFramedImage } from '../chat/final-document/image-viewer-transparency.mjs'
import { IMAGE_ZOOM_STEP, MAX_IMAGE_ZOOM, MIN_IMAGE_ZOOM } from '../chat/final-document/image-viewer-zoom.mjs'
import EditorOversizedFilePane from './EditorOversizedFilePane.jsx'
import { formatPreviewFileSize, previewFormatLabel } from './editor-pane-helpers.mjs'

// The usual checkerboard behind transparent pixels.
const TRANSPARENCY_BACKDROP = Object.freeze({
  backgroundImage: 'conic-gradient(#cfcfcf 25%, #ffffff 0 50%, #cfcfcf 0 75%, #ffffff 0)',
  backgroundSize: '16px 16px',
})

function decodeBase64(base64 = '') {
  const binary = atob(String(base64 || ''))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

// Reads the file through the project-scoped attachment read and serves it as a blob URL.
function useProjectImage(projectFolder, filePath, mediaType, reloadKey) {
  const [image, setImage] = useState({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    let url = ''
    setImage({ status: 'loading' })
    Promise.resolve(window.addom?.file?.readAttachment?.(projectFolder, filePath))
      .then((result) => {
        if (cancelled) return
        if (!result?.ok) { setImage({ status: 'error', reason: String(result?.error || '') }); return }
        const bytes = decodeBase64(result.base64)
        url = URL.createObjectURL(new Blob([bytes], { type: mediaType }))
        setImage({ status: 'ready', src: url, bytes: bytes.length })
      })
      .catch((error) => { if (!cancelled) setImage({ status: 'error', reason: String(error?.message || '') }) })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [projectFolder, filePath, mediaType, reloadKey])
  return image
}

/** Read-only preview of an image file, fitted to the pane, with zoom and its size details. */
export default function EditorImagePreviewPane({ projectFolder, filePath, mediaType, reloadKey = '' }) {
  const { t } = useRendererTranslation(['core'])
  const image = useProjectImage(projectFolder, filePath, mediaType, reloadKey)
  const [natural, setNatural] = useState(null)
  const [broken, setBroken] = useState(false)
  const src = image.status === 'ready' ? image.src : ''
  const { framed, ready } = useFramedImage(src, filePath)
  const { zoom, changeZoom, resetZoom, scrollRef, imageRef, onImageLoad, imageStyle, canvasStyle } = useImageViewerZoom(src || null, framed)

  useEffect(() => { setNatural(null); setBroken(false) }, [src])

  if (image.status === 'error') {
    return (
      <EditorOversizedFilePane
        projectFolder={projectFolder}
        filePath={filePath}
        reason={image.reason === 'attachment_too_large' ? 'file_too_large' : 'file_not_text'}
      />
    )
  }

  const shownWidth = Number(imageStyle.width) || 0
  const scale = natural?.width && shownWidth ? shownWidth / natural.width : 0
  const openExternal = () => { void window.addom?.file?.openExternal?.(projectFolder, filePath) }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-ui="editor-image-preview">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-divider bg-surface px-2 text-[11px] text-text-tertiary">
        <span className="mr-auto flex min-w-0 items-center gap-3 tabular-nums">
          {natural ? <span>{`${natural.width} × ${natural.height}`}</span> : null}
          {image.bytes ? <span>{formatPreviewFileSize(image.bytes)}</span> : null}
          <span className="truncate">{previewFormatLabel(mediaType)}</span>
        </span>
        <IconButton
          onClick={() => changeZoom((value) => value - IMAGE_ZOOM_STEP)}
          disabled={!ready || zoom <= MIN_IMAGE_ZOOM}
          label={t('core:terminal.viewport.context.zoomOut', { defaultValue: 'Zoom out' })}
          className="h-6 w-6"
        >
          <Icon name="minus" size={12} />
        </IconButton>
        <button
          type="button"
          onClick={resetZoom}
          disabled={!ready}
          title={t('core:editor.imagePreview.fit', { defaultValue: 'Fit to pane' })}
          className="min-w-12 rounded px-1.5 py-0.5 tabular-nums text-text-secondary transition-colors hover:bg-surface-border/35 hover:text-text-primary"
        >
          {scale ? `${Math.round(scale * 100)}%` : '–'}
        </button>
        <IconButton
          onClick={() => changeZoom((value) => value + IMAGE_ZOOM_STEP)}
          disabled={!ready || zoom >= MAX_IMAGE_ZOOM}
          label={t('core:terminal.viewport.context.zoomIn', { defaultValue: 'Zoom in' })}
          className="h-6 w-6"
        >
          <Icon name="plus" size={12} />
        </IconButton>
        <span aria-hidden="true" className="mx-1 h-4 w-px bg-surface-border" />
        <IconButton
          onClick={openExternal}
          label={t('core:composerReferences.openExternal', { defaultValue: 'Open in system application' })}
          className="h-6 w-6"
        >
          <Icon name="arrow-square-out" size={12} />
        </IconButton>
      </div>
      <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-auto overscroll-contain bg-surface [overflow-anchor:none]">
        {broken ? (
          <p role="alert" className="p-4 text-sm text-text-secondary">
            {t('core:editor.imagePreview.cannotShow', { defaultValue: 'This image could not be displayed. Open it in your system application instead.' })}
          </p>
        ) : (
          <div className="flex min-h-full min-w-full items-center justify-center" style={canvasStyle}>
            {src ? (
              <img
                key={src}
                ref={imageRef}
                src={src}
                alt={filePath}
                draggable={false}
                onLoad={(event) => {
                  setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
                  onImageLoad()
                }}
                onError={() => setBroken(true)}
                className={`shrink-0 object-contain ${framed ? 'rounded-sm border border-surface-border' : ''}`}
                style={{ ...imageStyle, ...(!ready ? { visibility: 'hidden' } : {}), ...(framed ? TRANSPARENCY_BACKDROP : {}), imageRendering: scale > 2 ? 'pixelated' : 'auto' }}
              />
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
}
