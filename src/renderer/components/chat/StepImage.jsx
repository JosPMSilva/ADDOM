import { useState } from 'react'
import AttachmentPreviewImage from './AttachmentPreviewImage.jsx'
import GeneratedImageViewer from './final-document/GeneratedImageViewer.jsx'

// A thumbnail of the picture a step captured; a click opens it in the full-window viewer.
export default function StepImage({ imageId = '', label = '' }) {
  const [viewerOpen, setViewerOpen] = useState(false)
  const src = `addom-attachment://attachment/${encodeURIComponent(imageId)}`
  return (
    <>
      <button
        type="button"
        data-ui="execution-step-image"
        aria-label={label}
        aria-haspopup="dialog"
        onClick={() => setViewerOpen(true)}
        className="turn-image-edge mb-2 ml-2 mt-1 block h-24 w-fit max-w-40 overflow-hidden rounded-md outline-none"
      >
        <AttachmentPreviewImage src={src} alt={label} loading="lazy" className="block h-full min-w-16 max-w-full object-cover object-top" />
      </button>
      {viewerOpen ? <GeneratedImageViewer images={[{ src, label }]} onClose={() => setViewerOpen(false)} /> : null}
    </>
  )
}
