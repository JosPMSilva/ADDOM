import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const source = fs.readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/renderer/components/ChatPanel.jsx'),
  'utf8',
)

test('ChatPanel forwards timeline metadata instead of hardcoding a null timelineBlockMeta', () => {
  assert.match(source, /buildTimelineBlocksWithMeta/)
  assert.match(source, /const \{ timelineBlocks, timelineBlockMeta \} = useMemo\(\(\) => \{/)
  assert.doesNotMatch(source, /const timelineBlockMeta = null/)
})

test('context recovery action reaches both settled and live message bubbles through the compaction command', () => {
  const view = fs.readFileSync('src/renderer/components/chat/ChatPanelView.jsx', 'utf8')
  const timeline = fs.readFileSync('src/renderer/components/chat/ChatPanelTimelineArea.jsx', 'utf8')
  assert.match(source, /sendCompactionCommand\('\/compact', undefined, \{ preserveComposerContext: true \}\)/)
  assert.match(view, /onCompactThread=\{handleCompactThread\}/)
  assert.equal((timeline.match(/onCompactThread=\{onCompactThread\}/g) || []).length, 1)
  assert.equal((readTurnBlocksSource().match(/onCompact=\{onCompactThread\}/g) || []).length, 2)
})

test('interrupted turn continuation is wired from ChatPanel to every execution stream', () => {
  const viewSource = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/renderer/components/chat/ChatPanelView.jsx'),
    'utf8',
  )
  const timelineSource = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/renderer/components/chat/ChatPanelTimelineArea.jsx'),
    'utf8',
  )
  assert.match(source, /handleContinueInterruptedTurn/)
  assert.match(viewSource, /onContinueInterruptedTurn=\{handleContinueInterruptedTurn\}/)
  assert.equal((timelineSource.match(/onContinueInterruptedTurn=\{onContinueInterruptedTurn\}/g) || []).length, 3)
  // The memoized turn rows pass it on to TurnShell and the runbook header.
  assert.equal((readTurnBlocksSource().match(/onContinueInterruptedTurn=\{onContinueInterruptedTurn\}/g) || []).length, 2)
})

function readTurnBlocksSource() {
  return fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/renderer/components/chat/TimelineTurnBlocks.jsx'),
    'utf8',
  )
}

test('execution streams receive final-answer transition state and replace legacy runbooks', () => {
  const timelineSource = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/renderer/components/chat/ChatPanelTimelineArea.jsx'),
    'utf8',
  )
  const shellSource = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/renderer/components/chat/TurnShell.jsx'),
    'utf8',
  )
  const turnBlocksSource = readTurnBlocksSource()
  assert.match(timelineSource, /import \{ MemoTimelineMessageTurn, MemoTimelineRunbookStream \} from '\.\/TimelineTurnBlocks\.jsx'/)
  assert.match(turnBlocksSource, /import TurnShell from '\.\/TurnShell\.jsx'/)
  assert.doesNotMatch(timelineSource, /RuntimeRoleTurnShell/)
  assert.match(turnBlocksSource, /finalAnswerStarted=\{hasVisibleMessageContent\(message\)\}/)
  assert.match(turnBlocksSource, /dockSource="timeline"/)
  assert.doesNotMatch(timelineSource, /dockSource="streaming"/)
  assert.match(timelineSource, /resolveTimelineMessageBlocks\(timelineBlocks, streamingMessage\)/)
  assert.match(timelineSource, /const shouldRenderRunbook = !isLiveRunbook && !liveTurn/)
  assert.doesNotMatch(timelineSource, /streamingFooterActive/)
  assert.match(shellSource, /data-turn-shell-slot="execution"/)
  assert.match(shellSource, /data-turn-shell-slot="answer"/)
  // Changed files open in the Changes panel; the turn keeps only their count.
  assert.match(shellSource, /useShowTurnChanges\(turnId\)/)
  assert.doesNotMatch(shellSource, /TurnFileChangesCard/)
  assert.match(shellSource, /shouldRenderExecutionTurn/)
})

test('timeline and composer use non-overlapping sibling layout without a measured safe inset', () => {
  const viewSource = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/renderer/components/chat/ChatPanelView.jsx'),
    'utf8',
  )
  const timelineSource = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/renderer/components/chat/ChatPanelTimelineArea.jsx'),
    'utf8',
  )
  const virtualizationSource = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/renderer/components/chat/use-timeline-virtualization.jsx'),
    'utf8',
  )
  const bottomAnchorSource = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/renderer/components/chat/use-chat-panel-bottom-anchor.mjs'),
    'utf8',
  )

  assert.match(viewSource, /data-ui="chat-timeline-region"/)
  assert.match(viewSource, /data-ui="chat-composer-region"/)
  assert.match(viewSource, /key=\{activeThreadId \|\| 'no-thread'\}/)
  assert.match(viewSource, /className="relative min-h-0 flex-1"/)
  assert.match(viewSource, /className="relative z-20 shrink-0"/)
  assert.match(timelineSource, /data-ui="chat-timeline-scroll"/)
  assert.match(timelineSource, /useTimelineVirtualization\(\{ timelineBlocks: resolvedTimelineBlocks, scrollContainerRef, threadId: activeThreadId, followingRef \}\)/)
  assert.match(virtualizationSource, /const shouldTrackScrollMetrics = timelineBlocks\.length >= TIMELINE_BLOCK_VIRTUALIZE_MIN_COUNT/)
  assert.match(timelineSource, /blockLayout\.entries\[blockIndex - 1\]/)
  assert.match(timelineSource, /blockLayout\.entries\[blockIndex \+ 1\]/)
  assert.doesNotMatch(virtualizationSource, /const shouldTrackScrollMetrics = \([\s\S]*!isStreaming/)
  assert.doesNotMatch(viewSource, /composerOverlayRef|chat-bottom-safe-inset/)
  assert.doesNotMatch(timelineSource, /chat-bottom-safe-inset/)
  assert.doesNotMatch(bottomAnchorSource, /resolveChatBottomSafeInsetPx|chat-bottom-safe-inset/)
})

test('timeline content fades into the composer boundary without a mask, so text keeps subpixel smoothing', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
  const viewSource = fs.readFileSync(path.join(root, 'src/renderer/components/chat/ChatPanelView.jsx'), 'utf8')
  const runtimeStyles = fs.readFileSync(path.join(root, 'src/renderer/styles/globals-runtime.css'), 'utf8')

  // right-2.5 is the 10px scrollbar, which the fade leaves solid.
  assert.match(viewSource, /pointer-events-none absolute bottom-0 left-0 right-2\.5 h-8 bg-gradient-to-t from-surface to-transparent" data-ui="chat-timeline-bottom-fade"/)
  assert.match(runtimeStyles, /::-webkit-scrollbar \{\s*width: 10px;/)
  for (const [, rule] of runtimeStyles.matchAll(/\[data-ui=['"]chat-timeline-scroll['"]\][^{]*\{([^}]*)\}/g)) {
    assert.doesNotMatch(rule, /mask|backdrop-filter|will-change|opacity/)
  }
})

test('jump-to-latest stays above the timeline content and under the composer menus', () => {
  const viewSource = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/renderer/components/chat/ChatPanelView.jsx'),
    'utf8',
  )

  assert.match(viewSource, /data-ui="chat-jump-to-latest"/)
  assert.match(viewSource, /className="pointer-events-none absolute inset-x-0 bottom-3 z-10 px-4"/)
  assert.match(viewSource, /className="[^"]*shadow-\[0_4px_12px_rgb\(var\(--theme-shadow-rgb\)_\/_0\.18\)\][^"]*"[\s\S]{0,200}data-ui="chat-jump-to-latest"/)
})

test('bottom-anchor observers rebind when a keyed thread timeline is replaced', () => {
  const bottomAnchorSource = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/renderer/components/chat/use-chat-panel-bottom-anchor.mjs'),
    'utf8',
  )

  const scrollListenerEffect = bottomAnchorSource.match(
    /useEffect\(\(\) => \{[\s\S]*?timelineNode\.addEventListener\('scroll',[\s\S]*?\n\s*\}, \[([^\]]*)\]\)/,
  )?.[1] || ''
  assert.match(scrollListenerEffect, /activeThreadId/)
})
