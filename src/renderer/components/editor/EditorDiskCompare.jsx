import React from 'react'
import ArtifactDiffView from '../artifacts/ArtifactDiffView.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { getModelRegistryEntry } from '../../store/editor-model-registry.js'
import { describeCompareBlocks } from './disk-compare-blocks.mjs'

const ARROW_SELECTOR = '.revertButton, .arrow-revert-change'
const ARROW_LABELS = { disk: 'compareTake', mine: 'compareUndoMine', both: 'compareReplaceMine' }

/** Offers Keep both beside a place changed on both sides, and says what each arrow does. */
function attachCompareActions(diffEditor, monaco, { uri, t }) {
  const editor = diffEditor.getModifiedEditor()
  let widgets = []
  let blocks = []

  const keepBoth = ({ after, lines }) => {
    const column = editor.getModel().getLineMaxColumn(after)
    const text = lines.map((line) => `\n${line}`).join('')
    editor.pushUndoStop()
    editor.executeEdits('keep-both', [{ range: new monaco.Range(after, column, after, column), text }])
    editor.pushUndoStop()
    editor.focus()
  }

  const refresh = () => {
    for (const widget of widgets) editor.removeContentWidget(widget)
    widgets = []
    blocks = describeCompareBlocks(diffEditor.getLineChanges(), {
      opened: getModelRegistryEntry(uri)?.savedContent || '',
      disk: diffEditor.getOriginalEditor().getValue(),
      mine: editor.getValue(),
    })
    for (const block of blocks) {
      if (!block.keep) continue
      const node = document.createElement('button')
      node.type = 'button'
      node.dataset.ui = 'editor-compare-keep-both'
      node.className = 'ml-4 whitespace-nowrap rounded-full border border-surface-border bg-surface-panel px-2.5 text-xs leading-[19px] font-medium text-text-primary hover:bg-surface-panel-muted-strong'
      node.textContent = t('sourceControl.conflict.keepBoth')
      node.addEventListener('click', () => keepBoth(block.keep))
      const widget = {
        getId: () => `keep-both-${block.mineStart}`,
        getDomNode: () => node,
        getPosition: () => ({
          position: { lineNumber: block.mineStart, column: editor.getModel()?.getLineMaxColumn(block.mineStart) || 1 },
          preference: [monaco.editor.ContentWidgetPositionPreference.EXACT],
        }),
      }
      widgets.push(widget)
      editor.addContentWidget(widget)
    }
  }

  // The arrows are Monaco's own. Their label depends on the block, found by the line under the pointer.
  const labelArrow = (event) => {
    const arrow = event.target?.closest?.(ARROW_SELECTOR)
    if (!arrow) return
    const target = editor.getTargetAtClientPoint(event.clientX, event.clientY)
    const line = target?.detail?.afterLineNumber ?? target?.position?.lineNumber
    const block = blocks.find((item) => line === item.mineStart)
    if (block) arrow.title = t(`editor.panel.${ARROW_LABELS[block.kind]}`)
  }

  const root = diffEditor.getContainerDomNode()
  root.addEventListener('mouseover', labelArrow, true)
  const listener = diffEditor.onDidUpdateDiff(refresh)
  refresh()
  diffEditor.onDidDispose(() => {
    root.removeEventListener('mouseover', labelArrow, true)
    listener.dispose()
  })
}

/** The file on disk beside the tab's unsaved text, which stays editable. */
export default function EditorDiskCompare({ tab }) {
  const { t } = useRendererTranslation(['core'])
  return (
    <div data-ui="editor-disk-compare" className="absolute inset-0 z-30 bg-surface">
      <ArtifactDiffView
        base={tab.diskCompare.content}
        comparison="disk"
        language={tab.language}
        filePath={tab.modelUri}
        liveModelPath={tab.modelUri}
        onLiveMount={(editor, monaco) => attachCompareActions(editor, monaco, { uri: tab.modelUri, t })}
      />
    </div>
  )
}
