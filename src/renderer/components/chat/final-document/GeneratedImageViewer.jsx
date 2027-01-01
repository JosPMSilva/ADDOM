import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useRendererTranslation } from '../../../i18n/use-renderer-translation.mjs'
import { DIALOG_Z_ELEVATED } from '../../dialog-layering.mjs'
import Icon from '../../ui/Icon.jsx'
import IconButton from '../../ui/IconButton.jsx'
import { useDialogFocusTrap } from '../../use-dialog-focus-trap.mjs'
import { useDialogEscapeDismiss } from '../../use-dialog-escape-dismiss.mjs'
import { useImageViewerZoom } from './use-image-viewer-zoom.mjs'
import { useFramedImage } from './image-viewer-transparency.mjs'
import { MIN_IMAGE_ZOOM, MAX_IMAGE_ZOOM, IMAGE_ZOOM_STEP } from './image-viewer-zoom.mjs'

const VIEWER_BUTTON_CLASS = 'text-white/75 hover:bg-white/10 hover:text-white'
// A checkerboard behind the picture, the usual sign of transparency, so dark or light transparent
// pixels stay readable on the dark viewer.
const TRANSPARENCY_BACKDROP = Object.freeze({
  backgroundImage: 'conic-gradient(#cfcfcf 25%, #ffffff 0 50%, #cfcfcf 0 75%, #ffffff 0)',
  backgroundSize: '16px 16px',
})
const FRAMED_IMAGE_CLASS = 'rounded-sm border border-white/15 p-3'

/**
 * Image viewer over everything below the title bar. There its close button is clear of the window's
 * own, so a second click cannot close the app. With more than one image it is a gallery: the arrow keys,
 * Home/End and the side buttons step through the turn's images.
 */
export default function GeneratedImageViewer({
  images = [],
  index = 0,
  onIndexChange = () => {},
  onClose = () => {},
}) {
  const { t } = useRendererTranslation(['core'])
  const list = Array.isArray(images) ? images.filter((image) => image?.src) : []
  const currentIndex = Math.min(Math.max(0, Number(index) || 0), Math.max(0, list.length - 1))
  const image = list[currentIndex] || null
  const dialogRef = useRef(null)
  useDialogFocusTrap(!!image, dialogRef)
  useDialogEscapeDismiss(!!image, dialogRef, onClose)

  const { framed, ready } = useFramedImage(image?.src, image?.label)
  const { zoom, changeZoom, resetZoom, scrollRef, imageRef, onImageLoad, imageStyle, canvasStyle } = useImageViewerZoom(image ? `${currentIndex}:${image.src}` : null, framed)

  const hasGallery = list.length > 1
  const canGoBack = hasGallery && currentIndex > 0
  const canGoForward = hasGallery && currentIndex < list.length - 1

  useEffect(() => {
    if (!image) return undefined
    const handleKeyDown = (event) => {
      if (['+', '=', '-', '0'].includes(event.key)) {
        event.preventDefault()
        if (event.key === '0') resetZoom()
        else changeZoom(value => value + (event.key === '-' ? -IMAGE_ZOOM_STEP : IMAGE_ZOOM_STEP))
      }
      if (!hasGallery) return
      const target = event.key === 'ArrowLeft' ? currentIndex - 1
        : event.key === 'ArrowRight' ? currentIndex + 1
          : event.key === 'Home' ? 0
            : event.key === 'End' ? list.length - 1
              : -1
      if (target < 0 || target >= list.length || target === currentIndex) return
      event.preventDefault()
      onIndexChange(target)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [currentIndex, hasGallery, image, list.length, onIndexChange, changeZoom, resetZoom])

  // What the title bar opens would show behind the viewer, so the viewer makes way for it.
  useEffect(() => {
    if (!image) return undefined
    const handleClick = (event) => {
      const button = event.target?.closest?.('[data-surface-region="top-bar"] button')
      if (button && !button.closest('[data-ui="window-controls"]')) onClose()
    }
    window.addEventListener('click', handleClick)
    return () => window.removeEventListener('click', handleClick)
  }, [image, onClose])

  if (!image || typeof document === 'undefined') return null
  const zoomInLabel = t('core:terminal.viewport.context.zoomIn', { defaultValue: 'Zoom in' })
  const zoomOutLabel = t('core:terminal.viewport.context.zoomOut', { defaultValue: 'Zoom out' })
  const resetLabel = t('core:terminal.viewport.context.zoomReset', { defaultValue: 'Reset zoom' })
  const closeLabel = t('core:chat.attachments.image.closePreviewAriaLabel', {
    defaultValue: 'Close image preview',
  })
  const previousLabel = t('core:chat.attachments.gallery.previous', { defaultValue: 'Previous image' })
  const nextLabel = t('core:chat.attachments.gallery.next', { defaultValue: 'Next image' })
  const position = t('core:chat.attachments.gallery.position', {
    defaultValue: '{{current}} of {{total}}',
    current: currentIndex + 1,
    total: list.length,
  })

  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      className={`fixed inset-x-0 bottom-0 top-10 ${DIALOG_Z_ELEVATED} flex flex-col bg-black/85`}
      data-chat-render="assistant-generated-image-preview-modal"
      data-gallery-index={hasGallery ? currentIndex : undefined}
      data-gallery-size={hasGallery ? list.length : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={image.label}
      onClick={onClose}
    >
      <div
        className="flex h-12 shrink-0 items-center gap-1 border-b border-white/10 bg-black/45 px-3"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mr-auto flex min-w-0 items-baseline gap-2 text-xs text-white/75">
          <span className="truncate" title={image.label}>{image.label}</span>
          {hasGallery ? (
            <span className="shrink-0 tabular-nums text-white/55" aria-live="polite" data-gallery-position="true">{position}</span>
          ) : null}
        </div>
        <IconButton
          onClick={() => changeZoom(value => value - IMAGE_ZOOM_STEP)}
          disabled={zoom <= MIN_IMAGE_ZOOM}
          label={zoomOutLabel}
          className={VIEWER_BUTTON_CLASS}
        >
          <Icon name="minus" size={14} />
        </IconButton>
        <button
          type="button"
          className="min-w-14 rounded px-2 py-1 text-xs tabular-nums text-white/75 hover:bg-white/10"
          onClick={resetZoom}
          aria-label={resetLabel}
        >
          {Math.round(zoom * 100)}%
        </button>
        <IconButton
          onClick={() => changeZoom(value => value + IMAGE_ZOOM_STEP)}
          disabled={zoom >= MAX_IMAGE_ZOOM}
          label={zoomInLabel}
          className={VIEWER_BUTTON_CLASS}
        >
          <Icon name="plus" size={14} />
        </IconButton>
        <IconButton onClick={onClose} label={closeLabel} className={VIEWER_BUTTON_CLASS}>
          <Icon name="x" size={14} />
        </IconButton>
      </div>
      <div className="relative min-h-0 flex-1" onClick={(event) => event.stopPropagation()}>
        <div
          ref={scrollRef}
          className="h-full overflow-auto overscroll-contain [overflow-anchor:none]"
        >
          <div
            className="flex min-h-full min-w-full items-center justify-center"
            style={canvasStyle}
          >
            <img
              key={image.src}
              ref={imageRef}
              onLoad={onImageLoad}
              src={image.src}
              alt={image.label}
              className={`shrink-0 object-contain shadow-[0_18px_60px_rgb(var(--theme-shadow-rgb)_/_0.4)] ${framed ? FRAMED_IMAGE_CLASS : ''}`}
              style={{ ...imageStyle, ...(!ready ? { visibility: 'hidden' } : {}), ...(framed ? TRANSPARENCY_BACKDROP : {}) }}
            />
          </div>
        </div>
        {hasGallery ? (
          <>
            <IconButton
              onClick={() => onIndexChange(currentIndex - 1)}
              disabled={!canGoBack}
              label={previousLabel}
              className={`absolute left-3 top-1/2 -translate-y-1/2 bg-black/45 disabled:opacity-30 ${VIEWER_BUTTON_CLASS}`}
            >
              <Icon name="caret-left" size={18} />
            </IconButton>
            <IconButton
              onClick={() => onIndexChange(currentIndex + 1)}
              disabled={!canGoForward}
              label={nextLabel}
              className={`absolute right-3 top-1/2 -translate-y-1/2 bg-black/45 disabled:opacity-30 ${VIEWER_BUTTON_CLASS}`}
            >
              <Icon name="caret-right" size={18} />
            </IconButton>
          </>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}
