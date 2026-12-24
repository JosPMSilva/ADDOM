// Square icon buttons in the action rail; the label lives in aria-label and the tooltip.
// Each editor group has one tab panel showing its active tab's file (APG Tabs: each tab names
// the panel it controls). One file can show in both groups, so the ids carry the group.
export function editorTabPanelId(group = 'main') {
  return group === 'side' ? 'editor-tab-panel-side' : 'editor-tab-panel'
}

export function editorTabDomId(tabId = '', group = 'main') {
  return `editor-tab-${group === 'side' ? 'side-' : ''}${String(tabId).replace(/\s/g, '_')}`
}
