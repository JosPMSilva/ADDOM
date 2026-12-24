import React, { useEffect, useId, useState } from 'react'
import Icon from '../ui/Icon.jsx'
import ScrollTopFade from '../ui/ScrollTopFade.jsx'
import useAppStore from '../../store/useAppStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { formatRelativeTime } from '../../i18n/formatters.mjs'
import ProjectFileReferenceLink from './ProjectFileReferenceLink.jsx'
import { notifyTaskListChanged, useThreadNotesState } from './use-thread-task-list.mjs'

const CODE_CLASS = 'rounded-[3px] bg-surface-panel px-[1.5px] font-mono text-[0.92em]'
const LINK_CLASS = 'font-mono text-[0.92em] text-accent underline decoration-accent/40 underline-offset-2'
// path/to/file.ext:12 or :12:3, the way notes cite a source.
const PATH_LINE = /^((?:[\w@.-]+[/\\])*[\w@.-]+\.[A-Za-z0-9]+):(\d+)(?::(\d+))?$/
const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|(?:[\w@.-]+[/\\])*[\w@.-]+\.[A-Za-z0-9]+:\d+(?::\d+)?)/g

function PathLine({ text }) {
  const match = PATH_LINE.exec(text)
  if (!match) return <code className={CODE_CLASS}>{text}</code>
  return (
    <ProjectFileReferenceLink filePath={match[1]} line={Number(match[2])} column={match[3] ? Number(match[3]) : undefined}
      label={text} className={LINK_CLASS} fallbackTag="code">
      {text}
    </ProjectFileReferenceLink>
  )
}

function inline(text, keyPrefix) {
  return String(text).split(INLINE).filter(Boolean).map((part, index) => {
    const key = `${keyPrefix}:${index}`
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      const code = part.slice(1, -1)
      return PATH_LINE.test(code) ? <PathLine key={key} text={code} /> : <code key={key} className={CODE_CLASS}>{code}</code>
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={key} className="font-semibold text-text-primary">{part.slice(2, -2)}</strong>
    if (PATH_LINE.test(part)) return <PathLine key={key} text={part} />
    return <React.Fragment key={key}>{part}</React.Fragment>
  })
}

/**
 * A note in the small subset notes use: inline code, bold, path:line links that open the file
 * at that line, and fenced blocks for multi-line snippets. Everything else is plain text.
 */
export function NoteText({ text = '' }) {
  const parts = String(text).split(/```[^\n`]*\n?([\s\S]*?)```/g)
  return parts.map((part, index) => (index % 2 === 1
    ? <pre key={index} className="my-1 overflow-x-auto rounded-md bg-surface-panel px-2 py-1 font-mono text-[0.92em] leading-snug"><code>{part.replace(/\n$/, '')}</code></pre>
    : <React.Fragment key={index}>{inline(part, index)}</React.Fragment>))
}

// Re-renders now and then so "4 min ago" stays true while the view is open.
function useMinuteTick() {
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 60_000)
    return () => clearInterval(timer)
  }, [])
}

/** Pure view of the thread's notes, with per-note delete and Clear notes. */
export function NotesListView({ notes = [], onDelete = null, onClear = null }) {
  const { t } = useRendererTranslation(['core'])
  if (notes.length === 0) {
    return <p className="chat-typo-exec-header-meta text-text-tertiary" data-ui="notes-empty">{t('core:taskList.noNotes')}</p>
  }
  return (
    <>
      <div className="flex items-center justify-between pb-2">
        <p className="chat-typo-exec-header-meta text-text-tertiary">{t('core:taskList.notesScope', { count: notes.length })}</p>
        <button type="button" className="rounded-md px-1 text-[11px] text-text-tertiary hover:text-text-primary"
          onClick={() => onClear?.()} data-ui="notes-clear">
          {t('core:taskList.clearNotes')}
        </button>
      </div>
      <ul className="space-y-1.5" data-ui="notes-list">
        {notes.map((note) => (
          <li key={note.text} className="group relative -mx-1.5 rounded-md py-[5px] pl-1.5 pr-6 chat-typo-exec-row-label text-text-secondary hover:bg-surface-panel/55 focus-within:bg-surface-panel/55">
            <div className="break-words select-text"><NoteText text={note.text} /></div>
            {note.at ? <div className="mt-0.5 text-[10.5px] text-text-tertiary">{formatRelativeTime(note.at, { style: 'narrow', numeric: 'auto' })}</div> : null}
            <button type="button" aria-label={t('core:taskList.deleteNote')} title={t('core:taskList.deleteNote')}
              className="absolute right-1 top-1.5 flex size-[18px] items-center justify-center rounded text-text-tertiary opacity-0 hover:text-text-primary focus-visible:opacity-100 group-hover:opacity-100"
              onClick={() => onDelete?.(note.text)}>
              <Icon name="x" size={12} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

/**
 * Notes the model replaced or dropped, newest first, folded by default. Read-only: they are the
 * model's earlier claims, kept so the user can see what it changed its mind about; the model never reads them.
 */
export function EarlierNotesView({ notes = [] }) {
  const { t } = useRendererTranslation(['core'])
  const [open, setOpen] = useState(false)
  const listId = useId()
  if (notes.length === 0) return null
  return (
    <section className="mt-5" data-ui="notes-earlier">
      <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((value) => !value)}
        className="-mx-1.5 flex w-[calc(100%+0.75rem)] items-center justify-between rounded-md px-1.5 py-1 text-left chat-typo-exec-header-meta text-text-tertiary hover:text-text-primary"
        data-ui="notes-earlier-toggle">
        <span className="flex items-center gap-1">
          <Icon name={open ? 'caret-down' : 'caret-right'} size={11} aria-hidden="true" />
          {t('core:taskList.earlierNotes')}
        </span>
        <span className="tabular-nums">{notes.length}</span>
      </button>
      {open ? (
        <div id={listId}>
          <p className="mt-1 text-[10.5px] text-text-tertiary">{t('core:taskList.earlierNotesHint')}</p>
          <ul className="mt-2 space-y-1.5" data-ui="notes-earlier-list">
            {notes.map((note, index) => (
              <li key={`${note.replacedAt}\n${note.text}\n${index}`} className="-mx-1.5 rounded-md px-1.5 py-[5px] chat-typo-exec-row-label text-text-tertiary">
                <div className="break-words select-text"><NoteText text={note.text} /></div>
                {note.replacedAt ? (
                  <div className="mt-0.5 text-[10.5px]">
                    {t('core:taskList.replacedAt', { time: formatRelativeTime(note.replacedAt, { style: 'narrow', numeric: 'auto' }) })}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

/** The side-panel Notes view of one thread. A delete reaches the model on its next request. */
export default function NotesCompanionView({ view }) {
  useMinuteTick()
  const threadId = String(view?.threadId || '')
  const projectFolder = useAppStore((state) => state.projectFolder) || ''
  const { taskList, earlierNotes } = useThreadNotesState({ threadId, projectFolder })
  const notes = Array.isArray(taskList?.notes) ? taskList.notes : []
  const remove = (payload) => {
    const api = window.addom?.chat
    if (typeof api?.removeTaskNotes !== 'function') return
    void Promise.resolve(api.removeTaskNotes({ threadId, projectFolder, ...payload }))
      .then(() => notifyTaskListChanged(threadId))
      .catch(() => {})
  }
  return (
    <div className="h-full min-h-0 overflow-y-auto px-4 py-3" data-ui="notes-companion" data-scroll-fade-root="">
      <ScrollTopFade inset="-top-3 -mx-4" />
      <NotesListView notes={notes} onDelete={(text) => remove({ text })} onClear={() => remove({ all: true })} />
      <EarlierNotesView notes={earlierNotes} />
    </div>
  )
}
