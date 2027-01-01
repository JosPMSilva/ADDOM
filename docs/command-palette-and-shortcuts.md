# Command Palette and Shortcuts

## Who This Is For
- Users who prefer keyboard-driven navigation and actions.
- Power users optimizing frequent workflows.

## Prerequisites
- ADDOM open.
- Project opened for project-scoped commands.

## What This Feature Does
Command Palette centralizes navigation and common actions across chat, editor, and memory with availability checks and disabled reasons.

## Step-by-Step Tasks

### 1. Open Command Palette
1. Press `Ctrl+Shift+P` (Windows/Linux) or `Cmd+Shift+P` (macOS).
2. Type command title or alias.
3. Use arrow keys to select and `Enter` to run.
4. Press `Esc` to close.

### 2. Use Common Navigation Commands
- Open Projects
- Go to Chat
- Go to Editor
- Go to Artifacts
- Go to Memory
- Go to Settings
- Open Project Folder
- Open Git, Changes, Browser, Terminal or Commands in the side panel
- Show or hide the project list
- Show or hide the side panel

### 3. Use Chat Commands
- New thread
- Rename Current Thread, Delete Current Thread
- Focus composer
- Jump to latest message
- Open thread selector
- Open background jobs
- Open Direct Agents Menu (the composer’s Agents menu)
- Open Terminal

### 4. Use Terminal Commands
- The current command-palette action opens the Terminal surface.
- Session creation, switching, takeover, signaling, and closure are available from the Terminal UI when the runtime is supported.

### 5. Use Editor Commands
- Format document when the active file has an active formatter route
- Fix auto-fixable issues when the active file has an active code-action route
- Toggle problems/outline panels
- Markdown: toggle preview
- Markdown: open preview to side
- AI on selection: explain/fix/refactor/tests

### 6. Use Memory Commands
- Open memory panel

### 7. Filter by Category
1. Open the palette.
2. Use the filter chips under the search field:
   - `All`
   - `Recent` (when available)
   - category chips such as `Chat`, `Editor`, `Memory`, and `Navigation`
3. Combine a category filter with search text to narrow results quickly.

## Keyboard Shortcuts
### See Every Shortcut
- Press `Ctrl+/` (`Cmd+/` on macOS), type `/shortcuts` in the chat composer, or run **Keyboard Shortcuts** from the palette.
- The dialog lists every shortcut by area (App, Composer, Chat, Browser, Editor, Terminal). Type to filter by name or key.
- `Ctrl+/` does not open it from the code editor, where it toggles a line comment, or from the terminal.
- Palette commands that have a shortcut show it on their row.

### Other Keyboard Layouts
Shortcuts work on any keyboard layout, and the dialog shows the keys your keyboard prints:
- Letter shortcuts use the key marked with that letter, so `Ctrl+Z` is the Z key on QWERTZ and AZERTY keyboards. On layouts without Latin letters (for example Russian or Greek), the key in the Latin letter's position is used.
- Zoom uses the `+`, `-` and `0` characters wherever your layout has them. `Ctrl+/` uses the `/` character, which may need Shift (`Ctrl+Shift+7` on Portuguese and German keyboards).
- Shortcuts written with `\`, `.`, `[`, `]` or a backtick use the key in that position on a US keyboard, and the dialog shows what your keyboard prints there.
- Characters typed with AltGr never trigger a shortcut.

### Main Shortcuts
- App:
  - `Ctrl/Cmd+Shift+P`: open command palette
  - `Ctrl/Cmd+/`: show keyboard shortcuts
  - `Ctrl/Cmd+Alt+C`: go to the chat composer
  - `Ctrl/Cmd+Alt+T`: open the thread's terminal
  - `Ctrl/Cmd+B`: show or hide the project list (on the Chat page; inside the terminal the key goes to the shell)
  - `Ctrl/Cmd+Alt+B`: show or hide the side panel (on the Chat page)
  - `Ctrl/Cmd++`, `Ctrl/Cmd+-`, `Ctrl/Cmd+0`: zoom the app in, out, or back to its default size
- Composer:
  - `Ctrl/Cmd+.`: next composer mode
  - `Ctrl/Cmd+R`: search the messages you sent in this chat
  - `Ctrl/Cmd+S`: set the draft aside, or put it back when the box is empty
- Browser:
  - `Ctrl+L` or `F6`: go to the address bar
- Terminal:
  - Windows/Linux `Ctrl+Shift+X`: cut selection
  - Windows/Linux `Ctrl+Shift+C`: copy selection
  - Windows `Ctrl+V` or `Ctrl+Shift+V`: paste clipboard
  - Linux `Ctrl+Shift+V`: paste clipboard
  - Windows/Linux `Ctrl+C`: keep native terminal interrupt behavior
  - macOS `Cmd+C`: copy selection
  - macOS `Cmd+V`: paste clipboard
  - `Ctrl/Cmd+Shift+F`: terminal find
  - `Ctrl/Cmd+Shift+K`: clear terminal buffer
  - `Ctrl/Cmd+Shift+Backtick`: new terminal
  - `Ctrl/Cmd+Shift+W`: close the focused terminal session
  - `Ctrl/Cmd+Shift+[` / `Ctrl/Cmd+Shift+]`: switch terminal session
  - Terminal text size: right-click the terminal and choose Zoom in, Zoom out or Reset zoom
- Editor:
  - `Ctrl/Cmd+S`: save active tab
  - `Ctrl/Cmd+P`: open a file by name
  - `Ctrl/Cmd+Shift+F`: search the project
  - `Ctrl/Cmd+\`: open the file to the side
  - `Ctrl/Cmd+Shift+T`: reopen the closed tab
  - `Ctrl/Cmd+Shift+V`: toggle markdown preview for active markdown tab
- Tool approval overlay:
  - `Enter`: approve (when allowed)
  - `Esc`: deny

## Common Pitfalls
### What Can Go Wrong
- Command disabled unexpectedly.
  - Fix: read disabled reason (for example no active thread or no open editor tab).
- Running project-scoped command before opening project.
  - Fix: open/select project first.
- Expecting format/fix commands for unsupported editor file types.
  - Fix: read the disabled reason. `Format` and `Fix` now follow the live capability state for the active file.
- Expecting hidden command names.
  - Fix: search by aliases shown in command definitions (for example "autofix", "outline", "switch project").

## Related Settings
- Agent delegation enablement (affects agent-related commands).
- Editor capabilities and open tab state.

## Related References
- [window.addom API](./reference/window-addom-api.md)
- [Chat Guide](./chat-guide.md)
- [Editor Guide](./editor-guide.md)
