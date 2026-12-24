import { useCallback, useEffect, useState } from 'react'
import { loadPdfRuntime } from './editor-pdf-loader.mjs'
import { PDF_CSS_UNITS, pdfLoadErrorKind } from './editor-pdf-view-model.mjs'

// Reads the file through the project-scoped attachment read (20 MB cap), as bytes.
async function readProjectFileBytes(projectFolder, filePath) {
  const result = await window.addom?.file?.readAttachment?.(projectFolder, filePath)
  if (!result?.ok) return { ok: false, error: String(result?.error || 'read_failed') }
  return { ok: true, bytes: Uint8Array.fromBase64(String(result.base64 || '')) }
}

/**
 * Opens a project PDF and measures its pages. status: loading | ready | password | error.
 * Ready state: { runtime, pages: [{ page, width, height }] (CSS px at 100%), bytes }.
 */
export function usePdfDocument(projectFolder, filePath, reloadKey = '') {
  const [state, setState] = useState({ status: 'loading' })
  const [unlock, setUnlock] = useState({ filePath: '', password: '' })
  const password = unlock.filePath === filePath ? unlock.password : ''

  useEffect(() => {
    let cancelled = false
    let loadingTask = null
    setState((current) => (current.status === 'password' ? { ...current, checking: true } : { status: 'loading' }))
    ;(async () => {
      const read = await readProjectFileBytes(projectFolder, filePath)
      if (cancelled) return
      if (!read.ok) {
        setState({ status: 'error', reason: read.error === 'attachment_too_large' ? 'too_large' : 'unreadable' })
        return
      }
      const runtime = await loadPdfRuntime()
      if (cancelled) return
      // The bytes move to the worker, so note the size first.
      const byteLength = read.bytes.length
      loadingTask = runtime.openPdfDocument(read.bytes, { password })
      const doc = await loadingTask.promise
      const pages = await Promise.all(Array.from({ length: doc.numPages }, async (_, index) => {
        const page = await doc.getPage(index + 1)
        const viewport = page.getViewport({ scale: PDF_CSS_UNITS })
        return { page, width: viewport.width, height: viewport.height }
      }))
      if (!cancelled) setState({ status: 'ready', runtime, pages, bytes: byteLength })
    })().catch((error) => {
      if (cancelled) return
      const kind = pdfLoadErrorKind(error)
      if (kind === 'password_required' || kind === 'password_incorrect') {
        setState({ status: 'password', wrong: kind === 'password_incorrect', checking: false })
      } else {
        setState({ status: 'error', reason: kind === 'invalid' ? 'invalid' : 'unreadable' })
      }
    })
    return () => {
      cancelled = true
      void loadingTask?.destroy()
    }
  }, [projectFolder, filePath, reloadKey, password])

  const submitPassword = useCallback((value) => {
    setUnlock({ filePath, password: String(value || '') })
  }, [filePath])

  return { ...state, submitPassword }
}
