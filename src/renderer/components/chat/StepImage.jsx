import { useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import AttachmentPreviewImage from './AttachmentPreviewImage.jsx'
import GeneratedImageViewer from './final-document/GeneratedImageViewer.jsx'

const MAX_STRIP_IMAGES = 6
const TILE = 'turn-image-edge block shrink-0 overflow-hidden rounded-md outline-none'

function stepImage({ imageId = '', label = '' }) {
  return { src: `addom-attachment://attachment/${encodeURIComponent(imageId)}`, label }
}

// A thumbnail of the picture a step captured; a click opens it in the full-window viewer.
export default function StepImage({ imageId = '', label = '' }) {
  const [viewerOpen, setViewerOpen] = useState(false)
  const image = stepImage({ imageId, label })
  return (
    <>
      <button
        type="button"
        data-ui="execution-step-image"
        aria-label={label}
        aria-haspopup="dialog"
        onClick={() => setViewerOpen(true)}
        className={`${TILE} mb-2 ml-2 mt-1 h-24 w-fit max-w-40`}
      >
        <AttachmentPreviewImage src={image.src} alt={label} loading="lazy" className="block h-full min-w-16 max-w-full object-cover object-left-top" />
      </button>
      {viewerOpen ? <GeneratedImageViewer images={[image]} onClose={() => setViewerOpen(false)} /> : null}
    </>
  )
}

// The pictures of a folded group of steps, newest last. Older ones wait behind a count; the viewer
// steps through them all.
export function StepImageStrip({ items = [] }) {
  const { t } = useRendererTranslation(['core'])
  const [viewerIndex, setViewerIndex] = useState(-1)
  const images = items.filter((item) => item?.imageId).map(stepImage)
  if (images.length === 0) return null
  const hidden = Math.max(0, images.length - MAX_STRIP_IMAGES)
  return (
    <div data-ui="execution-image-strip" className="flex flex-wrap gap-2 px-2 pb-2 pt-1">
      {hidden > 0 ? (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={t('core:executionStream.morePictures', { count: hidden })}
          onClick={() => setViewerIndex(0)}
          className={`${TILE} chat-typo-exec-row-label h-16 min-w-12 bg-surface-panel px-2 text-text-secondary transition-colors hover:text-text-primary`}
        >
          +{hidden}
        </button>
      ) : null}
      {images.slice(hidden).map((image, index) => (
        <button
          key={image.src}
          type="button"
          aria-label={image.label}
          aria-haspopup="dialog"
          onClick={() => setViewerIndex(hidden + index)}
          className={`${TILE} h-16 w-fit max-w-28`}
        >
          <AttachmentPreviewImage src={image.src} alt={image.label} loading="lazy" className="block h-full min-w-10 max-w-full object-cover object-left-top" />
        </button>
      ))}
      {viewerIndex >= 0 ? (
        <GeneratedImageViewer images={images} index={viewerIndex} onIndexChange={setViewerIndex} onClose={() => setViewerIndex(-1)} />
      ) : null}
    </div>
  )
}
