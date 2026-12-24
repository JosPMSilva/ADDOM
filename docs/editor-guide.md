# Editor Guide

The editor opens project files beside your conversations, with diagnostics, formatting, previews and
inline Git changes.

## Open And Edit Files

- Select a file in the tree, or press `Ctrl/Cmd+P` to open one by name.
- `Ctrl/Cmd+Shift+F` searches the project.
- **New file** and **New folder** start in the folder you last used in the tree. You can change the path.
- `Ctrl/Cmd+S` saves. Each save you make is kept as a file revision, so you can restore it from
  **Artifacts**.
- `Ctrl/Cmd+\` opens the current file to the side. You can also drag a tab to the right half. Two files
  show at once, and one file can show on both sides.
- `Ctrl/Cmd+Shift+T` reopens the last closed tab.

The status bar shows problems, position, indentation, encoding, line endings and language. Select an
item to change it.

### Files That Change On Disk

If a file changed elsewhere, your unsaved edits are kept and the editor says so. **Compare** shows the
file on disk beside your text: you can go on editing, and the arrows between them take a change from
disk. Where both changed the same place, **Keep both** adds the lines from disk under yours. **Done** goes
back to the editor. Saving asks first unless you compared the versions: overwrite the file, reload it or
cancel. When a project has too many folders to watch, the editor says so; refresh or
reopen files to see outside changes.

## Language Support

Highlighting works for many languages without setup. The features below use tools from your project or
your computer. ADDOM does not install them, and an action stays off until its tool is found.

| Language | Navigation, hover and outline | Problems | Format | Fix |
|---|---|---|---|---|
| JavaScript, TypeScript | TypeScript (`tsserver`) | ESLint with a project config | Biome with a project config | ESLint |
| Python | Pyright | Pyright | Ruff with a project config | Ruff |
| Rust | rust-analyzer, in a Cargo project | rust-analyzer | rust-analyzer | No |
| Go | gopls, in a Go module | gopls | gopls | No |
| C, C++ | clangd, with `compile_commands.json` or `compile_flags.txt` | No | clang-format with a project config | clang-tidy with a project config |
| C# | csharp-ls, in a project or solution | No | CSharpier | `dotnet format` |
| Java | jdtls, in a Maven or Gradle project | No | jdtls | jdtls |
| JSON, JSONC, CSS | No | No | Biome with a project config | No |
| SCSS, LESS, Markdown, HTML, YAML | No | No | Prettier | No |
| TOML | No | No | Built in, for files without comments | No |

When a tool or project file is missing, the outline shows a setup hint that names it. INI and `.env`
files are not formatted.

**Format** is a button above the file. Its menu holds **Format on save**. **Fix** applies every automatic
fix for the file.

## Problems And Outline

- Select the problem counts in the status bar to open the Problems list for the file.
- The outline lists the file's symbols. Select one to go to it.

## Review Git Changes

Changed lines are marked beside the line numbers. Select a mark to see the change, then **Stage** or
**Discard** it. Select some of its lines to stage or discard only those; the buttons stay off when the
selection cannot be separated safely.

Switch between **Unstaged** and **Staged** when a file has both. The staged view is read-only and offers
**Unstage**.

Marks are hidden while a file has unsaved edits, because they would not match what Git sees. A file with
merge conflicts shows its markers; resolve them in the [Git panel](./git-guide.md#resolve-conflicts).

## Previews

- **Markdown:** `Ctrl/Cmd+Shift+V` shows the preview beside the source, with math, diagrams and front
  matter. Project links open in the editor and web links in your browser. Images from project files show
  a placeholder.
- **Images:** shown with zoom.
- **PDF:** pages, zoom, text selection and password prompts.

Other binary files open in their own application.

## Use AI On A Selection

Select code and choose **Explain**, **Fix**, **Refactor** or **Generate tests** from the AI button. ADDOM
puts the request and the code in the message box for you to review and send.

Inline completion suggests code as you type, using a provider you have set up.

## Related Guides

- [Git Guide](./git-guide.md)
- [Artifacts Guide](./artifacts-guide.md)
- [Command Palette and Shortcuts](./command-palette-and-shortcuts.md)
