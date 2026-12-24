import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const read = (file) => fs.readFileSync(path.resolve(file), 'utf8')

// Side panel headers sit on the window controls' 28px columns; other icon rows keep 24px targets (WCAG 2.2 SC 2.5.8).
test('panel headers and the terminal toolbar use 28px columns; the projects header and IconButton use 24px buttons', () => {
  const header = read('src/renderer/components/chat/ChatCompanionAreaHeader.jsx')
  assert.match(header, /HEADER_BUTTON_CLASS = 'flex size-7 items-center/)
  assert.match(header, /className="flex shrink-0 items-center" data-ui="chat-companion-header-actions"/)
  const toolbar = read('src/renderer/components/chat/ChatTerminalDockToolbar.jsx')
  assert.match(toolbar, /'inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary'/)
  assert.match(toolbar, /className="flex shrink-0 flex-wrap items-center"/)
  assert.match(read('src/renderer/components/workspace/WorkspaceRailShell.jsx'), /md:h-6 md:w-6/)
  assert.match(read('src/renderer/components/workspace/WorkspaceRail.jsx'), /md:h-6 md:w-6/)
  assert.match(read('src/renderer/components/ui/IconButton.jsx'), /sm: 'h-6 w-6 text-sm'/)
})
