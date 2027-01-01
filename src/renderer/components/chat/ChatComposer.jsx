import React from 'react'
import ComposerAgentQuickMenu from './ComposerAgentQuickMenu.jsx'
import ComposerCodeBlockAdvancedEditorModal from './ComposerCodeBlockAdvancedEditorModal.jsx'
import ChatComposerAddContentControls from './ChatComposerAddContentControls.jsx'
import ChatComposerDraftTextarea from './ChatComposerDraftTextarea.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useChatComposerResize from './use-chat-composer-resize.mjs'
import {
  areComposerBlockListsEquivalent,
  composerBlockMatchesId,
  createCodeComposerBlock,
  createTextComposerBlock,
  normalizeComposerBlockSnapshot,
  removeComposerBlockPreservingIdentity,
  replaceComposerBlockPreservingIdentity,
} from './chat-composer-block-utils.mjs'
import { composerChipTitle, shouldPasteAsChip } from './composer-chips.mjs'
import ComposerTray from './ComposerTray.jsx'
import { openPageNote } from './page-note-exchange.mjs'

const CLOSED_CHIP_VIEWER_STATE = Object.freeze({
  open: false,
  blockId: '',
  type: 'code',
  title: '',
  language: 'plaintext',
  code: '',
})

function ChatComposer({
  composerInputRef,
  composerBlocks = [],
  composerBlocksSyncVersion = 0,
  composerDraftText = '',
  composerRoleTargets,
  composerCommandError = '',
  onClearComposerCommandError,
  composerDraftSyncVersion = 0,
  onDraftTextChange,
  onBlocksChange,
  onKeyDown,
  placeholder,
  disabled,
  isStreaming,
  agentQuickActionsEnabled = false,
  agentMenuOpen = false,
  onAgentMenuOpenChange = () => {},
  directAgentRoles = [],
  directAgentRolesLoading = false,
  onRefreshDirectAgentRoles,
  onInsertDirectAgentTarget,
  onFocusComposer,
  attachedImages = [],
  onImageRemove,
  openAIKnowledgeBaseEnabled = false,
  openAIKnowledgeBaseStateByAttachmentId = {},
  openAIKnowledgeBaseBusyAttachmentIds = [],
  onAddToOpenAIKnowledgeBase = null,
  attachButtonTitle = '',
  attachDisabled = true,
  onAttachFiles = null,
  selectedProvider = '',
  selectedModel = '',
  projectFolder = '',
  referenceScopeKey = '',
  inlineCompletionEnabled = true,
  // Right of the draft, on its last line (the send button).
  trailingControls = null,
}) {
  const { t } = useRendererTranslation(['core'])
  const [viewerState, setViewerState] = React.useState(CLOSED_CHIP_VIEWER_STATE)
  const [liveComposerBlocks, setLiveComposerBlocks] = React.useState(() => (
    normalizeComposerBlockSnapshot(composerBlocks)
  ))

  const liveComposerBlocksRef = React.useRef(liveComposerBlocks)
  const fileInputRef = React.useRef(null)

  const normalizedBlocks = liveComposerBlocks

  React.useEffect(() => {
    liveComposerBlocksRef.current = liveComposerBlocks
  }, [liveComposerBlocks])

  React.useEffect(() => {
    const nextBlocks = normalizeComposerBlockSnapshot(composerBlocks)
    liveComposerBlocksRef.current = nextBlocks
    setLiveComposerBlocks((prev) => (
      areComposerBlockListsEquivalent(prev, nextBlocks) ? prev : nextBlocks
    ))
  }, [composerBlocksSyncVersion, composerBlocks])

  React.useEffect(() => {
    if (!agentQuickActionsEnabled || isStreaming) {
      onAgentMenuOpenChange(false)
    }
  }, [isStreaming, onAgentMenuOpenChange, agentQuickActionsEnabled])

  const {
    draftTextareaMaxHeight,
    composerShellMaxHeight,
    minDraftTextareaHeightPx,
    setPrimaryComposerRef,
  } = useChatComposerResize({ composerInputRef })

  const emitBlocksChange = React.useCallback((nextBlocks, options = {}) => {
    onClearComposerCommandError?.()
    if (typeof onBlocksChange === 'function') {
      onBlocksChange(nextBlocks, {
        ...options,
        assumeBlocksNormalized: options.assumeBlocksNormalized !== false,
      })
    }
  }, [onBlocksChange, onClearComposerCommandError])

  const commitLocalBlocks = React.useCallback((nextBlocks, options = {}) => {
    const resolvedNextBlocks = Array.isArray(nextBlocks) ? nextBlocks : []
    liveComposerBlocksRef.current = resolvedNextBlocks
    setLiveComposerBlocks((prev) => (prev === resolvedNextBlocks ? prev : resolvedNextBlocks))
    emitBlocksChange(resolvedNextBlocks, {
      ...options,
      assumeBlocksNormalized: options.assumeBlocksNormalized !== false,
      syncExternalBlocks: options.syncExternalBlocks === true,
    })
    return resolvedNextBlocks
  }, [emitBlocksChange])

  const focusDraft = React.useCallback(() => {
    requestAnimationFrame(() => composerInputRef?.current?.focus?.())
  }, [composerInputRef])

  const removeBlock = React.useCallback((blockId) => {
    const targetId = String(blockId || '').trim()
    commitLocalBlocks(removeComposerBlockPreservingIdentity(liveComposerBlocksRef.current, targetId), { source: 'block_delete' })
    setViewerState((prev) => (prev.open && prev.blockId === targetId ? CLOSED_CHIP_VIEWER_STATE : prev))
    focusDraft()
  }, [commitLocalBlocks, focusDraft])

  // A long paste becomes a chip so the input keeps only what the user writes. Files are left to
  // the attachment handler further up.
  const handleComposerPaste = React.useCallback((event) => {
    if (disabled) return
    // React events bubble through portals: a paste in the chip viewer is not the draft's.
    if (!event?.target?.closest?.('[data-ui="chat-composer-shell"]')) return
    const clipboard = event?.clipboardData
    if (!clipboard || Array.from(clipboard.items || []).some((item) => item.kind === 'file')) return
    const text = clipboard.getData('text/plain')
    if (!shouldPasteAsChip(text)) return
    event.preventDefault()
    commitLocalBlocks([...liveComposerBlocksRef.current, createTextComposerBlock(text.replace(/\r\n/g, '\n'))], { source: 'paste_chip' })
  }, [commitLocalBlocks, disabled])

  const openChip = React.useCallback(async (blockId) => {
    const targetId = String(blockId || '').trim()
    if (!targetId || disabled) return
    const block = liveComposerBlocksRef.current.find((entry) => composerBlockMatchesId(entry, targetId))
    if (!block) return
    // A note opens beside its element. Without the page, its words open here.
    if (block.type === 'page_note' && await openPageNote(referenceScopeKey, block)) return
    setViewerState({
      open: true,
      blockId: targetId,
      type: block.type === 'code' ? 'code' : 'text',
      title: composerChipTitle(block),
      language: block.type === 'code' ? String(block.language || 'plaintext') : 'plaintext',
      code: String((block.type === 'code' ? block.code : block.text) || ''),
    })
  }, [disabled, referenceScopeKey])

  const changeQuote = React.useCallback((quote) => {
    commitLocalBlocks(liveComposerBlocksRef.current.map((block) => (block.id === quote.id ? quote : block)), { source: 'quote_note' })
    focusDraft()
  }, [commitLocalBlocks, focusDraft])

  const outlineNote = React.useCallback((ref) => {
    void window.addom?.browserPreview?.annotate?.(referenceScopeKey, 'outline', { ref })
  }, [referenceScopeKey])

  const closeChipViewer = React.useCallback(() => {
    setViewerState(CLOSED_CHIP_VIEWER_STATE)
    focusDraft()
  }, [focusDraft])

  const applyChipViewer = React.useCallback(() => {
    if (!viewerState.open || !viewerState.blockId) return
    // Emptied in the viewer, the chip goes: an empty one would only block slash commands and recall.
    if (!String(viewerState.code || '').trim()) {
      removeBlock(viewerState.blockId)
      return
    }
    const nextBlocks = replaceComposerBlockPreservingIdentity(
      liveComposerBlocksRef.current,
      viewerState.blockId,
      (current) => (viewerState.type === 'code'
        ? createCodeComposerBlock({ language: viewerState.language, code: viewerState.code, label: current?.label }, viewerState.blockId)
        : current?.type === 'page_note' ? { ...current, text: viewerState.code }
          : createTextComposerBlock(viewerState.code, viewerState.blockId, current?.label)),
    )
    commitLocalBlocks(nextBlocks, { source: 'chip_viewer' })
    setViewerState(CLOSED_CHIP_VIEWER_STATE)
    focusDraft()
  }, [commitLocalBlocks, focusDraft, removeBlock, viewerState])

  React.useEffect(() => {
    if (!viewerState.open || !viewerState.blockId) return
    if (!normalizedBlocks.some((entry) => composerBlockMatchesId(entry, viewerState.blockId))) {
      setViewerState(CLOSED_CHIP_VIEWER_STATE)
    }
  }, [viewerState.blockId, viewerState.open, normalizedBlocks])

  const handleAttachInputChange = React.useCallback((event) => {
    const files = Array.from(event?.target?.files || [])
    if (files.length && typeof onAttachFiles === 'function') {
      onAttachFiles(files)
    }
    if (event?.target) event.target.value = ''
  }, [onAttachFiles])

  const handleAttachClick = React.useCallback(() => {
    if (attachDisabled) return
    fileInputRef.current?.click?.()
  }, [attachDisabled])

  const closeAgentMenu = React.useCallback(() => {
    onAgentMenuOpenChange(false)
  }, [onAgentMenuOpenChange])

  const hasAttachments = attachedImages.length > 0
  const hasChips = normalizedBlocks.length > 0
  const centerDraftWithinShell = !hasAttachments && !hasChips

  const addContentControls = (
    <ChatComposerAddContentControls
      fileInputRef={fileInputRef}
      handleAttachInputChange={handleAttachInputChange}
      handleAttachClick={handleAttachClick}
      attachDisabled={attachDisabled}
      attachButtonTitle={attachButtonTitle}
      disabled={disabled}
      t={t}
    />
  )

  return (
    <div className="w-full" data-ui="chat-composer-row" onPaste={handleComposerPaste}>
      <div
        className="relative flex min-h-[38px] w-full min-w-0 items-stretch gap-2 rounded-2xl bg-transparent px-2.5 py-1.5 transition-colors"
        style={{
          ...(composerShellMaxHeight > 0 ? { maxHeight: `${composerShellMaxHeight}px` } : {}),
        }}
        onMouseDown={onFocusComposer}
        data-ui="chat-composer-shell"
      >
        <ComposerAgentQuickMenu
          open={agentMenuOpen}
          onClose={closeAgentMenu}
          roles={directAgentRoles}
          loading={directAgentRolesLoading}
          onRefresh={onRefreshDirectAgentRoles}
          onInsert={onInsertDirectAgentTarget}
        />

        {/* Centred on the draft's last line, so the buttons stay with the text as it grows. */}
        <div className="flex h-[38px] shrink-0 items-center self-end">{addContentControls}</div>

        <div className={`relative w-full min-w-0 self-start min-h-0 flex flex-col overflow-visible ${centerDraftWithinShell ? 'justify-center' : ''}`}>
          {(hasAttachments || hasChips) && (
            <ComposerTray
              images={attachedImages}
              blocks={normalizedBlocks}
              disabled={disabled}
              onOpenBlock={openChip}
              onRemoveBlock={removeBlock}
              onChangeQuote={changeQuote}
              onOutlineNote={outlineNote}
              onRemove={onImageRemove}
              openAIKnowledgeBaseEnabled={openAIKnowledgeBaseEnabled}
              openAIKnowledgeBaseStateByAttachmentId={openAIKnowledgeBaseStateByAttachmentId}
              openAIKnowledgeBaseBusyAttachmentIds={openAIKnowledgeBaseBusyAttachmentIds}
              onAddToOpenAIKnowledgeBase={onAddToOpenAIKnowledgeBase}
            />
          )}

          <div className="relative shrink-0 min-h-[38px]">
            <div>
              <ChatComposerDraftTextarea
                composerDraftText={composerDraftText}
                composerCommandError={composerCommandError}
                onClearComposerCommandError={onClearComposerCommandError}
                directAgentRoles={directAgentRoles} projectFolder={projectFolder} referenceScopeKey={referenceScopeKey}
                composerRoleTargets={composerRoleTargets}
                onAttachFiles={onAttachFiles} attachDisabled={attachDisabled}
                composerDraftSyncVersion={composerDraftSyncVersion}
                onDraftTextChange={onDraftTextChange}
                onKeyDown={onKeyDown}
                placeholder={placeholder}
                disabled={disabled}
                slashCommandsEnabled={normalizedBlocks.length === 0}
                skillsEnabled
                selectedProvider={selectedProvider} selectedModel={selectedModel}
                draftTextareaMaxHeight={draftTextareaMaxHeight}
                minDraftTextareaHeightPx={minDraftTextareaHeightPx}
                setPrimaryComposerRef={setPrimaryComposerRef}
              />
            </div>
          </div>
        </div>

        <div className="flex h-[38px] shrink-0 items-center self-end" data-ui="chat-composer-trailing-controls">{trailingControls}</div>
      </div>

      {viewerState.open && (
        <ComposerCodeBlockAdvancedEditorModal
          open={viewerState.open}
          title={viewerState.title}
          showLanguage={viewerState.type === 'code'}
          language={viewerState.language}
          code={viewerState.code}
          providerId={selectedProvider}
          modelId={selectedModel}
          projectFolder={projectFolder}
          inlineCompletionEnabled={inlineCompletionEnabled && viewerState.type === 'code'}
          onCodeChange={(nextCode) => {
            setViewerState((prev) => (
              prev.open ? { ...prev, code: String(nextCode || '') } : prev
            ))
          }}
          onLanguageChange={(nextLanguage) => {
            setViewerState((prev) => (
              prev.open ? { ...prev, language: String(nextLanguage || 'plaintext') } : prev
            ))
          }}
          onApply={applyChipViewer}
          onCancel={closeChipViewer}
        />
      )}
    </div>
  )
}

export const MemoChatComposer = React.memo(ChatComposer)
