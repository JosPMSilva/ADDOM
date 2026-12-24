import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Icon from '../../ui/Icon.jsx'
import IconButton from '../../ui/IconButton.jsx'
import ActionButton from '../../ui/ActionButton.jsx'
import { useRendererTranslation } from '../../../i18n/use-renderer-translation.mjs'
import EditorOversizedFilePane from '../EditorOversizedFilePane.jsx'
import { formatPreviewFileSize } from '../editor-pane-helpers.mjs'
import EditorPdfPage from './EditorPdfPage.jsx'
import { usePdfDocument } from './use-pdf-document.mjs'
import {
  MAX_PDF_ZOOM, MIN_PDF_ZOOM, PDF_PAGE_GUTTER, parsePdfPageInput, pdfPageInView, resolvePdfScale, stepPdfZoom,
} from './editor-pdf-view-model.mjs'

const PAGE_GAP = 16
const PAD_Y = 24

// Takes the element itself (not a ref), so a remounted scroll area is measured again.
function useElementWidth(element) {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    if (!element) return undefined
    setWidth(element.clientWidth)
    if (typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])
  return width
}

function PdfPasswordForm({ wrong, checking, onSubmit, t }) {
  const [value, setValue] = useState('')
  const inputRef = useRef(null)
  useEffect(() => { inputRef.current?.focus() }, [wrong])
  return (
    <form
      className="w-full max-w-sm space-y-3 text-sm text-text-secondary"
      data-ui="editor-pdf-password"
      onSubmit={(event) => { event.preventDefault(); if (value) onSubmit(value) }}
    >
      <p>{t('core:editor.pdfPreview.passwordPrompt', { defaultValue: 'This PDF is password-protected. Enter its password to view it.' })}</p>
      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-text-primary">{t('core:editor.pdfPreview.passwordLabel', { defaultValue: 'Password' })}</span>
        <input
          ref={inputRef}
          type="password"
          value={value}
          autoComplete="off"
          aria-invalid={wrong || undefined}
          onChange={(event) => setValue(event.target.value)}
          className="h-8 w-full rounded-md border border-surface-border bg-surface px-2 text-sm text-text-primary focus:border-border-hover focus:outline-none"
        />
      </label>
      {wrong ? (
        <p role="alert" className="text-xs text-danger-soft">
          {t('core:editor.pdfPreview.passwordWrong', { defaultValue: 'That password is not correct. Try again.' })}
        </p>
      ) : null}
      <ActionButton size="md" type="submit" disabled={!value || checking}>
        {t('core:editor.pdfPreview.unlock', { defaultValue: 'Open PDF' })}
      </ActionButton>
    </form>
  )
}

/** Read-only PDF preview: pages drawn by PDF.js, with page navigation, zoom and selectable text. */
export default function EditorPdfPreviewPane({ projectFolder, filePath, reloadKey = '' }) {
  const { t } = useRendererTranslation(['core'])
  const pdf = usePdfDocument(projectFolder, filePath, reloadKey)
  const scrollRef = useRef(null)
  const [scrollElement, setScrollElement] = useState(null)
  const attachScroll = useCallback((element) => { scrollRef.current = element; setScrollElement(element) }, [])
  const containerWidth = useElementWidth(scrollElement)
  const [zoom, setZoom] = useState('auto')
  const [currentPage, setCurrentPage] = useState(1)
  const [pageInput, setPageInput] = useState('1')
  const [failed, setFailed] = useState(false)
  const pages = useMemo(() => (pdf.status === 'ready' ? pdf.pages : []), [pdf.status, pdf.pages])
  const widest = useMemo(() => pages.reduce((max, entry) => Math.max(max, entry.width), 0), [pages])
  const scale = resolvePdfScale(zoom, containerWidth, widest)
  const layout = useMemo(() => {
    let top = PAD_Y
    return pages.map((entry) => {
      const width = Math.floor(entry.width * scale)
      const height = Math.floor(entry.height * scale)
      const row = { top, width, height }
      top += height + PAGE_GAP
      return row
    })
  }, [pages, scale])

  useEffect(() => { setZoom('auto'); setCurrentPage(1); setPageInput('1'); setFailed(false) }, [filePath])
  useEffect(() => { setPageInput(String(currentPage)) }, [currentPage])

  // Keep the same spot in view when the zoom changes.
  const previousScaleRef = useRef(scale)
  useLayoutEffect(() => {
    const element = scrollRef.current
    const previous = previousScaleRef.current
    previousScaleRef.current = scale
    if (!element || !previous || previous === scale) return
    element.scrollTop = Math.max(0, (element.scrollTop - PAD_Y) * (scale / previous) + PAD_Y)
  }, [scale])

  const onScroll = useCallback(() => {
    const element = scrollRef.current
    if (element) setCurrentPage(pdfPageInView(layout, element.scrollTop, element.clientHeight))
  }, [layout])

  const goToPage = useCallback((pageNumber) => {
    const row = layout[pageNumber - 1]
    if (row && scrollRef.current) scrollRef.current.scrollTop = row.top - PAD_Y / 2
    setCurrentPage(pageNumber)
  }, [layout])

  const changeZoom = useCallback((direction) => {
    setZoom((value) => stepPdfZoom(value === 'auto' ? scale : value, direction))
  }, [scale])

  // Ctrl+wheel (and trackpad pinch) zooms the document instead of the app.
  useEffect(() => {
    const element = scrollElement
    if (!element) return undefined
    const wheel = (event) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      changeZoom(event.deltaY < 0 ? 1 : -1)
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [changeZoom, scrollElement])

  const onPageFailed = useCallback(() => setFailed(true), [])

  if (pdf.status === 'error') {
    const message = pdf.reason === 'too_large'
      ? t('core:editor.pdfPreview.tooLarge', { defaultValue: 'This PDF is larger than the 20 MB preview limit. Open it in your system application.' })
      : t('core:editor.pdfPreview.cannotShow', { defaultValue: 'This PDF could not be displayed. It may be damaged. Open it in your system application instead.' })
    return <EditorOversizedFilePane projectFolder={projectFolder} filePath={filePath} reason={pdf.reason === 'too_large' ? 'file_too_large' : 'file_not_text'} message={message} />
  }

  const ready = pdf.status === 'ready'
  const pageCount = pages.length
  const openExternal = () => { void window.addom?.file?.openExternal?.(projectFolder, filePath) }
  const commitPageInput = () => {
    const value = parsePdfPageInput(pageInput, pageCount)
    if (value) goToPage(value)
    else setPageInput(String(currentPage))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-ui="editor-pdf-preview">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-divider bg-surface px-2 text-[11px] text-text-tertiary">
        {ready ? (
          <>
            <IconButton
              onClick={() => goToPage(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1}
              label={t('core:editor.pdfPreview.previousPage', { defaultValue: 'Previous page' })}
              className="h-6 w-6"
            >
              <Icon name="caret-up" size={12} />
            </IconButton>
            <IconButton
              onClick={() => goToPage(Math.min(pageCount, currentPage + 1))}
              disabled={currentPage >= pageCount}
              label={t('core:editor.pdfPreview.nextPage', { defaultValue: 'Next page' })}
              className="h-6 w-6"
            >
              <Icon name="caret-down" size={12} />
            </IconButton>
            <span className="flex items-center gap-1.5 tabular-nums">
              <input
                value={pageInput}
                inputMode="numeric"
                aria-label={t('core:editor.pdfPreview.pageNumber', { defaultValue: 'Page number' })}
                data-ui="editor-pdf-page-input"
                onChange={(event) => setPageInput(event.target.value)}
                onBlur={commitPageInput}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); commitPageInput() } }}
                className="h-5 w-9 rounded border border-surface-border bg-surface px-1 text-center text-[11px] text-text-primary focus:border-border-hover focus:outline-none"
              />
              <span>{t('core:editor.pdfPreview.pageCount', { count: pageCount, defaultValue: 'of {{count}}' })}</span>
            </span>
          </>
        ) : null}
        <span className={`${ready ? 'ml-3' : 'ml-1'} mr-auto flex min-w-0 items-center gap-3 tabular-nums`}>
          {ready && pdf.bytes ? <span>{formatPreviewFileSize(pdf.bytes)}</span> : null}
          {failed ? (
            <span role="alert" className="truncate text-danger-soft">
              {t('core:editor.pdfPreview.pageFailed', { defaultValue: 'Some pages could not be drawn. Open the file in your system application to see them.' })}
            </span>
          ) : <span className="truncate">PDF</span>}
        </span>
        {ready ? (
          <>
            <IconButton
              onClick={() => changeZoom(-1)}
              disabled={scale <= MIN_PDF_ZOOM}
              label={t('core:terminal.viewport.context.zoomOut', { defaultValue: 'Zoom out' })}
              className="h-6 w-6"
            >
              <Icon name="minus" size={12} />
            </IconButton>
            <button
              type="button"
              onClick={() => setZoom('auto')}
              aria-pressed={zoom === 'auto'}
              title={t('core:editor.pdfPreview.autoZoom', { defaultValue: 'Automatic zoom' })}
              className="min-w-12 rounded px-1.5 py-0.5 tabular-nums text-text-secondary transition-colors hover:bg-surface-border/35 hover:text-text-primary"
            >
              {`${Math.round(scale * 100)}%`}
            </button>
            <IconButton
              onClick={() => changeZoom(1)}
              disabled={scale >= MAX_PDF_ZOOM}
              label={t('core:terminal.viewport.context.zoomIn', { defaultValue: 'Zoom in' })}
              className="h-6 w-6"
            >
              <Icon name="plus" size={12} />
            </IconButton>
            <span aria-hidden="true" className="mx-1 h-4 w-px bg-surface-border" />
          </>
        ) : null}
        <IconButton
          onClick={openExternal}
          label={t('core:composerReferences.openExternal', { defaultValue: 'Open in system application' })}
          className="h-6 w-6"
        >
          <Icon name="arrow-square-out" size={12} />
        </IconButton>
      </div>
      <div
        ref={attachScroll}
        onScroll={onScroll}
        className="relative min-h-0 flex-1 overflow-auto overscroll-contain bg-surface-panel [overflow-anchor:none]"
        aria-label={t('core:editor.pdfPreview.label', { defaultValue: 'PDF preview' })}
        role="document"
      >
        {pdf.status === 'password' ? (
          <div className="flex min-h-full items-center justify-center p-4">
            <PdfPasswordForm wrong={pdf.wrong} checking={pdf.checking} onSubmit={pdf.submitPassword} t={t} />
          </div>
        ) : !ready ? (
          <p className="p-4 text-sm text-text-tertiary" role="status">
            {t('core:editor.pdfPreview.loading', { defaultValue: 'Opening PDF…' })}
          </p>
        ) : (
          <div
            className="flex min-w-full w-max flex-col items-center"
            style={{ gap: PAGE_GAP, paddingBlock: PAD_Y, paddingInline: PDF_PAGE_GUTTER / 2 }}
          >
            {pages.map((entry, index) => (
              <EditorPdfPage
                key={index}
                runtime={pdf.runtime}
                page={entry.page}
                zoom={scale}
                cssWidth={layout[index].width}
                cssHeight={layout[index].height}
                scrollRootRef={scrollRef}
                label={t('core:editor.pdfPreview.pageLabel', { page: index + 1, defaultValue: 'Page {{page}}' })}
                onFailed={onPageFailed}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
