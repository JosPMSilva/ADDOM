import React, { useMemo, useState } from 'react'
import { useRendererTranslation } from '../../../i18n/use-renderer-translation.mjs'
import AttachmentActionsMenu from '../AttachmentActionsMenu.jsx'
import useAttachmentActions from '../use-attachment-actions.js'
import GeneratedImageViewer from './GeneratedImageViewer.jsx'
import { useTurnImageGallery } from './turn-image-gallery-context.mjs'

// 'single' is the only image under an answer: as wide as the answer, never larger than the image,
// and never taller than 32rem, the height of a tall image's card. 'tile' is one image of a row
// that several share: the row gives the tile its image's shape (see TurnFileStrip), so the image
// fills it. A very tall image (a full-page capture) shows its top under a fade instead of a thin
// strip; a click opens all of it.
const THUMBNAIL_CLASS = {
  inline: {
    button: 'my-3 flex w-fit max-w-full',
    image: 'max-h-48 max-w-[min(100%,18rem)] object-contain',
  },
  single: {
    button: 'flex w-fit max-w-full',
    image: 'h-auto max-h-[min(60vh,32rem)] w-auto min-w-0 max-w-full object-contain',
    tallButton: 'flex w-[min(100%,24rem)]',
    tallImage: 'h-[min(60vh,32rem)] w-full min-w-0 object-cover object-top',
  },
  tile: {
    button: 'flex w-full bg-surface-panel-alt',
    image: 'h-full w-full min-w-0 object-contain',
    tallImage: 'h-full w-full min-w-0 object-cover object-top',
  },
}

// An SVG may have only a viewBox and no width or height, so it has no size of its own; with
// w-auto inside a w-fit button it collapses to nothing. It gets a width, and the viewBox gives
// the height.
const SIZELESS_IMAGE_CLASS = {
  inline: 'h-auto max-h-48 w-[18rem] max-w-full object-contain',
  single: 'h-auto max-h-[min(60vh,32rem)] w-[32rem] min-w-0 max-w-full object-contain',
}
// A square drawing is usually an icon or a logo: at full width it would fill the screen.
const SQUARE_SVG_CLASS = 'h-auto w-[10rem] min-w-0 max-w-full object-contain'
const isSquare = (width, height) => Math.abs(width / height - 1) <= 0.1
const isSvgImage = ({ mediaType = '', fileName = '' } = {}) => /svg/i.test(mediaType) || /\.svg$/i.test(fileName)

// Height over width past which an image shows only its top: a tile is never narrower than
// 1:2 (TURN_TILE_ASPECT), and a single image would be a strip at its height cap.
const TALL_RATIO = { single: 2.5, tile: 2 }

export default function GeneratedArtifactImage({
  artifact = null,
  alt = '',
  messageId = '',
  threadId = '',
  variant = 'inline',
  tileAspect = 1,
  onAspect = null,
}) {
  const { t } = useRendererTranslation(['core'])
  const gallery = useTurnImageGallery()
  const [viewerOpen, setViewerOpen] = useState(false)
  const [actionError, setActionError] = useState('')
  const [tall, setTall] = useState(false)
  const [square, setSquare] = useState(false)
  const actions = useAttachmentActions({
    messageId,
    threadId,
    onError: setActionError,
  })
  const label = String(alt || artifact?.caption || artifact?.fileName || t('core:chat.attachments.labels.attachedImage', {
    defaultValue: 'Attached image',
  }))
  const descriptor = useMemo(() => ({
    attachmentId: String(artifact?.attachmentId || '').trim(),
    kind: 'image',
    mediaType: String(artifact?.mediaType || 'image/png').trim(),
    fileName: String(artifact?.fileName || label).trim(),
  }), [artifact, label])
  if (!artifact) return null
  const classes = THUMBNAIL_CLASS[variant] || THUMBNAIL_CLASS.inline
  const cropped = tall && !!classes.tallImage
  const imageClass = cropped
    ? classes.tallImage
    : (isSvgImage(descriptor) && (variant === 'single' && square ? SQUARE_SVG_CLASS : SIZELESS_IMAGE_CLASS[variant])) || classes.image

  const openContextMenu = (event, point) => {
    event.preventDefault()
    setActionError('')
    actions.openMenu(descriptor, event.currentTarget, point)
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (!gallery?.open(artifact.attachmentId)) setViewerOpen(true)
        }}
        onContextMenu={(event) => openContextMenu(event, { x: event.clientX, y: event.clientY })}
        onKeyDown={(event) => {
          if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
          const rect = event.currentTarget.getBoundingClientRect()
          openContextMenu(event, { x: rect.left + 12, y: rect.top + 12 })
        }}
        className={`${cropped && classes.tallButton ? classes.tallButton : classes.button} turn-image-edge relative overflow-hidden rounded-lg text-left transition-opacity hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-accent`}
        style={variant === 'tile' ? { aspectRatio: tileAspect } : undefined}
        data-chat-render="assistant-generated-image"
        data-generated-image-thumbnail="true"
        data-image-cropped={cropped ? 'true' : undefined}
        data-attachment-id={artifact.attachmentId || undefined}
        title={artifact.relativePath || undefined}
        aria-label={label}
        aria-haspopup="dialog"
      >
        <img
          src={artifact.previewUrl}
          alt={label}
          className={`${imageClass} block`}
          loading="lazy"
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget
            if (!(naturalWidth > 0 && naturalHeight > 0)) return
            setTall(naturalHeight / naturalWidth > (TALL_RATIO[variant] || Infinity))
            setSquare(isSquare(naturalWidth, naturalHeight))
            onAspect?.(naturalWidth / naturalHeight)
          }}
        />
        {cropped ? <span aria-hidden="true" className="turn-image-fade" /> : null}
      </button>
      {actionError ? <span className="block text-xs text-danger-soft">{actionError}</span> : null}
      {viewerOpen ? (
        <GeneratedImageViewer
          images={[{ src: artifact.previewUrl, label }]}
          onClose={() => setViewerOpen(false)}
        />
      ) : null}
      <AttachmentActionsMenu
        applications={actions.applications}
        applicationsLoading={actions.applicationsLoading}
        busy={actions.busy}
        menu={actions.menu}
        onClose={actions.closeMenu}
        onLoadOpenWith={actions.loadOpenWith}
        onRunAction={actions.runAction}
      />
    </>
  )
}
