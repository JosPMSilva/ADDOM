// PDF.js loads only once a PDF opens, so the rest of the app never pays for it.
let runtimePromise = null

export function loadPdfRuntime() {
  if (!runtimePromise) {
    runtimePromise = import('./editor-pdf-runtime.mjs').catch((error) => {
      runtimePromise = null
      throw error
    })
  }
  return runtimePromise
}
