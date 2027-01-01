import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Icon from '../ui/Icon.jsx'
import useAppStore from '../../store/useAppStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { CHAT_COMPANION_JOBS } from './chat-companion-state.mjs'
import { useBackgroundJobCounts } from './use-background-job-counts.mjs'
import { useShowTurnChanges } from './use-show-turn-changes.mjs'
import { summarizeTurnFileChanges } from './turn-file-changes.mjs'
import { useThreadTaskList } from './use-thread-task-list.mjs'

// The task in progress spins only while a turn runs. Once the turn has ended it shows as paused, a
// different shape from the spinner, so a task left open never reads as still being worked on.
export function TaskStatusMark({ status, running = true }) {
  if (status === 'completed') {
    // Filled, so done reads apart from pending at a glance; the row text stays muted, never struck.
    return (
      <span className="mt-[0.2em] inline-flex h-[14px] w-[14px] shrink-0 items-center justify-center rounded-full bg-text-tertiary/70 text-surface" aria-hidden="true">
        <Icon name="check" size={10} />
      </span>
    )
  }
  if (status === 'in_progress') {
    return running
      ? <SyncedSpinner size={14} className="mt-[0.2em] shrink-0 text-accent" />
      : <Icon name="circle-pause" size={14} className="mt-[0.2em] shrink-0 text-text-tertiary" aria-hidden="true" />
  }
  return <Icon name="circle-dashed" size={14} className="mt-[0.2em] shrink-0 text-text-tertiary" aria-hidden="true" />
}

// Every spinner in the dock turns in step: each starts at the angle the shared one-second clock is at,
// so a task reopened later does not spin out of phase with the others. It mounts when it starts to
// spin, so the offset read here matches the moment its animation begins.
const SPIN_MS = 1000
function SyncedSpinner({ size, className }) {
  const [delay] = useState(() => `-${Math.round(performance.now() % SPIN_MS)}ms`)
  return <Icon name="circle-notch" size={size} className={`${className} animate-spin motion-reduce:animate-none`} style={{ animationDelay: delay }} aria-hidden="true" />
}

const ROW_TEXT = { completed: 'text-text-tertiary', in_progress: 'text-text-primary' }
const PEEK_DELAY_MS = 200

/**
 * The thread's task list, docked above the composer, with the notes count beside it.
 * Collapsed: one line, "Tasks 1/3 · <task in progress>". Hovering or focusing it peeks at the list
 * (a few pixels of the first task), which says it opens without a control; a click opens the list
 * below the line, between it and the composer. The line never moves sideways and the composer never
 * moves: the dock grows upward. The notes count opens the
 * thread's Notes in the side panel, and closes them when they are on screen.
 * Pure view: the ComposerTaskDock wrapper reads the list and the side panel state.
 */
export function TaskDockView({ taskList = null, onToggleNotes = null, running = true, commandCount = 0, onOpenCommands = null, files = null, besideAddButton = false }) {
  const { t } = useRendererTranslation(['core'])
  const tasks = Array.isArray(taskList?.tasks) ? taskList.tasks : []
  const notes = Array.isArray(taskList?.notes) ? taskList.notes : []
  const [open, setOpen] = useState(false)
  const [peekOff, setPeekOff] = useState(false)
  const [toggleFocusVisible, setToggleFocusVisible] = useState(false)
  const dockRef = useRef(null)
  const listRef = useRef(null)
  const listId = useId()
  const hasTasks = tasks.length > 0

  // A list that ends (or a thread without one) folds the dock.
  useEffect(() => {
    if (!hasTasks) {
      setOpen(false)
      setToggleFocusVisible(false)
    }
  }, [hasTasks])

  // Hover is tracked here, not with CSS :hover: while the dock grows and shrinks under the pointer,
  // Chromium can leave :hover stale (seen live: the element under the pointer was the dock, yet the
  // dock did not match :hover). Each pointer move is checked against the dock's box as it is now.
  // After a collapse the peek stays off until the pointer is really outside the dock.
  // The peek waits for the pointer to rest on the dock (PEEK_DELAY_MS), so passing over it on the way
  // to the composer or the timeline does not set it off; leaving ends it at once.
  // The box is read once per frame, not per pointer event: a streaming timeline keeps the layout
  // dirty, and each read would force it.
  const [hovered, setHovered] = useState(false)
  useEffect(() => {
    let timer = 0
    let frame = 0
    let pointer = null
    const leave = () => { window.clearTimeout(timer); timer = 0; setHovered(false) }
    const check = () => {
      frame = 0
      const box = dockRef.current?.getBoundingClientRect()
      if (!box || !pointer) return
      const inside = pointer.x >= box.left && pointer.x <= box.right && pointer.y >= box.top && pointer.y <= box.bottom
      if (!inside) setPeekOff(false)
      // The companion buttons open other views. Keep the dock still while targeting them.
      if (!inside || pointer.target?.closest?.('.composer-task-dock-actions')) { leave(); return }
      if (!timer) timer = window.setTimeout(() => { timer = 0; setHovered(true) }, PEEK_DELAY_MS)
    }
    const onMove = (event) => {
      pointer = { x: event.clientX, y: event.clientY, target: event.target }
      if (!frame) frame = window.requestAnimationFrame(check)
    }
    const onOut = (event) => {
      if (event.relatedTarget) return
      // The pointer left the window: a frame still waiting must not read its last place as a hover.
      window.cancelAnimationFrame(frame); frame = 0; pointer = null
      leave(); setPeekOff(false)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('pointerout', onOut)
    return () => {
      window.clearTimeout(timer)
      window.cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerout', onOut)
    }
  }, [])

  // Opening shows the task in progress; the list scrolls itself, never the page.
  useLayoutEffect(() => {
    const list = listRef.current
    if (!open || !list) return
    const active = list.querySelector('[data-task-status="in_progress"]')
    if (active && active.offsetTop + active.offsetHeight > list.clientHeight) list.scrollTop = active.offsetTop - list.clientHeight / 2
  }, [open])

  if (!hasTasks && notes.length === 0 && commandCount === 0 && !(files?.fileCount > 0)) return null
  const done = tasks.filter((task) => task.status === 'completed').length
  const active = tasks.find((task) => task.status === 'in_progress') || tasks.find((task) => task.status === 'pending')

  const toggle = () => {
    if (!hasTasks) return
    const next = !open
    setOpen(next)
    setPeekOff(!next)
  }

  return (
    <div
      ref={dockRef}
      className="composer-task-dock"
      data-ui="composer-task-dock"
      data-open={open ? 'true' : 'false'}
      data-peek={peekOff ? 'off' : undefined}
      data-hover={hovered ? 'true' : undefined}
      data-toggle-focus-visible={toggleFocusVisible ? 'true' : undefined}
      data-has-tasks={hasTasks ? 'true' : 'false'}
      data-add-button-column={besideAddButton ? 'true' : undefined}
      onClick={(event) => { if (!event.target.closest?.('.composer-task-dock-actions, [data-ui="composer-task-list"]')) toggle() }}
    >
      <div className="composer-task-dock-head chat-typo-exec-header-meta text-text-secondary">
        {hasTasks ? (
          <button
            type="button"
            className="composer-task-dock-toggle"
            aria-expanded={open}
            aria-controls={listId}
            onPointerDown={() => setToggleFocusVisible(false)}
            onFocus={(event) => setToggleFocusVisible(Boolean(event.currentTarget?.matches?.(':focus-visible')))}
            onBlur={() => setToggleFocusVisible(false)}
            onClick={(event) => { event.stopPropagation(); toggle() }}
          >
            {/* Open, the rows show each status and the task in progress, so the line's own status icon
                and current task fade out; the icon keeps its place, so the count does not move. */}
            <span className="composer-task-dock-status inline-flex shrink-0" aria-hidden="true">
              {active?.status === 'in_progress'
                ? (running
                    ? <SyncedSpinner size={12} className="shrink-0 text-accent" />
                    : <Icon name="circle-pause" size={12} className="shrink-0 text-text-tertiary" aria-hidden="true" />)
                : <Icon name="circle-dashed" size={12} className="shrink-0 text-text-tertiary" aria-hidden="true" />}
            </span>
            <span className="max-w-full shrink-0 truncate font-medium tabular-nums text-text-primary">{t('core:taskList.count', { done, total: tasks.length })}</span>
            {active ? (
              <span className="composer-task-dock-current flex min-w-0 items-center gap-1.5">
                <span aria-hidden="true">·</span>
                <span className="min-w-0 truncate">{active.content}</span>
              </span>
            ) : null}
          </button>
        ) : <span className="flex-1" />}
        {(commandCount > 0 || notes.length > 0 || files?.fileCount > 0) && (
          <div className="composer-task-dock-actions">
            {commandCount > 0 && (
              <button
                type="button"
                className="composer-task-dock-notes text-text-tertiary hover:text-text-primary"
                data-ui="composer-activity-commands"
                aria-label={t('core:taskList.commandsRunning', { count: commandCount, defaultValue: '{count, plural, one {# command running} other {# commands running}}' })}
                onClick={(event) => { event.stopPropagation(); onOpenCommands?.() }}
              >
                <Icon name="lucide:layout-grid" size={12} aria-hidden="true" />
                <span>{t('core:backgroundJobs.title', { defaultValue: 'Commands' })}</span>
                <span className="tabular-nums">{commandCount}</span>
              </button>
            )}
            {notes.length > 0 ? (
              <button
                type="button"
                className="composer-task-dock-notes text-text-tertiary hover:text-text-primary"
                data-ui="composer-task-notes"
                aria-label={t('core:taskList.showNotes', { count: notes.length })}
                onClick={(event) => { event.stopPropagation(); onToggleNotes?.() }}
              >
                <Icon name="note" size={12} aria-hidden="true" />
                <span>{t('core:taskList.notes')}</span>
                <span className="tabular-nums">{notes.length}</span>
              </button>
            ) : null}
            {/* Last, so it keeps its place while the others come and go. */}
            {files?.fileCount > 0 ? (
              <button
                type="button"
                className="composer-task-dock-notes text-text-tertiary hover:text-text-primary"
                data-ui="composer-turn-files"
                title={t('core:executionStream.header.showChanges')}
                onClick={(event) => { event.stopPropagation(); files.onReveal?.() }}
              >
                <Icon name="file-diff" size={12} aria-hidden="true" />
                <span>{t('core:executionStream.header.fileCount', { count: files.fileCount })}</span>
                {files.totalAdded > 0 ? <span className="tabular-nums"><span className="text-success">+{files.totalAdded}</span></span> : null}
                {files.totalRemoved > 0 ? <span className="tabular-nums"><span className="text-danger">−{files.totalRemoved}</span></span> : null}
              </button>
            ) : null}
          </div>
        )}
      </div>
      {hasTasks ? (
        <div className="composer-task-dock-wrap">
          <div className="composer-task-dock-inner">
            <div
              id={listId}
              ref={listRef}
              className="composer-task-dock-list"
              role="region"
              aria-label={t('core:taskList.label')}
              data-ui="composer-task-list"
              inert={open ? undefined : true}
            >
              <ol className="space-y-1.5">
                {tasks.map((task, index) => (
                  <li
                    key={`${index}:${task.content}`}
                    className={`flex items-start gap-[var(--task-dock-gap)] chat-typo-exec-row-label ${ROW_TEXT[task.status] || 'text-text-secondary'}`}
                    data-task-status={task.status}
                  >
                    <TaskStatusMark status={task.status} running={running} />
                    <span className="sr-only">{t(`core:taskList.status.${task.status}`)}</span>
                    <span className="min-w-0 break-words select-text">{task.content}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export default function ComposerTaskDock({ threadId = '', projectFolder = '', refreshKey = '', running = false, liveTurnId = '', liveFileRows = null }) {
  const taskList = useThreadTaskList({ threadId, projectFolder, refreshKey })
  const toggleNotes = useAppStore((state) => state.toggleChatCompanionNotes)
  const showChanges = useShowTurnChanges(liveTurnId)
  const files = useMemo(() => (
    liveFileRows?.length > 0 ? { ...summarizeTurnFileChanges(liveFileRows), onReveal: showChanges } : null
  ), [liveFileRows, showChanges])
  const jobCounts = useBackgroundJobCounts(threadId)
  return (
    <TaskDockView
      key={threadId}
      taskList={taskList}
      onToggleNotes={toggleNotes}
      running={running}
      commandCount={jobCounts.running}
      files={files}
      besideAddButton
      onOpenCommands={() => useAppStore.getState().setActiveChatCompanion(CHAT_COMPANION_JOBS)}
    />
  )
}
