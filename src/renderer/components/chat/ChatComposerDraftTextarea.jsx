import React from 'react'
import SlashCommandMenu from './SlashCommandMenu.jsx'
import ComposerRoleChips from './ComposerRoleChips.jsx'
import { normalizeComposerRoleTargets } from '../../../common/chat/composer-role-targets.mjs'
import { useComposerReferencePicker } from './use-composer-reference-picker.jsx'
import { getAvailableSlashCommands } from './composer-local-commands.mjs'
import {
  applySlashCommandSelection,
  resolveSkillQuery,
  resolveSlashCommandMenuState,
} from './slash-command-registry.mjs'
import { insertComposerReference } from './composer-reference-utils.mjs'
import { useComposerSkills } from './use-composer-skills.mjs'
import { isComposingKey } from './composing-key.mjs'
import { handleListNewLine } from './list-continuation.mjs'
import { editTextareaText, keepTypingUndoTogether } from './textarea-edit.mjs'
const EMPTY_ROLE_TARGETS = Object.freeze([])

function ChatComposerDraftTextarea({
  composerDraftText = '',
  composerRoleTargets = EMPTY_ROLE_TARGETS,
  composerCommandError = '',
  onClearComposerCommandError,
  directAgentRoles = [], projectFolder = '', onAttachFiles = null, attachDisabled = true, referenceScopeKey = '',
  composerDraftSyncVersion = 0,
  onDraftTextChange,
  onKeyDown,
  placeholder,
  disabled = false,
  draftTextareaMaxHeight = 115,
  minDraftTextareaHeightPx = 38,
  setPrimaryComposerRef,
  slashCommandsEnabled = true,
  referencesEnabled = true,
  skillsEnabled = false,
  selectedProvider = '', selectedModel = '',
}) {
  const [draftText, setDraftText] = React.useState(() => String(composerDraftText || ''))
  const [roleTargets, setRoleTargets] = React.useState(() => normalizeComposerRoleTargets(composerRoleTargets))
  const visibleDraftText = draftText
  const commands = React.useMemo(() => getAvailableSlashCommands({ providerId: selectedProvider, roles: directAgentRoles }), [selectedProvider, directAgentRoles])
  // Saved workflows for the "/pipeline " menu, read when the draft first asks for them.
  const [workflows, setWorkflows] = React.useState(null)
  const wantsWorkflows = /^\/pipeline(\s|$)/i.test(String(draftText || ''))
  React.useEffect(() => {
    if (!wantsWorkflows || workflows) return undefined
    let live = true
    Promise.resolve(window.addom?.pipeline?.list?.()).then((result) => {
      if (live) setWorkflows(Array.isArray(result?.pipelines) ? result.pipelines : [])
    }).catch(() => { if (live) setWorkflows([]) })
    return () => { live = false }
  }, [wantsWorkflows, workflows])
  const [layout, setLayout] = React.useState(() => ({
    heightPx: Math.max(Number(minDraftTextareaHeightPx) || 38, 38),
    shouldScroll: false,
  }))
  const [slashSelectionIndex, setSlashSelectionIndex] = React.useState(0)
  const [hasFocus, setHasFocus] = React.useState(false)
  const [selection, setSelection] = React.useState(() => ({ start: 0, end: 0 }))
  const [dismissedSlashToken, setDismissedSlashToken] = React.useState('')
  // A text put in the box, as an earlier message is, opens no menu for its last word until it is edited.
  const [placedText, setPlacedText] = React.useState('')
  const menusQuiet = Boolean(placedText) && placedText === draftText
  const skillQuery = skillsEnabled && hasFocus ? resolveSkillQuery(draftText, selection.start, selection.end) : null
  const skills = useComposerSkills({ wanted: Boolean(skillQuery), projectFolder })
  const textareaRef = React.useRef(null)
  const mirrorRef = React.useRef(null)
  const measuredHeightRef = React.useRef(Math.max(Number(minDraftTextareaHeightPx) || 38, 38))
  const measuredShouldScrollRef = React.useRef(false)
  const measuredMaxHeightRef = React.useRef(Math.max(Number(draftTextareaMaxHeight) || 0, Math.max(Number(minDraftTextareaHeightPx) || 38, 38)))
  const measuredValueRef = React.useRef('')
  const forceShrinkCheckRef = React.useRef(false)
  const minHeight = Math.max(Number(minDraftTextareaHeightPx) || 38, 38)
  const maxHeight = Math.max(Number(draftTextareaMaxHeight) || 0, minHeight)

  const setComposerTextareaRef = React.useCallback((node) => {
    textareaRef.current = node || null
    keepTypingUndoTogether(node)
    setPrimaryComposerRef?.(node || null)
  }, [setPrimaryComposerRef])

  React.useEffect(() => {
    const next = String(composerDraftText || '')
    // Ending in a space it asks for the menu itself: "/pipeline " lists the workflows.
    if (next !== textareaRef.current?.value) setPlacedText(/\s$/.test(next) ? '' : next)
    setDraftText(next)
  }, [composerDraftSyncVersion, composerDraftText])
  React.useEffect(() => { setRoleTargets(normalizeComposerRoleTargets(composerRoleTargets)) }, [composerRoleTargets, composerDraftSyncVersion])

  React.useEffect(() => {
    if (!dismissedSlashToken) return
    const nextState = resolveSlashCommandMenuState({
      draftText: visibleDraftText,
      selectionStart: selection.start,
      selectionEnd: selection.end,
      slashCommandsEnabled,
      commands,
      workflows: workflows || [],
      skills,
    })
    if (nextState.token !== dismissedSlashToken) {
      setDismissedSlashToken('')
    }
  }, [dismissedSlashToken, visibleDraftText, selection.end, selection.start, slashCommandsEnabled, commands, workflows, skills])

  const measureLayout = React.useCallback(() => {
    const node = textareaRef.current
    if (!node) return

    // An empty box is one row: Chromium counts a wrapped placeholder in scrollHeight, so a long
    // hint would grow the box and leave it grown once a short hint returns.
    const forceShrinkCheck = forceShrinkCheckRef.current || measuredMaxHeightRef.current !== maxHeight
    forceShrinkCheckRef.current = false
    let contentHeight = minHeight
    if (node.value) {
      const currentValue = String(node.value || '')
      const previousValue = measuredValueRef.current
      const pureAppend = !forceShrinkCheck
        && currentValue.length >= previousValue.length
        && currentValue.startsWith(previousValue)
      if (pureAppend && measuredHeightRef.current === maxHeight && measuredShouldScrollRef.current) {
        // Already capped at maxHeight and scrolling: appending cannot grow or shrink the box.
        contentHeight = maxHeight + 1
      } else {
        const liveHeight = Math.max(minHeight, Math.ceil(Number(node.scrollHeight) || 0))
        const mirror = mirrorRef.current
        // At minHeight or appending at the end, the height can never shrink; and while the text still
        // overflows the box's current height (a capped draft, or any edit that keeps it tall) it
        // cannot shrink either. In all three the box's own scrollHeight is its content height.
        const directMeasure = measuredHeightRef.current <= minHeight || pureAppend
          || liveHeight > measuredHeightRef.current || !mirror
        if (directMeasure) {
          contentHeight = liveHeight
        } else {
          // A box that may shrink is measured in a hidden one-row copy. Collapsing the live box to
          // measure would let the timeline above grow for that layout, and the browser would pull the
          // timeline's scroll position back, which reads as the reader scrolling up and stops it
          // following the stream. The copy takes the box's exact text width (clientWidth rounds, and
          // half a pixel can wrap a line), then gives its text and width back.
          const scrollbar = node.offsetWidth - node.clientWidth
          mirror.style.width = `${node.getBoundingClientRect().width - scrollbar}px`
          mirror.value = node.value
          contentHeight = Math.max(minHeight, Math.ceil(Number(mirror.scrollHeight) || 0))
          mirror.value = ''
          mirror.style.width = ''
          // Keep DOM inline height in sync with measuredHeightRef immediately so a keystroke before
          // React commits cannot read a stale tall scrollHeight on the fast path.
          node.style.height = `${Math.min(contentHeight, maxHeight)}px`
        }
      }
    }

    const nextHeight = Math.min(contentHeight, maxHeight)
    const nextShouldScroll = contentHeight > nextHeight
    measuredHeightRef.current = nextHeight
    measuredShouldScrollRef.current = nextShouldScroll
    measuredMaxHeightRef.current = maxHeight
    measuredValueRef.current = String(node.value || '')

    setLayout((prev) => (
      prev.heightPx === nextHeight && prev.shouldScroll === nextShouldScroll
        ? prev
        : { heightPx: nextHeight, shouldScroll: nextShouldScroll }
    ))
  }, [maxHeight, minHeight])

  React.useLayoutEffect(() => {
    measureLayout()
  }, [measureLayout, draftText])

  React.useEffect(() => {
    const node = textareaRef.current
    if (!node || typeof ResizeObserver !== 'function') return undefined
    // Only a width change can rewrap the text. The box's own height changes come from measureLayout,
    // and measuring again inside them is what raises "ResizeObserver loop" errors.
    let lastWidth = -1
    const observer = new ResizeObserver((entries) => {
      const width = Math.round(entries[entries.length - 1]?.contentRect?.width ?? 0)
      if (width === lastWidth) return
      lastWidth = width
      forceShrinkCheckRef.current = true
      measureLayout()
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [measureLayout])

  const handleDraftTextChange = React.useCallback((event) => {
    onClearComposerCommandError?.()
    const rawNext = String(event?.target?.value || '')
    setPlacedText('')
    setDraftText(rawNext)
    const resolvedNext = typeof onDraftTextChange === 'function'
      ? onDraftTextChange(rawNext, { roleTargets })
      : rawNext
    const nextDraftText = typeof resolvedNext === 'string'
      ? resolvedNext
      : rawNext
    if (nextDraftText !== rawNext) {
      setDraftText(String(nextDraftText || ''))
    }
  }, [onDraftTextChange, roleTargets, onClearComposerCommandError])

  const syncSelectionFromNode = React.useCallback((node) => {
    if (!node) return
    setSelection((prev) => {
      const next = {
        start: Number(node.selectionStart ?? 0),
        end: Number(node.selectionEnd ?? 0),
      }
      return prev.start === next.start && prev.end === next.end ? prev : next
    })
  }, [])

  const slashMenuState = React.useMemo(() => (
    resolveSlashCommandMenuState({
      draftText: visibleDraftText,
      selectionStart: selection.start,
      selectionEnd: selection.end,
      slashCommandsEnabled,
      commands,
      workflows: workflows || [],
      skills,
    })
  ), [visibleDraftText, selection.end, selection.start, slashCommandsEnabled, commands, workflows, skills])

  const slashMenuOpen = hasFocus
    && !menusQuiet
    && slashMenuState.open
    && slashMenuState.token !== dismissedSlashToken

  const slashItems = slashMenuState.items
  const activeSlashIndex = slashItems.length <= 0
    ? 0
    : Math.max(0, Math.min(slashSelectionIndex, slashItems.length - 1))
  const activeSlashCommand = slashItems[activeSlashIndex] || null
  const slashListId = 'chat-composer-slash-menu-listbox'
  const activeSlashOptionId = activeSlashCommand ? `${slashListId}-option-${activeSlashCommand.id}` : undefined

  React.useEffect(() => {
    if (!slashMenuOpen) {
      setSlashSelectionIndex(0)
      return
    }
    setSlashSelectionIndex((prev) => Math.max(0, Math.min(prev, Math.max(0, slashItems.length - 1))))
  }, [slashItems.length, slashMenuOpen])

  const applySlashCommand = React.useCallback((command) => {
    const nextDraftText = applySlashCommandSelection({
      draftText: visibleDraftText,
      command,
      selectionStart: selection.start,
      selectionEnd: selection.end,
      slashCommandsEnabled,
    })
    if (!nextDraftText || nextDraftText === visibleDraftText) return
    onClearComposerCommandError?.()
    const canonicalNext = nextDraftText
    setDismissedSlashToken('')
    // Edited in the box first, so Undo can take the command back.
    editTextareaText(textareaRef.current, canonicalNext)
    setDraftText(canonicalNext)
    const resolvedNext = typeof onDraftTextChange === 'function'
      ? onDraftTextChange(canonicalNext, { roleTargets })
      : canonicalNext
    const finalDraftText = typeof resolvedNext === 'string' ? resolvedNext : canonicalNext
    if (finalDraftText !== canonicalNext) {
      setDraftText(String(finalDraftText || ''))
    }
    requestAnimationFrame(() => {
      const node = textareaRef.current
      if (!node) return
      const caret = finalDraftText.length
      node.focus()
      node.setSelectionRange?.(caret, caret)
      syncSelectionFromNode(node)
    })
  }, [visibleDraftText, roleTargets, onClearComposerCommandError, onDraftTextChange, selection.end, selection.start, slashCommandsEnabled, syncSelectionFromNode])

  const commitReferenceText = (text, targets = roleTargets, caret = null) => {
    onClearComposerCommandError?.()
    // Edited in the box first, so Undo can take the mention back.
    editTextareaText(textareaRef.current, text)
    const nextTargets = normalizeComposerRoleTargets(targets)
    setRoleTargets(nextTargets)
    const resolved = onDraftTextChange?.(text, { roleTargets: nextTargets })
    setDraftText(typeof resolved === 'string' ? resolved : text)
    // A folder opened in the "@" picker keeps the caret right after it, so the picker lists its contents.
    if (Number.isInteger(caret)) {
      requestAnimationFrame(() => {
        const node = textareaRef.current
        if (!node) return
        node.focus()
        node.setSelectionRange?.(caret, caret)
        syncSelectionFromNode(node)
      })
    }
  }
  const referencePicker = useComposerReferencePicker({
    text: visibleDraftText, selection, hasFocus, disabled: disabled || !referencesEnabled || menusQuiet, roles: directAgentRoles,
    projectFolder, onAttachFiles, attachDisabled, selectedProvider, selectedModel, referenceScopeKey,
    onChange: (text, caret) => commitReferenceText(text, roleTargets, caret),
    onAddRole: (role, text) => commitReferenceText(text, [...roleTargets, role]),
    focusInput: () => requestAnimationFrame(() => textareaRef.current?.focus()),
  })
  const pickSlashItem = (item) => {
    if (!item?.skill) return applySlashCommand(item)
    if (!skillQuery) return undefined
    setDismissedSlashToken('')
    const next = insertComposerReference(visibleDraftText, skillQuery, item.insertText)
    return commitReferenceText(next.text, roleTargets, next.caret)
  }
  const handleTextareaKeyDown = (e) => {
    // Enter, Tab and the arrows belong to the input method until the word is confirmed.
    if (isComposingKey(e)) return
    if (referencePicker.onKeyDown(e)) return
    if (slashMenuOpen && slashItems.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSlashSelectionIndex((prev) => Math.min(prev + 1, slashItems.length - 1))
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSlashSelectionIndex((prev) => Math.max(prev - 1, 0))
        return
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        // A command typed in full that takes no arguments sends on Enter;
        // completing it first would leave the draft unsent with no feedback.
        const typedText = activeSlashCommand?.skill ? `/${skillQuery?.query}` : visibleDraftText.trim()
        const typedInFull = e.key === 'Enter' && activeSlashCommand
          && typedText === activeSlashCommand.label
          && String(activeSlashCommand.insertText || '').trim() === activeSlashCommand.label
        if (activeSlashCommand && !typedInFull) {
          e.preventDefault()
          pickSlashItem(activeSlashCommand)
          return
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setDismissedSlashToken(slashMenuState.token)
        return
      }
    }

    onKeyDown?.(e, {
      editorKind: 'draft',
      blockType: 'text',
      source: 'draft_row',
    })
    handleListNewLine(e)
  }

  return (
    <div className="relative">
      <ComposerRoleChips roles={roleTargets.map((role) => role.name)} disabled={disabled} onRemove={(name) => commitReferenceText(visibleDraftText, roleTargets.filter((role) => role.name !== name))} />
      {referencePicker.content}
      <SlashCommandMenu
        open={slashMenuOpen}
        items={slashItems}
        selectedIndex={activeSlashIndex}
        listId={slashListId}
        onHighlight={setSlashSelectionIndex}
        onSelect={pickSlashItem}
      />
      <textarea
        ref={setComposerTextareaRef}
        rows={1}
        value={visibleDraftText}
        aria-invalid={composerCommandError ? true : undefined}
        aria-describedby={composerCommandError ? 'chat-composer-command-error' : undefined}
        onChange={(event) => {
          handleDraftTextChange(event)
          syncSelectionFromNode(event?.target || null)
        }}
        onKeyDown={handleTextareaKeyDown}
        onSelect={(event) => syncSelectionFromNode(event?.target || null)}
        onClick={(event) => syncSelectionFromNode(event?.target || null)}
        onKeyUp={(event) => syncSelectionFromNode(event?.target || null)}
        onFocus={(event) => {
          setHasFocus(true)
          syncSelectionFromNode(event?.target || null)
        }}
        onBlur={() => {
          setHasFocus(false)
        }}
        placeholder={placeholder}
        aria-label={placeholder || undefined}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={referencePicker.open || slashMenuOpen}
        aria-controls={referencePicker.open ? referencePicker.listId : slashMenuOpen ? slashListId : undefined}
        aria-activedescendant={referencePicker.open ? referencePicker.activeId : slashMenuOpen ? activeSlashOptionId : undefined}
        className={`block w-full min-h-[38px] bg-transparent py-2 text-chat-text placeholder:text-text-secondary/65 placeholder:truncate text-[13px] leading-5 resize-none outline-none disabled:opacity-40 ${layout.shouldScroll ? 'overflow-y-auto' : 'overflow-y-hidden'}`}
        style={{
          height: `${Math.round(Number(layout.heightPx) || 0)}px`,
          maxHeight: `${maxHeight}px`,
          minHeight: `${minDraftTextareaHeightPx}px`,
          ...(layout.shouldScroll ? { scrollbarGutter: 'stable' } : {}),
        }}
        data-ui="chat-composer-input"
      />
      <textarea
        ref={mirrorRef}
        rows={1}
        readOnly
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none invisible absolute left-0 top-0 block resize-none overflow-hidden py-2 text-[13px] leading-5"
        style={{ height: `${minHeight}px`, minHeight: 0, contain: 'layout paint style' }}
        data-ui="chat-composer-input-measure"
      />
    </div>
  )
}

const MemoChatComposerDraftTextarea = React.memo(ChatComposerDraftTextarea)
MemoChatComposerDraftTextarea.displayName = 'MemoChatComposerDraftTextarea'

export { ChatComposerDraftTextarea, MemoChatComposerDraftTextarea }
export default MemoChatComposerDraftTextarea
