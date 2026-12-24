// PDF.js, loaded only when a PDF opens. Pages draw to a canvas with a selectable text layer on top.
// Safety: no annotation or form layer (links never open, form actions never run), no scripting
// engine is shipped, XFA is off, and documents are read from bytes, never from a URL.
import { AnnotationMode, getDocument, GlobalWorkerOptions, TextLayer, VerbosityLevel } from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import rendererSrc from 'pdfjs-dist/build/pdf.renderer.min.mjs?url'
import '../../../styles/pdf-text-layer.css'

GlobalWorkerOptions.workerSrc = workerSrc
GlobalWorkerOptions.rendererSrc = rendererSrc

// Data files emitted by the build under pdfjs/ (see scripts/lib/vite-pdfjs-assets.mjs).
function assetUrl(dir) {
  return new URL(`pdfjs/${dir}/`, document.baseURI).href
}

/** Starts loading a document from its bytes. The bytes are handed to the worker, so pass a copy. */
export function openPdfDocument(bytes, { password = '' } = {}) {
  return getDocument({
    data: bytes,
    password: password || undefined,
    cMapUrl: assetUrl('cmaps'),
    cMapPacked: true,
    iccUrl: assetUrl('iccs'),
    standardFontDataUrl: assetUrl('standard_fonts'),
    wasmUrl: assetUrl('wasm'),
    useSystemFonts: true,
    enableXfa: false,
    verbosity: VerbosityLevel.ERRORS,
  })
}

/**
 * Draws one page into `canvas` and its text into `textLayerDiv` at `scale` CSS pixels per point.
 * Returns { promise, cancel }; cancelling rejects the promise with a RenderingCancelledException.
 */
export function renderPdfPage(page, { canvas, textLayerDiv, scale, pixelRatio }) {
  const viewport = page.getViewport({ scale })
  canvas.width = Math.max(1, Math.floor(viewport.width * pixelRatio))
  canvas.height = Math.max(1, Math.floor(viewport.height * pixelRatio))
  const task = page.render({
    canvas,
    viewport,
    annotationMode: AnnotationMode.ENABLE,
    transform: pixelRatio === 1 ? null : [pixelRatio, 0, 0, pixelRatio, 0, 0],
  })
  let textLayer = null
  let cancelled = false
  const promise = task.promise.then(async () => {
    if (cancelled || !textLayerDiv) return
    textLayerDiv.replaceChildren()
    textLayer = new TextLayer({ textContentSource: page.streamTextContent(), container: textLayerDiv, viewport })
    await textLayer.render()
  })
  return {
    promise,
    cancel() {
      cancelled = true
      task.cancel()
      textLayer?.cancel()
    },
  }
}

export function isRenderCancelled(error) {
  return error?.name === 'RenderingCancelledException' || error?.name === 'AbortException'
}
