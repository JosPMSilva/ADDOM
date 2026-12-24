import React, { useState } from 'react'
import Icon from '../ui/Icon.jsx'
import PointerMenu, { POINTER_MENU_SEPARATOR } from '../ui/PointerMenu.jsx'
import EditorLanguagePicker from './EditorLanguagePicker.jsx'
import useEditorStore from '../../store/useEditorStore.js'
import useEditorViewPreferences from '../../store/editor-view-preferences-store.js'
import { detectEditorLanguage } from '../../../common/editor/file-languages.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { countProblemsBySeverity, readProblemsPanelDefaultCollapsed, writeProblemsPanelDefaultCollapsed } from './editor-diagnostics-panel-utils.mjs'
import { listEditorLanguages, runEditorStatusCommand, useEditorCursorStatusStore } from './editor-cursor-status.mjs'

/**
 * The folders above the open file, at the start of the status bar. The tab already names
 * the file, so only its folders show, and a file at the project root shows none.
 */
export function EditorBreadcrumb({ filePath = '' }) {
  const { t } = useRendererTranslation(['core'])
  const segments = String(filePath || '').split(/[\\/]/).filter(Boolean).slice(0, -1)
  if (segments.length === 0) return null
  return (
    <nav
      aria-label={t('editor.breadcrumb.ariaLabel', { defaultValue: 'File path' })}
      data-ui="editor-breadcrumb"
      className="flex h-full min-w-0 items-center gap-1 overflow-hidden px-1.5"
      title={segments.join('/')}
    >
      {segments.map((segment, index) => {
        const last = index === segments.length - 1
        return (
          <React.Fragment key={`${index}:${segment}`}>
            {index > 0 ? <Icon name="caret-right" size={10} className="shrink-0 opacity-60" /> : null}
            <span className={last ? 'min-w-0 truncate' : 'shrink-0 truncate'}>
              {segment}
            </span>
          </React.Fragment>
        )
      })}
    </nav>
  )
}

const STATUS_ITEM = 'inline-flex h-full shrink-0 items-center gap-1 px-1.5'
const STATUS_BUTTON = `${STATUS_ITEM} rounded transition-colors hover:bg-surface-border/35 hover:text-text-primary disabled:pointer-events-none`
const TAB_WIDTHS = Object.freeze([2, 4, 8])
const ENCODING_LABELS = Object.freeze({
  utf8: 'UTF-8',
  'utf8-bom': 'UTF-8 with BOM',
  utf16le: 'UTF-16 LE',
  utf16be: 'UTF-16 BE',
})

function menuAboveButton(anchor) {
  const rect = anchor.getBoundingClientRect()
  // The status bar sits at the bottom, so menus open upward from their button.
  return { point: { x: rect.left, y: rect.top - 4 }, anchor, trigger: anchor, above: true }
}

function buildIndentationItems(t, status, readOnly) {
  return [
    { id: 'spaces', icon: 'text-indent', checked: status.insertSpaces, label: t('editor.statusBar.indentSpaces', { defaultValue: 'Indent with spaces' }) },
    { id: 'tabs', icon: 'keyboard', checked: !status.insertSpaces, label: t('editor.statusBar.indentTabs', { defaultValue: 'Indent with tabs' }) },
    POINTER_MENU_SEPARATOR,
    ...TAB_WIDTHS.map((size) => ({
      id: `width:${size}`,
      icon: 'arrows-out-line-horizontal',
      checked: status.tabSize === size,
      label: t('editor.statusBar.tabWidth', { defaultValue: 'Tab width: {{size}}', size }),
    })),
    POINTER_MENU_SEPARATOR,
    { id: 'detect', icon: 'magic-wand', label: t('editor.statusBar.detectIndentation', { defaultValue: 'Detect from content' }) },
    { id: 'toSpaces', icon: 'arrow-right', disabled: readOnly, label: t('editor.statusBar.convertToSpaces', { defaultValue: 'Convert indentation to spaces' }) },
    { id: 'toTabs', icon: 'arrow-right', disabled: readOnly, label: t('editor.statusBar.convertToTabs', { defaultValue: 'Convert indentation to tabs' }) },
  ]
}

/** Problems, cursor position, indentation, encoding, line endings and language for the open file. */
export default function EditorStatusBar({
  tab = null,
  projectFolder = '',
  problems = [],
  problemsPanelCollapsed = false,
  onToggleProblems,
}) {
  const { t } = useRendererTranslation(['core'])
  const tabId = String(tab?.id || '')
  const readOnly = tab?.readOnly === true
  const status = useEditorCursorStatusStore((state) => state.byTab[tabId] || null)
  const setTabLanguage = useEditorStore((state) => state.setTabLanguage)
  const saveTabWithEncoding = useEditorStore((state) => state.saveTabWithEncoding)
  const wordWrap = useEditorViewPreferences((state) => state.wordWrap)
  const toggleWordWrap = useEditorViewPreferences((state) => state.toggleWordWrap)
  const [menu, setMenu] = useState(null)
  const [languageAnchor, setLanguageAnchor] = useState(null)
  const [problemsDefaultCollapsed, setProblemsDefaultCollapsed] = useState(readProblemsPanelDefaultCollapsed)
  const counts = countProblemsBySeverity(problems)
  // Like the Problems panel, the item shows only when there is something to report.
  const problemsSummary = [
      counts.error > 0 ? t('editor.diagnostics.problems.errorCount', { defaultValue: 'Errors: {{total}}', total: counts.error }) : '',
      counts.warning > 0 ? t('editor.diagnostics.problems.warningCount', { defaultValue: 'Warnings: {{total}}', total: counts.warning }) : '',
      counts.info > 0 ? t('editor.diagnostics.problems.infoCount', { defaultValue: '{{count}} info', count: counts.info }) : '',
    ].filter(Boolean).join(' · ')
  const problemsIcon = counts.error > 0 ? 'x-circle' : counts.warning > 0 ? 'warning' : 'info'
  const problemsTone = counts.error > 0 ? 'text-danger-soft' : counts.warning > 0 ? 'text-warning-soft' : ''
  const encoding = String(tab?.fileEncoding || 'utf8')

  const toggleMenu = (kind, event) => {
    if (menu?.kind === kind) { setMenu(null); return }
    setLanguageAnchor(null)
    setMenu({ kind, ...menuAboveButton(event.currentTarget) })
  }
  const closeMenu = (restoreFocus) => {
    const anchor = menu?.anchor
    setMenu(null)
    if (restoreFocus && anchor?.isConnected) anchor.focus()
  }
  const selectMenuItem = (id) => {
    const kind = menu?.kind
    setMenu(null)
    if (kind === 'problems') {
      // Choosing the default applies it now as well, so the panel matches what was picked.
      const next = !problemsDefaultCollapsed
      setProblemsDefaultCollapsed(next)
      writeProblemsPanelDefaultCollapsed(next)
      onToggleProblems?.(next)
    } else if (kind === 'indentation' && status) {
      if (id === 'spaces' || id === 'tabs') void runEditorStatusCommand(tabId, 'indentation', { insertSpaces: id === 'spaces', tabSize: status.tabSize })
      else if (id.startsWith('width:')) void runEditorStatusCommand(tabId, 'indentation', { insertSpaces: status.insertSpaces, tabSize: Number(id.slice(6)) })
      else if (id === 'detect') void runEditorStatusCommand(tabId, 'detectIndentation')
      else if (id === 'toSpaces' || id === 'toTabs') void runEditorStatusCommand(tabId, 'convertIndentation', id === 'toTabs' ? 'tabs' : 'spaces')
    } else if (kind === 'eol') {
      void runEditorStatusCommand(tabId, 'eol', id)
    } else if (kind === 'encoding' && id !== encoding) {
      void saveTabWithEncoding(projectFolder, tabId, id)
    }
  }
  const menuItems = menu?.kind === 'problems'
    ? [{ id: 'defaultCollapsed', icon: 'rows', checked: problemsDefaultCollapsed, label: t('editor.diagnostics.problems.defaultCollapsed', { defaultValue: 'Default collapsed' }) }]
    : !menu || !status ? [] : menu.kind === 'indentation'
    ? buildIndentationItems(t, status, readOnly)
    : menu.kind === 'eol'
      ? ['LF', 'CRLF'].map((eol) => ({ id: eol, icon: 'arrow-elbow-down-left', checked: status.eol === eol, label: eol, detail: eol === 'LF' ? '\\n' : '\\r\\n' }))
      : Object.entries(ENCODING_LABELS).map(([id, label]) => ({ id, icon: 'floppy-disk', checked: encoding === id, label }))
  const menuLabel = menu?.kind === 'problems'
    ? t('editor.diagnostics.problems.preferences', { defaultValue: 'Problems panel preferences' })
    : menu?.kind === 'indentation'
    ? t('editor.statusBar.indentationMenu', { defaultValue: 'Indentation' })
    : menu?.kind === 'eol'
      ? t('editor.statusBar.eolMenu', { defaultValue: 'Line endings' })
      : t('editor.statusBar.encodingMenu', { defaultValue: 'Save with encoding' })

  return (
    <div
      role="status"
      aria-label={t('editor.statusBar.ariaLabel', { defaultValue: 'Editor status' })}
      data-ui="editor-status-bar"
      className="flex h-6 shrink-0 items-center justify-between gap-2 overflow-hidden border-t border-divider bg-surface px-1.5 text-[11px] text-text-tertiary"
    >
      <EditorBreadcrumb filePath={tab?.filePath} />
      {counts.total > 0 ? (
        <button
          type="button"
          onClick={() => onToggleProblems?.(!problemsPanelCollapsed)}
          aria-expanded={!problemsPanelCollapsed}
          title={t('editor.statusBar.toggleProblems', { defaultValue: 'Show or hide Problems' })}
          // The counts are the Problems panel's toggle, so they read as pressed while it is open.
          className={`${STATUS_BUTTON} ${problemsTone} ${problemsPanelCollapsed ? '' : 'bg-surface-border/35'}`}
        >
          <Icon name={problemsIcon} size={12} />
          <span className="truncate">{problemsSummary}</span>
        </button>
      ) : null}
      {counts.total > 0 ? (
        <button
          type="button"
          onClick={(event) => toggleMenu('problems', event)}
          aria-haspopup="menu"
          aria-expanded={menu?.kind === 'problems'}
          aria-label={t('editor.diagnostics.problems.preferences', { defaultValue: 'Problems panel preferences' })}
          title={t('editor.diagnostics.problems.preferences', { defaultValue: 'Problems panel preferences' })}
          data-ui="editor-status-problems-menu-trigger"
          // Vertical dots in a narrow slot, so the menu takes little room beside the counts.
          className="-ml-1 inline-flex h-full w-4 shrink-0 items-center justify-center rounded transition-colors hover:bg-surface-border/35 hover:text-text-primary"
        >
          <Icon name="dots-three-vertical" size={13} />
        </button>
      ) : null}
      {status ? (
        <div className="ml-auto flex min-w-0 items-center gap-0.5 tabular-nums">
          <button
            type="button"
            className={STATUS_BUTTON}
            title={t('editor.statusBar.goToLine', { defaultValue: 'Go to line' })}
            onClick={() => void runEditorStatusCommand(tabId, 'gotoLine')}
          >
            {t('editor.statusBar.position', { defaultValue: 'Ln {{line}}, Col {{column}}', line: status.line, column: status.column })}
          </button>
          <button
            type="button"
            className={STATUS_BUTTON}
            aria-haspopup="menu"
            aria-expanded={menu?.kind === 'indentation'}
            title={t('editor.statusBar.indentationMenu', { defaultValue: 'Indentation' })}
            data-ui="editor-status-indentation"
            onClick={(event) => toggleMenu('indentation', event)}
          >
            {status.insertSpaces
              ? t('editor.statusBar.spaces', { defaultValue: 'Spaces: {{size}}', size: status.tabSize })
              : t('editor.statusBar.tabSize', { defaultValue: 'Tab size: {{size}}', size: status.tabSize })}
          </button>
          <button
            type="button"
            className={STATUS_BUTTON}
            aria-haspopup="menu"
            aria-expanded={menu?.kind === 'encoding'}
            disabled={readOnly}
            title={t('editor.statusBar.encodingMenu', { defaultValue: 'Save with encoding' })}
            data-ui="editor-status-encoding"
            onClick={(event) => toggleMenu('encoding', event)}
          >
            {ENCODING_LABELS[encoding] || encoding}
          </button>
          <button
            type="button"
            className={STATUS_BUTTON}
            aria-haspopup="menu"
            aria-expanded={menu?.kind === 'eol'}
            disabled={readOnly}
            title={t('editor.statusBar.eolMenu', { defaultValue: 'Line endings' })}
            data-ui="editor-status-eol"
            onClick={(event) => toggleMenu('eol', event)}
          >
            {status.eol}
          </button>
          <button
            type="button"
            className={`${STATUS_BUTTON} ${wordWrap ? 'bg-surface-border/45 text-text-primary' : ''}`}
            aria-pressed={wordWrap}
            aria-label={t('editor.statusBar.wordWrap', { defaultValue: 'Word wrap' })}
            title={t('editor.statusBar.wordWrapTitle', { defaultValue: 'Word wrap ({{shortcut}})', shortcut: 'Alt+Z' })}
            data-ui="editor-status-word-wrap"
            onClick={toggleWordWrap}
          >
            <Icon name="lucide:text-wrap" size={12} />
          </button>
          {status.language ? (
            <button
              type="button"
              className={`${STATUS_BUTTON} min-w-0`}
              aria-haspopup="listbox"
              aria-expanded={!!languageAnchor}
              title={t('editor.statusBar.languagePicker', { defaultValue: 'Language mode' })}
              data-ui="editor-status-language"
              onClick={(event) => {
                setMenu(null)
                setLanguageAnchor(languageAnchor ? null : event.currentTarget)
              }}
            >
              <span className="truncate">{status.language}</span>
            </button>
          ) : null}
        </div>
      ) : null}
      <PointerMenu
        menu={menu}
        items={menuItems}
        label={menuLabel}
        dataUi={menu ? `editor-status-${menu.kind}-menu` : ''}
        onClose={closeMenu}
        onSelect={selectMenuItem}
      />
      {languageAnchor ? (
        <EditorLanguagePicker
          anchor={languageAnchor}
          languages={listEditorLanguages(tabId)}
          currentId={status?.languageId || ''}
          overridden={tab?.languageOverride === true}
          detectedName={resolveDetectedLanguageName(tabId, tab?.filePath)}
          onClose={(restoreFocus) => {
            const anchor = languageAnchor
            setLanguageAnchor(null)
            if (restoreFocus && anchor?.isConnected) anchor.focus()
          }}
          onSelect={(languageId) => {
            const anchor = languageAnchor
            setLanguageAnchor(null)
            setTabLanguage(tabId, languageId)
            if (anchor?.isConnected) anchor.focus()
          }}
        />
      ) : null}
    </div>
  )
}

function resolveDetectedLanguageName(tabId, filePath = '') {
  const detectedId = detectEditorLanguage(filePath)
  return listEditorLanguages(tabId).find((language) => language.id === detectedId)?.name || detectedId
}
