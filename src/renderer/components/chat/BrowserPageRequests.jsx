import React, { useEffect, useId, useRef, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import ActionButton from '../ui/ActionButton.jsx'
import Icon from '../ui/Icon.jsx'
import { browserDownloadSize, shortFileName } from './browser-preview-view-model.mjs'

// How long "Saved" stays; the file is in the Downloads menu afterwards.
const SAVED_MS = 6000
const ROW_CLASS = 'border-b border-divider bg-surface px-3 py-2 text-[12px] text-text-primary'

/** A page's question, over the page that waits for it. The rest of the app stays usable. */
export function BrowserPageQuestion({ question, onAnswer }) {
  const { t } = useRendererTranslation(['core'])
  const titleId = useId()
  const detailId = useId()
  const [text, setText] = useState(question.value)
  const firstRef = useRef(null)
  // The keyboard moves here only when it was in the page that asks, never away from the chat.
  useEffect(() => {
    if (!question.focused) return
    firstRef.current?.focus()
    // The page's suggested answer is selected, so typing replaces it.
    firstRef.current?.select?.()
  }, [question.focused])
  const leave = question.type === 'leave'
  const cancellable = question.type !== 'alert'
  const answer = (action) => onAnswer(action, question.id, question.type === 'prompt' && action === 'accept' ? text : undefined)
  const site = question.site || t('core:browserPreview.requests.thisPage', { defaultValue: 'This page' })
  return (
    <div className="absolute inset-0 z-10 flex items-start justify-center overflow-y-auto bg-black/40 p-4" data-browser-page-dialog="">
      <form
        role="alertdialog"
        aria-labelledby={titleId}
        aria-describedby={detailId}
        className="w-full max-w-sm rounded-lg border border-surface-border bg-surface p-4 text-[12px] text-text-primary shadow-lg"
        data-ui="browser-page-question"
        onSubmit={(event) => { event.preventDefault(); answer('accept') }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          answer(cancellable ? 'decline' : 'accept')
        }}
      >
        {leave ? (
          <>
            <p id={titleId} className="font-medium">{t('core:browserPreview.requests.leaveTitle', { defaultValue: 'Leave this page?' })}</p>
            <p id={detailId} className="mt-1 text-text-secondary">{t('core:browserPreview.requests.leaveDetail', { defaultValue: 'Changes you made may not be saved.' })}</p>
          </>
        ) : (
          <p id={titleId} className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words">{question.message}</p>
        )}
        {question.type === 'prompt' ? (
          <input
            ref={firstRef}
            type="text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-labelledby={titleId}
            autoComplete="off"
            className="mt-3 h-7 w-full rounded-md border border-surface-border bg-surface px-2 text-[12px] text-text-primary outline-none focus:border-accent"
          />
        ) : null}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          {/* The page wrote this message, so it is signed with the page's address. ADDOM's own question is not. */}
          {leave ? null : <span id={detailId} title={site} className="mr-auto min-w-0 max-w-[60%] truncate text-[11px] text-text-tertiary">{site}</span>}
          {cancellable ? <ActionButton size="xs" onClick={() => answer('decline')}>{leave ? t('core:browserPreview.requests.stay', { defaultValue: 'Stay' }) : t('core:common.cancel', { defaultValue: 'Cancel' })}</ActionButton> : null}
          <ActionButton ref={question.type === 'prompt' ? undefined : firstRef} type="submit" variant="primary" size="xs">
            {leave ? t('core:browserPreview.requests.leave', { defaultValue: 'Leave' }) : t('core:browserPreview.requests.ok', { defaultValue: 'OK' })}
          </ActionButton>
        </div>
      </form>
    </div>
  )
}

function downloadText(t, download) {
  const name = shortFileName(download.name)
  switch (download.state) {
    case 'waiting': return t('core:browserPreview.requests.saveQuestion', { name, defaultValue: 'Save {{name}}?' })
    case 'saving': return t('core:browserPreview.requests.saving', { name, defaultValue: 'Saving {{name}}…' })
    case 'saved': return t('core:browserPreview.requests.saved', { name, defaultValue: 'Saved {{name}}' })
    default: return t('core:browserPreview.requests.failed', { name, defaultValue: "Couldn't save {{name}}" })
  }
}

function DownloadRow({ download, onAnswer }) {
  const { t, i18n } = useRendererTranslation(['core'])
  const text = downloadText(t, download)
  const size = browserDownloadSize(download.total, i18n?.language)
  const percent = download.total > 0 ? Math.min(100, Math.floor((download.received / download.total) * 100)) : null
  const detail = download.state === 'waiting' ? [size, download.site].filter(Boolean).join(' · ')
    : download.state === 'saving' && percent !== null ? `${percent}%` : ''
  const failed = download.state === 'failed'
  return (
    <div className={`${ROW_CLASS} flex flex-wrap items-center gap-x-3 gap-y-2`} data-ui="browser-page-download" data-state={download.state}>
      <Icon name={failed ? 'warning' : 'download-simple'} size={14} className="shrink-0 text-text-tertiary" aria-hidden="true" />
      <div className="min-w-[9rem] flex-1">
        <p role="status" className="break-words" title={download.name}>{text}</p>
        {detail ? <p className="truncate text-[11px] tabular-nums text-text-tertiary">{detail}</p> : null}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {download.state === 'waiting' ? (
          <>
            <ActionButton size="xs" onClick={() => onAnswer('decline', download.id)}>{t('core:browserPreview.requests.dontSave', { defaultValue: "Don't save" })}</ActionButton>
            <ActionButton size="xs" variant="primary" onClick={() => onAnswer('accept', download.id)}>{t('core:browserPreview.requests.save', { defaultValue: 'Save' })}</ActionButton>
          </>
        ) : null}
        {download.state === 'saved' ? (
          <ActionButton size="xs" onClick={() => onAnswer('show', download.id)}>{t('core:browserPreview.requests.showInFolder', { defaultValue: 'Show in folder' })}</ActionButton>
        ) : null}
        {failed ? (
          <button type="button" onClick={() => onAnswer('dismiss', download.id)}
            aria-label={t('core:common.close', { defaultValue: 'Close' })} title={t('core:common.close', { defaultValue: 'Close' })}
            className="flex size-6 items-center justify-center rounded-md text-text-tertiary outline-none transition-colors hover:bg-surface-panel hover:text-text-primary focus-visible:ring-1 focus-visible:ring-accent">
            <Icon name="x" size={13} />
          </button>
        ) : null}
      </div>
    </div>
  )
}

/** Files the browser's pages want to save, and how saving them went. */
export default function BrowserPageDownloads({ downloads = [], onAnswer }) {
  const [now, setNow] = useState(() => Date.now())
  // A row in use does not leave from under the pointer or the keyboard.
  const [held, setHeld] = useState(false)
  const ends = downloads.filter((entry) => entry.state === 'saved').map((entry) => entry.savedAt + SAVED_MS)
  const nextEnd = Math.min(...ends.filter((end) => end > now))
  useEffect(() => {
    if (held || !Number.isFinite(nextEnd)) return undefined
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, nextEnd - Date.now()) + 20)
    return () => clearTimeout(timer)
  }, [held, nextEnd])
  const rows = downloads.filter((entry) => entry.state !== 'saved' || entry.savedAt + SAVED_MS > now)
  if (!rows.length) return null
  return (
    // Rows of their own above the page: nothing may overlap a native page.
    <div className="max-h-[50%] shrink-0 overflow-y-auto" data-ui="browser-page-downloads"
      onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      {rows.map((download) => <DownloadRow key={download.id} download={download} onAnswer={onAnswer} />)}
    </div>
  )
}
