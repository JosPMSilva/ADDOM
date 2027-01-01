import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function readSource(relPath) {
  return fs.readFileSync(path.resolve(relPath), 'utf8')
}

const composerSource = readSource('src/renderer/components/chat/ChatComposer.jsx')
const chipsSource = readSource('src/renderer/components/chat/ComposerBlockChips.jsx')
const advancedEditorModalSource = readSource('src/renderer/components/chat/ComposerCodeBlockAdvancedEditorModal.jsx')
const draftTextareaSource = readSource('src/renderer/components/chat/ChatComposerDraftTextarea.jsx')
const resizeSource = readSource('src/renderer/components/chat/use-chat-composer-resize.mjs')
const slashRegistrySource = readSource('src/renderer/components/chat/slash-command-registry.mjs')
const slashMenuSource = readSource('src/renderer/components/chat/SlashCommandMenu.jsx')

test('a composer chip opens in the Monaco viewer to read or edit', () => {
  assert.match(composerSource, /import\s+ComposerCodeBlockAdvancedEditorModal\s+from\s+'\.\/ComposerCodeBlockAdvancedEditorModal\.jsx'/)
  assert.match(chipsSource, /onClick=\{\(\) => onOpen\?\.\(block\.id\)\}/)
  assert.match(composerSource, /<ComposerTray[\s\S]*?blocks=\{normalizedBlocks\}[\s\S]*?onOpenBlock=\{openChip\}\s*onRemoveBlock=\{removeBlock\}\s*onChangeQuote=\{changeQuote\}\s*onOutlineNote=\{outlineNote\}/)
  assert.match(composerSource, /<ComposerCodeBlockAdvancedEditorModal/)
  assert.match(composerSource, /showLanguage=\{viewerState\.type === 'code'\}/)
  assert.match(composerSource, /onApply=\{applyChipViewer\}/)
  assert.match(composerSource, /onCancel=\{closeChipViewer\}/)
  assert.match(advancedEditorModalSource, /import\s+\{\s*createPortal\s*\}\s+from\s+'react-dom'/)
  assert.match(advancedEditorModalSource, /return createPortal\(modal, document\.body\)/)
})
test('advanced editor owns automatic layout because it has no main-pane resize observer', () => {
  assert.match(advancedEditorModalSource, /\.\.\.MONACO_OPTIONS,\s*automaticLayout: true/)
})

test('the composer sizes itself to its content through the resize hook', () => {
  assert.match(composerSource, /import\s+useChatComposerResize\s+from\s+'\.\/use-chat-composer-resize\.mjs'/)
  assert.match(composerSource, /import\s+ChatComposerDraftTextarea\s+from\s+'\.\/ChatComposerDraftTextarea\.jsx'/)
  assert.match(composerSource, /const\s+\{\s*draftTextareaMaxHeight,\s*composerShellMaxHeight,\s*minDraftTextareaHeightPx,\s*setPrimaryComposerRef,\s*\}\s*=\s*useChatComposerResize\(\{ composerInputRef \}\)/)
  assert.match(composerSource, /<ChatComposerDraftTextarea/)
  assert.match(composerSource, /composerBlocksSyncVersion = 0/)
  assert.match(composerSource, /composerDraftSyncVersion=\{composerDraftSyncVersion\}/)
  assert.match(composerSource, /slashCommandsEnabled=\{normalizedBlocks\.length === 0\}/)
  // The draft grows with its content up to a share of the window; the shell stays inside 75% of it.
  assert.match(resizeSource, /const DRAFT_MAX_SHARE = 0\.4/)
  assert.match(resizeSource, /Math\.floor\(viewportHeight \* SHELL_MAX_SHARE\) - SHELL_VIEWPORT_BOTTOM_GAP_PX/)
  assert.match(resizeSource, /window\.addEventListener\('resize', onWindowResize\)/)
})

test('chat composer keeps its chips in local state synced from the draft', () => {
  assert.match(composerSource, /const \[liveComposerBlocks, setLiveComposerBlocks\] = React\.useState/)
  assert.match(composerSource, /\}, \[composerBlocksSyncVersion, composerBlocks\]\)/)
})
test('chat composer draft textarea wires the local slash command menu and keyboard interception', () => {
  assert.match(draftTextareaSource, /import SlashCommandMenu from '\.\/SlashCommandMenu\.jsx'/)
  assert.match(draftTextareaSource, /resolveSlashCommandMenuState/)
  assert.match(draftTextareaSource, /applySlashCommandSelection/)
  assert.match(draftTextareaSource, /const \[slashSelectionIndex, setSlashSelectionIndex\] = React\.useState\(0\)/)
  assert.match(draftTextareaSource, /const \[dismissedSlashToken, setDismissedSlashToken\] = React\.useState\(''\)/)
  assert.match(draftTextareaSource, /if \(slashMenuOpen && slashItems\.length > 0\)/)
  assert.match(draftTextareaSource, /e\.key === 'ArrowDown'/)
  assert.match(draftTextareaSource, /e\.key === 'ArrowUp'/)
  assert.match(draftTextareaSource, /\(e\.key === 'Enter' && !e\.shiftKey\) \|\| e\.key === 'Tab'/)
  assert.match(draftTextareaSource, /e\.key === 'Escape'/)
  assert.match(draftTextareaSource, /<SlashCommandMenu/)
  assert.match(slashMenuSource, /data-ui="chat-composer-slash-menu"/)
})

test('slash command menu scrolls the active option into view', () => {
  assert.match(slashMenuSource, /const listRef = React\.useRef\(null\)/)
  assert.match(slashMenuSource, /querySelector\(`\[data-slash-item-index="\$\{selectedIndex\}"\]`\)/)
  assert.match(slashMenuSource, /scrollIntoView\(\{ block: 'nearest' \}\)/)
})

test('slash command registry keeps the expected chat command templates', () => {
  assert.match(slashRegistrySource, /label: '\/compact'/)
  assert.match(slashRegistrySource, /label: '\/agent'/)
  assert.match(slashRegistrySource, /label: '\/agents'/)
  assert.match(slashRegistrySource, /label: '\/pipeline'/)
  assert.match(slashRegistrySource, /label: '\/council'/)
  assert.match(slashRegistrySource, /label: '\/review'/)
})

test('the draft textarea grows with its text up to its maximum, then scrolls', () => {
  assert.match(draftTextareaSource, /const \[draftText, setDraftText\] = React\.useState\(\(\) => String\(composerDraftText \|\| ''\)\)/)
  assert.match(draftTextareaSource, /const \[layout, setLayout\] = React\.useState\(\(\) => \(\{/)
  // An empty box stays one row: a long placeholder never sizes it.
  assert.match(draftTextareaSource, /let contentHeight = minHeight\n {4}if \(node\.value\) \{/)
  assert.match(draftTextareaSource, /const liveHeight = Math\.max\(minHeight, Math\.ceil\(Number\(node\.scrollHeight\) \|\| 0\)\)/)
  // A draft that still overflows its current height cannot shrink, so it skips the hidden copy.
  assert.match(draftTextareaSource, /\|\| liveHeight > measuredHeightRef\.current \|\| !mirror/)
  assert.match(draftTextareaSource, /const nextHeight = Math\.min\(contentHeight, maxHeight\)/)
  assert.match(draftTextareaSource, /const nextShouldScroll = contentHeight > nextHeight/)
  assert.match(draftTextareaSource, /React\.useLayoutEffect\(\(\) => \{\s*measureLayout\(\)\s*\}, \[measureLayout, draftText\]\)/s)
  assert.match(draftTextareaSource, /if \(!node \|\| typeof ResizeObserver !== 'function'\) return undefined/)
  // Only a width change re-measures; the box's own height changes do not.
  assert.match(draftTextareaSource, /const observer = new ResizeObserver\(\(entries\) => \{.*if \(width === lastWidth\) return.*measureLayout\(\)\s*\}\)/s)
  assert.match(draftTextareaSource, /rows=\{1\}/)
  assert.match(draftTextareaSource, /setDraftText\(rawNext\)/)
  assert.match(draftTextareaSource, /overflow-y-hidden/)
  assert.match(draftTextareaSource, /overflow-y-auto/)
  assert.match(draftTextareaSource, /height: `\$\{Math\.round\(Number\(layout\.heightPx\) \|\| 0\)\}px`/)
  assert.match(draftTextareaSource, /scrollbarGutter: 'stable'/)
  assert.match(draftTextareaSource, /\}, \[composerDraftSyncVersion, composerDraftText\]\)/)
  assert.match(composerSource, /className=\{?[`"']relative w-full min-w-0 self-start min-h-0 flex flex-col overflow-visible[\s\S]*?\}?\s*>\s*\{\(hasAttachments \|\| hasChips\) && \(/s)
})
