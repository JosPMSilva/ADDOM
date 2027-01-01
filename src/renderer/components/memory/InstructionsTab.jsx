import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import { formatRelativeCalendarDate } from '../../i18n/formatters.mjs'
import useAppStore from '../../store/useAppStore.js'
import useChatStore from '../../store/useChatStore.js'
import useVaultStore from '../../store/useVaultStore.js'
import useEditorStore from '../../store/useEditorStore.js'
import { instructionChangeLines } from '../instruction-approval-view.mjs'
import {
  afterInstructionSave, followDisk, instructionFilePill, instructionFileReadError, instructionFileView, instructionLastChange, instructionLoad,
  instructionSaveError, isDirty, openedFile,
} from './instruction-files-view.mjs'

const MEMORY_BUTTON_CLASS = 'inline-flex min-h-7 items-center gap-1.5 rounded-md border border-surface-border bg-surface px-2.5 text-[12px] text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40'
const MEMORY_PRIMARY_BUTTON_CLASS = 'inline-flex min-h-7 items-center gap-1.5 rounded-md bg-primary-fill px-2.5 text-[12px] font-medium text-on-primary transition-colors hover:bg-primary-fill-hover disabled:cursor-not-allowed disabled:opacity-40'

const GHOST_BUTTON_CLASS = 'inline-flex min-h-7 items-center rounded-md px-2.5 text-[12px] text-text-secondary transition-colors hover:bg-surface-border/35 hover:text-text-primary'
// Every line of the left list starts 20px in, under the first tab's label.
const GROUP_CLASS = 'px-5 pb-1 pt-4 text-[11.5px] text-text-subtle'

// Unsaved text is kept per project, so a project switch never drops it.
const editorId = (key, projectId) => (key === 'global' ? 'global' : `${projectId}:${key}`)

const FILE_TEXT = {
  global: { name: 'ADDOM.md', title: ['titleGlobal', 'ADDOM.md · all projects'], meta: ['metaGlobal', 'Your rules for every project'] },
  agents: { name: 'AGENTS.md', title: ['titleAgents', 'AGENTS.md · this project'], meta: ['metaAgents', 'Read by other coding tools too'] },
  project: { name: 'ADDOM.md', title: ['titleProject', 'ADDOM.md · this project'], meta: ['metaProject', 'Your rules for this project'] },
}

function useWhen() {
  const locale = useRendererFormattingLocale()
  return useCallback((at) => {
    if (!at) return ''
    const date = new Date(at)
    const today = new Date()
    if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString(locale || undefined, { hour: 'numeric', minute: '2-digit' })
    return formatRelativeCalendarDate(at, { locale, maxRelativeDays: 1, relativeStyle: 'long', month: 'short', day: 'numeric' })
  }, [locale])
}

function useNumber() {
  const locale = useRendererFormattingLocale()
  return useMemo(() => ({
    count: new Intl.NumberFormat(locale || undefined),
    share: new Intl.NumberFormat(locale || undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  }), [locale])
}

function FileRow({ file, editor, selected, onSelect, t, when }) {
  const text = FILE_TEXT[file.key]
  const view = instructionFileView(file, editor?.opened, editor?.state)
  const pill = view === 'editor' || view === 'conflict' ? instructionFilePill(file) : null
  const large = file.exists && file.lines > (file.warnLines || Infinity)
  let meta = t(`core:memoryPanel.instructions.${text.meta[0]}`, { defaultValue: text.meta[1] })
  if (view === 'deleted') meta = t('core:memoryPanel.instructions.metaDeleted', { defaultValue: 'Deleted outside ADDOM · {{time}}', time: when(editor?.noticedAt) })
  else if (view === 'error') meta = t('core:memoryPanel.instructions.metaError', { defaultValue: "ADDOM can't read it" })
  else if (!file.exists && view !== 'editor') meta = t('core:memoryPanel.instructions.metaMissing', { defaultValue: 'Not created' })
  return (
    <button
      type="button"
      data-ui="instruction-file-row"
      data-file={file.key}
      aria-current={selected ? 'true' : undefined}
      onClick={() => onSelect(file.key)}
      className={`mx-2 my-px grid w-[calc(100%-1rem)] gap-0.5 rounded-lg px-3 py-1.5 text-left transition-colors ${selected ? 'bg-surface-selected' : 'hover:bg-surface-panel-alt'}`}
    >
      <span className="text-[13px] font-medium text-text-primary">
        {text.name}
        {isDirty(editor?.opened) && <span className="ml-1 text-text-muted" aria-label={t('core:memoryPanel.instructions.unsavedMark', { defaultValue: 'unsaved' })}>•</span>}
        {large
          ? <Pill tone="warn">{t('core:memoryPanel.instructions.pill.large', { defaultValue: 'large' })}</Pill>
          : pill && <Pill tone={pill[2]}>{t(`core:memoryPanel.instructions.pill.${pill[0]}`, { defaultValue: pill[1] })}</Pill>}
      </span>
      <span className={`text-[11.5px] ${selected ? 'text-text-muted' : 'text-text-subtle'}`}>{meta}</span>
    </button>
  )
}

function Pill({ tone, children }) {
  return (
    <span className={`ml-1.5 inline-block rounded-full border px-1.5 align-[1px] text-[10.5px] font-normal leading-4 ${tone === 'warn' ? 'border-warning-border text-warning' : 'border-surface-border text-text-secondary'}`}>
      {children}
    </span>
  )
}

function LoadMeter({ load, t, number }) {
  const { files, tokens, room, share, warnShare, over } = instructionLoad(load)
  if (!files) {
    return <p className="px-5 text-[12px] font-medium text-text-primary">{t('core:memoryPanel.instructions.loadNone', { defaultValue: 'Next reply: no instruction files' })}</p>
  }
  return (
    <div data-ui="instruction-load" className="px-5">
      <p className="text-[12px] font-medium text-text-primary" title={t('core:memoryPanel.instructions.loadIncludes', { defaultValue: 'With the lines ADDOM adds around the files for the model.' })}>
        {t(files === 1 ? 'core:memoryPanel.instructions.loadOne' : 'core:memoryPanel.instructions.loadOther', {
          defaultValue: files === 1 ? 'Next reply: 1 file, {{tokens}} tokens' : 'Next reply: {{count}} files, {{tokens}} tokens',
          count: files, tokens: number.count.format(tokens),
        })}
      </p>
      {room > 0 && share !== null && (
        <>
          <div className="relative mb-1.5 mt-2 h-1 overflow-hidden rounded-sm bg-surface-panel" aria-hidden="true">
            <span className={`absolute inset-y-0 left-0 ${over ? 'bg-warning' : 'bg-accent'}`} style={{ width: `${Math.min(100, warnShare > 0 ? (share / warnShare) * 100 : 0)}%` }} />
          </div>
          <p className="text-[11.5px] text-text-muted">
            {t('core:memoryPanel.instructions.loadShare', {
              defaultValue: '{{share}}% of the space before compaction', share: number.share.format(share * 100),
            })}
            <span className="block first-letter:uppercase">
              {t('core:memoryPanel.instructions.loadWarn', {
                defaultValue: 'warns at {{warn}}%', warn: number.count.format(Math.round(warnShare * 100)),
              })}
            </span>
          </p>
        </>
      )}
    </div>
  )
}

function OrderNote({ present, t }) {
  const item = (on, key, text) => (
    <li className={`my-0.5 ${on ? 'text-text-secondary' : ''}`}>
      {t(`core:memoryPanel.instructions.order.${key}`, { defaultValue: text })}
      {!on && t('core:memoryPanel.instructions.order.none', { defaultValue: ' · none' })}
    </li>
  )
  return (
    <div className="mt-4 border-t border-divider px-5 py-4 text-[11.5px] leading-[1.55] text-text-subtle">
      <p className="text-[12px] font-medium text-text-primary">{t('core:memoryPanel.instructions.order.intro', { defaultValue: 'When rules conflict, the first one wins:' })}</p>
      <ol className="my-2 list-inside list-decimal">
        {item(true, 'chat', 'What you say in the chat')}
        {item(present.project, 'project', "This project's ADDOM.md")}
        {item(present.agents, 'agents', 'AGENTS.md')}
        {item(present.global, 'global', 'ADDOM.md for all projects')}
      </ol>
      <p>{t('core:memoryPanel.instructions.order.permissions', { defaultValue: "These files guide the model. They don't allow or block actions; permissions do." })}</p>
    </div>
  )
}

function Note({ tone, children, actions }) {
  return (
    <div role="status" className={`mx-4 mb-3 flex items-center gap-2.5 rounded-lg px-3 py-[9px] text-[12.5px] text-text-primary ${tone === 'warn' ? 'bg-warning-bg' : 'bg-danger-bg'}`}>
      <span aria-hidden="true" className={tone === 'warn' ? 'text-warning' : 'text-danger'}>{tone === 'warn' ? '▲' : '●'}</span>
      <span className="min-w-0 flex-1">{children}</span>
      {actions && <span className="flex shrink-0 gap-1.5">{actions}</span>}
    </div>
  )
}

function gitFact(file, t) {
  if (file.key === 'global') return t('core:memoryPanel.instructions.git.global', { defaultValue: 'Stored locally and sent to the selected model' })
  const state = file.git?.state
  if (state === 'no_repository') return t('core:memoryPanel.instructions.git.noRepository', { defaultValue: 'Not in a git repository' })
  if (file.key === 'project') {
    if (state === 'ignored') {
      return (
        <>
          {t('core:memoryPanel.instructions.git.keptOut', { defaultValue: 'Kept out of git' })}
          {file.git?.source && <> (<span className="font-mono">{file.git.source}</span>)</>}
        </>
      )
    }
    if (state === 'tracked') return t('core:memoryPanel.instructions.git.projectTracked', { defaultValue: 'Tracked by git: anyone with the repository gets it' })
    if (state === 'untracked') return t('core:memoryPanel.instructions.git.projectUntracked', { defaultValue: 'Not ignored by git' })
  }
  if (file.key === 'agents') {
    if (state === 'tracked') return t('core:memoryPanel.instructions.git.agentsTracked', { defaultValue: 'Tracked by git · shared with your team' })
    if (state === 'untracked') return t('core:memoryPanel.instructions.git.agentsUntracked', { defaultValue: 'Not committed yet' })
    if (state === 'ignored') return t('core:memoryPanel.instructions.git.agentsIgnored', { defaultValue: 'Ignored by git' })
  }
  return null
}

function LastChange({ file, t, when }) {
  const change = instructionLastChange(file.lastChange)
  const requestOpenThread = useAppStore((s) => s.requestOpenThread)
  if (!change) return null
  if (change.kind === 'outside') return <span>{t('core:memoryPanel.instructions.last.outside', { defaultValue: 'Last change: edited outside ADDOM' })}</span>
  if (change.kind === 'user') return <span>{t('core:memoryPanel.instructions.last.user', { defaultValue: 'Last change: you, {{time}}, in this panel', time: when(change.at) })}</span>
  if (!change.target) return <span>{t('core:memoryPanel.instructions.last.model', { defaultValue: 'Last change: the model, {{time}}', time: when(change.at) })}</span>
  return (
    <button
      type="button"
      data-ui="instruction-last-change"
      onClick={() => requestOpenThread(change.target)}
      title={t('core:memoryPanel.instructions.last.threadTitle', { defaultValue: 'Opens the thread where this change was made. You can see it and undo it there.' })}
      className="text-left text-text-secondary underline decoration-surface-border underline-offset-[3px] hover:text-text-primary hover:decoration-text-secondary"
    >
      {t('core:memoryPanel.instructions.last.modelThread', {
        defaultValue: 'Last change: the model, {{time}}, in "{{thread}}" ›', time: when(change.at), thread: change.threadTitle,
      })}
    </button>
  )
}

function TextEditor({ value, onChange, onSave, label, readOnly, autoFocus = false }) {
  return (
    <div className="mx-4 min-h-0 flex-1 overflow-y-auto rounded-lg border border-surface-border bg-surface-raised font-mono text-[12.5px] leading-5">
      <div className="relative min-h-full">
        {/* The same text, unseen, gives each line its height, so a wrapped line keeps its one number. */}
        <div aria-hidden="true" className="absolute inset-y-0 left-0 w-12 border-r border-divider" />
        <div aria-hidden="true" className="pointer-events-none select-none py-3">
          {value.split('\n').map((line, index) => (
            <div key={index} className="flex">
              <span className="w-12 shrink-0 pr-2.5 text-right text-[12px] text-text-muted">{index + 1}</span>
              <span className="invisible min-w-0 flex-1 whitespace-pre-wrap px-3.5 [overflow-wrap:anywhere]">{line || ' '}</span>
            </div>
          ))}
        </div>
        <textarea
          data-ui="instruction-editor"
          aria-label={label}
          spellCheck={false}
          autoFocus={autoFocus}
          aria-keyshortcuts="Control+S Meta+S"
          onKeyDown={(event) => {
            if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return
            event.preventDefault()
            onSave()
          }}
          value={value}
          readOnly={readOnly}
          onChange={(event) => onChange(event.target.value)}
          className="absolute inset-y-0 left-12 right-0 block h-full w-[calc(100%-3rem)] resize-none overflow-hidden whitespace-pre-wrap bg-transparent px-3.5 py-3 text-text-primary outline-none [overflow-wrap:anywhere]"
        />
      </div>
    </div>
  )
}

function ChangeLines({ before, after, t }) {
  const { lines } = instructionChangeLines(before, after)
  return (
    <div className="mx-4 mb-3 max-h-56 overflow-auto rounded-lg border border-surface-border font-mono text-[12px] leading-[19px]">
      <p className="px-3.5 py-1 font-sans text-[11.5px] text-text-muted">{t('core:memoryPanel.instructions.bothCaption', { defaultValue: 'On disk (−) and your edits (+)' })}</p>
      {lines.map((line, index) => (
        <div key={index} className={`whitespace-pre-wrap px-3.5 ${line.type === 'added' ? 'bg-success-bg' : 'bg-danger-bg'}`}>
          {line.type === 'added' ? '+ ' : '− '}{line.text}
        </div>
      ))}
    </div>
  )
}

function EmptyFile({ fileKey, t, onCreate }) {
  const copy = {
    project: ['No ADDOM.md in this project yet', 'Write rules that every thread in this project should follow: commands, conventions, things to avoid.',
      ['It is kept out of git: ADDOM adds it to this repository\'s exclude file before writing it.', 'For rules your team shares, use AGENTS.md instead.'], 'Create ADDOM.md'],
    agents: ['No AGENTS.md in this project yet', 'Write rules for anyone working on this project: your team, ADDOM, and other coding tools that read AGENTS.md.',
      ['It is meant to be committed: ADDOM does not keep it out of git.', "For rules only you need, use this project's ADDOM.md."], 'Create AGENTS.md'],
    global: ['No ADDOM.md for all projects yet', 'Write rules every project should follow: how you like answers, tools you always use, things to avoid.',
      ['ADDOM stores this file locally and sends its contents to the models you use, including cloud providers.', 'Project files win over it when they disagree.'], 'Create ADDOM.md'],
  }[fileKey]
  const k = (part) => `core:memoryPanel.instructions.empty.${fileKey}.${part}`
  return (
    <div data-ui="instruction-empty" className="max-w-[560px] px-4 py-[26px]">
      <h3 className="mb-1.5 text-[14px] font-semibold text-text-primary">{t(k('title'), { defaultValue: copy[0] })}</h3>
      <p className="mb-2.5 text-[13px] text-text-secondary">{t(k('body'), { defaultValue: copy[1] })}</p>
      <ul className="mb-4 list-disc pl-[18px] text-[13px] text-text-secondary">
        <li>{t(k('point1'), { defaultValue: copy[2][0] })}</li>
        <li>{t(k('point2'), { defaultValue: copy[2][1] })}</li>
        <li>{t('core:memoryPanel.instructions.empty.keepShort', { defaultValue: 'Each reply carries the whole file, so keep it short.' })}</li>
      </ul>
      <button type="button" onClick={onCreate} className={MEMORY_PRIMARY_BUTTON_CLASS}>{t(k('create'), { defaultValue: copy[3] })}</button>
    </div>
  )
}

// The Memory panel's Instructions tab. `tabs` is the page's view switcher, drawn in this tab's own
// list header so the column border runs through it.
export default function InstructionsTab({ tabs, active }) {
  const { t } = useRendererTranslation(['core'])
  const when = useWhen()
  const number = useNumber()
  const { projectFolder, projectId, threadId } = useAppStore(useShallow((s) => ({
    projectFolder: s.projectFolder, projectId: s.activeProjectId || '', threadId: s.activeThreadId || '',
  })))
  const { providerId, model } = useChatStore(useShallow((s) => ({ providerId: s.selectedProvider || '', model: s.selectedModel || '' })))
  const authMethod = useVaultStore((s) => String(s.providers?.find((p) => p.id === providerId)?.authMethod || '').toLowerCase())
  const projectName = String(projectFolder || '').split(/[\\/]/).filter(Boolean).pop() || ''

  const [data, setData] = useState(null)
  const [selected, setSelected] = useState('project')
  const [editors, setEditors] = useState({})
  const [showBoth, setShowBoth] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [savedId, setSavedId] = useState('')
  const latestRead = useRef(0)
  const pendingSave = useRef(null)

  const scope = useMemo(() => ({ projectId, threadId }), [projectId, threadId])

  const refresh = useCallback(async () => {
    const request = ++latestRead.current
    const result = await window.addom?.instructions?.read({ ...scope, providerId, model, authMethod })
    if (!result?.files || request !== latestRead.current) return
    const now = Date.now()
    const pendingId = pendingSave.current
    setEditors(all => {
      const next = { ...all }
      for (const file of result.files) {
        if (file.available === false || file.error) continue
        const id = editorId(file.key, scope.projectId)
        if (id === pendingId) continue
        const before = next[id]
        const followed = followDisk(before?.opened, file)
        next[id] = { ...followed, noticedAt: followed.state === before?.state ? before?.noticedAt : now }
      }
      return next
    })
    setData(result)
  }, [scope, providerId, model, authMethod])

  const currentRefresh = useRef(refresh)
  useEffect(() => {
    currentRefresh.current = refresh
    if (active) void refresh()
    else latestRead.current++
  }, [active, refresh])
  useEffect(() => window.addom?.instructions?.onUpdated?.(() => { void refresh() }), [refresh])
  useEffect(() => {
    if (!active) return undefined
    const onFocus = () => { void refresh() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [active, refresh])

  const files = useMemo(() => {
    const byKey = Object.fromEntries((data?.files || []).map((file) => [file.key, { ...file, warnLines: data?.load?.warnLines }]))
    return byKey
  }, [data])
  const projectAvailable = files.project?.available !== false && Boolean(projectFolder)
  const selectedKey = !projectAvailable && selected !== 'global' ? 'global' : selected
  const file = files[selectedKey]
  const id = editorId(selectedKey, projectId)
  const editor = editors[id]
  const view = file ? instructionFileView(file, editor?.opened, editor?.state) : 'loading'

  const setOpened = (opened, state = 'clean') => setEditors((all) => ({ ...all, [id]: { ...all[id], opened, state } }))
  const select = (key) => { setSelected(key); setShowBoth(false); setSaveError('') }

  const save = async (expectedRevision) => {
    if (!editor?.opened || pendingSave.current || file.linked) return
    pendingSave.current = id
    setSaving(true)
    setSaveError('')
    const content = editor.opened.draft ?? editor.opened.text
    let result
    try {
      result = await window.addom?.instructions?.save({ ...scope, key: selectedKey, content, expectedRevision })
    } catch {
      result = { error: 'save_failed' }
    } finally {
      pendingSave.current = null
      setSaving(false)
    }
    if (result?.ok) {
      setSavedId(id)
      setEditors(all => ({ ...all, [id]: afterInstructionSave(all[id].opened, content, result.revision) }))
      setShowBoth(false)
      void currentRefresh.current()
      return
    }
    if (result?.error === 'conflict') {
      setEditors((all) => ({ ...all, [id]: { ...all[id], state: result.current?.exists ? 'conflict' : 'deleted', disk: result.current, noticedAt: Date.now() } }))
      return
    }
    const failure = instructionSaveError(result)
    setSaveError(failure.message || t(`core:memoryPanel.instructions.save.${failure.key}`, { defaultValue: {
      saveNotKeptOut: 'ADDOM cannot keep this file out of git, so nothing was written.',
      saveTooLarge: 'The file is over 4 MiB, so nothing was written.',
      saveOutsideFolder: 'The file is a link to a file outside its folder, so nothing was written.',
      saveLinked: 'This file is a symbolic link. Edit its target directly.',
      saveNoProject: 'Open a project to save this file.',
    }[failure.key] || 'ADDOM could not save the file.' }))
  }

  const openInEditor = () => {
    if (!projectFolder || !file?.path) return
    void useEditorStore.getState().openFileAtLocation(projectFolder, file.path, undefined, undefined, { source: 'memory_instructions' })
    useAppStore.getState().setActivePanel('editor')
  }

  const present = { global: Boolean(files.global?.exists), agents: Boolean(files.agents?.exists), project: Boolean(files.project?.exists) }
  const title = t(`core:memoryPanel.instructions.${FILE_TEXT[selectedKey].title[0]}`, { defaultValue: FILE_TEXT[selectedKey].title[1] })
  const pathLabel = selectedKey === 'global'
    ? t('core:memoryPanel.instructions.globalPath', { defaultValue: "ADDOM's data folder" })
    : `${projectName}/${FILE_TEXT[selectedKey].name}`
  const pathSuffix = view === 'missing' ? t('core:memoryPanel.instructions.notCreated', { defaultValue: ' · not created' })
    : view === 'deleted' ? t('core:memoryPanel.instructions.deletedSuffix', { defaultValue: ' · deleted' }) : ''
  const opened = editor?.opened
  const dirty = isDirty(opened)
  const canSave = dirty && !saving && !file?.linked && view !== 'conflict' && view !== 'deleted'
  const load = instructionLoad(data?.load)
  const fileLabel = `${title}`

  const footerText = view === 'deleted'
    ? t('core:memoryPanel.instructions.footer.notOnDisk', { defaultValue: 'Unsaved edits · not on disk' })
    : dirty
      ? t('core:memoryPanel.instructions.footer.unsaved', { defaultValue: 'Unsaved edits' })
      : savedId !== id || (opened && !opened.exists)
        ? ''
        : selectedKey === 'global'
        ? t('core:memoryPanel.instructions.footer.savedGlobal', { defaultValue: 'Saved. Threads get the change at their next message.' })
        : t('core:memoryPanel.instructions.footer.savedProject', { defaultValue: 'Saved. Threads in this project get the change at their next message.' })

  return (
    <div data-ui="memory-instructions" className="grid h-full min-h-0 grid-cols-[280px_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col border-r border-divider">
        <div data-surface-region="header" className="flex h-panel-header shrink-0 items-center border-b border-divider">{tabs}</div>
        <div className="min-h-0 flex-1 overflow-y-auto" role="tabpanel" id="memory-instructions-view" aria-labelledby="memory-instructions-tab">
          <p className={GROUP_CLASS}>{t('core:memoryPanel.instructions.groupAll', { defaultValue: 'All projects' })}</p>
          {files.global && <FileRow file={files.global} editor={editors.global} selected={selectedKey === 'global'} onSelect={select} t={t} when={when} />}
          <p className={GROUP_CLASS}>{t('core:memoryPanel.instructions.groupProject', { defaultValue: 'This project' })}</p>
          {projectAvailable
            ? ['agents', 'project'].map((key) => files[key] && (
              <FileRow key={key} file={files[key]} editor={editors[editorId(key, projectId)]} selected={selectedKey === key} onSelect={select} t={t} when={when} />
            ))
            : <p className="px-5 py-1 text-[11.5px] text-text-muted">{t('core:memoryPanel.instructions.noProject', { defaultValue: 'Open a project to see its files.' })}</p>}
          {data && <div className="mt-4 border-t border-divider pt-4"><LoadMeter load={data.load} t={t} number={number} /></div>}
          <OrderNote present={present} t={t} />
        </div>
      </aside>

      <section data-ui="instruction-detail" aria-label={title} className="flex min-h-0 min-w-0 flex-col overflow-hidden">
        <div data-surface-region="header" className="mb-3.5 flex h-panel-header shrink-0 items-center gap-3 border-b border-divider pl-4 pr-2">
          <div className="flex min-w-0 flex-1 items-baseline gap-2.5 overflow-hidden whitespace-nowrap">
            <h2 className="font-display text-[12px] font-medium text-text-secondary">{title}</h2>
            <span className="truncate font-mono text-[11px] text-text-muted">{pathLabel}{pathSuffix}</span>
          </div>
          {selectedKey !== 'global' && file?.exists && ['editor', 'conflict'].includes(view) && (
            <button type="button" onClick={openInEditor} className={GHOST_BUTTON_CLASS}>
              {t('core:memoryPanel.instructions.openInEditor', { defaultValue: 'Open in editor' })}
            </button>
          )}
        </div>

        {view === 'error' && (() => {
          const [key, text] = instructionFileReadError(file)
          return <Note tone="danger">{t(`core:memoryPanel.instructions.readError.${key}`, { defaultValue: text })}</Note>
        })()}

        {view === 'missing' && (
          <EmptyFile fileKey={selectedKey} t={t} onCreate={() => setOpened({ ...openedFile(file), draft: '' })} />
        )}

        {['editor', 'conflict', 'deleted'].includes(view) && opened && (
          <>
            {view !== 'deleted' && file.exists && (
              <div className="flex flex-wrap gap-x-[18px] gap-y-1 px-4 pb-3 text-[11.5px] text-text-secondary">
                <span><b className="font-medium text-text-primary">{number.count.format(file.lines)}</b> {file.lines === 1 ? t('core:memoryPanel.instructions.lineOne', { defaultValue: 'line' }) : t('core:memoryPanel.instructions.lines', { defaultValue: 'lines' })}</span>
                <span><b className="font-medium text-text-primary">{number.count.format(file.tokens)}</b> {t('core:memoryPanel.instructions.tokens', { defaultValue: 'tokens' })}</span>
                {gitFact(file, t) && <span>{gitFact(file, t)}</span>}
                <LastChange file={file} t={t} when={when} />
              </div>
            )}
            {file.linked && <Note tone="warn">{t('core:memoryPanel.instructions.save.saveLinked', { defaultValue: 'This file is a symbolic link. Edit its target directly.' })}</Note>}
            {view === 'conflict' && (
              <Note
                tone="danger"
                actions={(
                  <>
                    <button type="button" className={MEMORY_BUTTON_CLASS} aria-pressed={showBoth} onClick={() => setShowBoth((v) => !v)}>
                      {t('core:memoryPanel.instructions.conflict.showBoth', { defaultValue: 'Show both' })}
                    </button>
                    <button type="button" className={MEMORY_BUTTON_CLASS} onClick={() => { setOpened(openedFile(editor.disk || file)); setShowBoth(false) }}>
                      {t('core:memoryPanel.instructions.conflict.discard', { defaultValue: 'Discard mine' })}
                    </button>
                    <button type="button" className={MEMORY_PRIMARY_BUTTON_CLASS} disabled={saving || file.linked} onClick={() => save((editor.disk || file).revision)}>
                      {t('core:memoryPanel.instructions.conflict.overwrite', { defaultValue: 'Overwrite' })}
                    </button>
                  </>
                )}
              >
                {(editor.disk || file).lastChange?.actor === 'model'
                  ? t('core:memoryPanel.instructions.conflict.byModel', { defaultValue: 'The model changed the file after you opened it ({{time}}). Your edits are not saved.', time: when(editor.noticedAt) })
                  : t('core:memoryPanel.instructions.conflict.outside', { defaultValue: 'The file changed on disk after you opened it (edited outside ADDOM, {{time}}). Your edits are not saved.', time: when(editor.noticedAt) })}
              </Note>
            )}
            {view === 'conflict' && showBoth && <ChangeLines before={(editor.disk || file).text || ''} after={opened.draft ?? ''} t={t} />}
            {view === 'deleted' && (
              <Note
                tone="danger"
                actions={(
                  <>
                    <button type="button" className={MEMORY_BUTTON_CLASS} onClick={() => setOpened(openedFile(file))}>
                      {t('core:memoryPanel.instructions.deleted.discard', { defaultValue: 'Discard' })}
                    </button>
                    <button type="button" className={MEMORY_PRIMARY_BUTTON_CLASS} disabled={saving} onClick={() => save(file.revision)}>
                      {t('core:memoryPanel.instructions.deleted.create', { defaultValue: 'Create again' })}
                    </button>
                  </>
                )}
              >
                {t('core:memoryPanel.instructions.deleted.text', { defaultValue: 'The file was deleted outside ADDOM at {{time}}. Threads stop following it at their next message. Your unsaved edits are still here.', time: when(editor.noticedAt) })}
              </Note>
            )}
            {load.over && view === 'editor' && (
              <Note tone="warn">
                {t('core:memoryPanel.instructions.tooBig', {
                  defaultValue: 'These files are now {{share}}% of the space before this thread compacts. Each edit sends them whole again. Move details the model rarely needs into other files it can read when it needs them.',
                  share: number.share.format(load.share * 100),
                })}
              </Note>
            )}
            <TextEditor key={id} autoFocus={!opened.exists} onSave={() => { if (canSave) void save(opened.revision) }} readOnly={file.linked} value={opened.draft ?? opened.text} label={fileLabel} onChange={(text) => setOpened({ ...opened, draft: text }, editor?.state || 'clean')} />
            <div className="flex items-center gap-2 px-4 pb-4 pt-3">
              <span role="status" className={`min-w-0 flex-1 text-[11.5px] ${saveError ? 'text-danger' : 'text-text-muted'}`}>{saveError || footerText}</span>
              {view !== 'deleted' && (
                <>
                  <button type="button" className={MEMORY_BUTTON_CLASS} disabled={!dirty && opened.exists} onClick={() => { setOpened({ ...opened, draft: null }); setSaveError('') }}>
                    {t('core:memoryPanel.instructions.revert', { defaultValue: 'Revert' })}
                  </button>
                  <button type="button" className={MEMORY_PRIMARY_BUTTON_CLASS} disabled={!canSave} onClick={() => save(opened.revision)}>
                    {t('core:memoryPanel.instructions.save.button', { defaultValue: 'Save' })}
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
