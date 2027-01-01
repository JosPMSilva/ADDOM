# Tools and Approvals

## Who This Is For
- Users who run implementation tasks in Execute mode.
- Users who need safe control over file edits and shell commands.

## Prerequisites
- Chat mode set to `Execute`.
- Provider/model selected.
- Permission mode selected (`Ask`, `Autonomy`, or `Full access`).

## What This Feature Does
ADDOM tools let the assistant read or write files, run commands, use git helpers,
fetch web pages, and delegate work to configured agents. Tool execution remains
policy-controlled and pauses for approval when the selected mode and risk require it.

## Step-by-Step Tasks

### 1. Understand Tool Categories
- File tools: read, write, edit, delete, rename, search/list/find. Reading a file that is not on
  disk returns a staged agent change that was never written, when there is one; a file that was
  deleted or moved reads as not found (with a note that an older version is in the change
  history), never as its last recorded content.
- Git tools: status, diff, log, commit, checkout file. Checking out a file from `HEAD` leaves it
  clean in `git status`, also when Git's line-ending conversion rewrites the file; content you
  had staged for it stays staged. The restore is kept as a file revision and listed as Rolled back
  under the turn's Files changed.
- Command tool: `run_command`.
- Terminal tools: `terminal_session_open|attach|write|resize|signal|close`.
- Web tool: `fetch_page`. It reaches public websites only: a request for `localhost` or a
  private address is refused without an approval prompt, and the assistant is told to call
  local servers with a command or the browser tool instead.
- Browser tool: `browser_action`. See the [Browser Guide](./browser-guide.md).
- Agent tools: list ready models and roles, delegate tasks, message or stop helpers, and apply their
  staged changes.

The [Tool Catalog](./reference/tool-catalog.md) lists every tool.

### 2. Review Approval Prompts
1. The approval appears in its own thread, above the composer. It does not block the rest of the
   app: other threads, panels and the composer stay usable while it waits.
2. Inspect tool name, input, target path, and risk. The card shows when the request expires.
3. Approve or deny.
   - Keyboard shortcuts: `Enter` to approve, `Esc` to deny, while focus is in the approval card.
   - For commands that stay inside the project, `Allow for this turn` runs further project
     commands in the same turn without asking, and `Always allow this command` remembers that
     exact command for this project. Network use, installs, and anything outside the project
     always ask. Remove remembered commands in `Settings > Safety > Always allowed commands`.
   - Project build and test commands run without asking: `npm`/`pnpm`/`yarn`/`bun` `test`,
     `build`, `lint` or `typecheck`, `node --test` (not `--watch`), `pytest`, `cargo`, `go test` and
     `dotnet`/`msbuild`. Other commands the classifier does not recognise ask.
   - Running a package the project does not have installed (`npx`, `npm exec`, `bunx`,
     `pnpm dlx`, `yarn dlx`) counts as network use: the card says the package may be downloaded
     and run, and the command cannot be remembered. With `--offline` the package comes from the
     npm cache instead: the card says so, and the command still cannot be remembered.
   - Outside Full access, each change proposed through `update_instructions`
     requires approval. Review the file and diff, especially for global rules
     that affect every project. Linked instruction files are read-only in ADDOM's
     Instructions panel. Edit the target directly to keep the link intact.
4. While an approval is unresolved, the turn stays visibly pending instead of appearing completed.
5. If you deny a step, ADDOM records that as an intentional restriction, not a crash.
6. For denied steps, assistant may continue with alternatives or request clarification.

### 3. Use Command Safety Controls
1. Open `Settings > Safety`.
2. Confirm the saved execution mode matches how you want Execute turns to behave.
3. Review `Guardrails` to understand which actions still require approval or remain blocked.

### 4. Run Background Commands Properly
1. Use background mode for servers/watchers.
2. Open **Commands** from its button in the chat header to see the commands a thread ran, with
   their output, and to stop background ones. A command that leaves a process running is marked
   "Left running by this command" and can be stopped there too. Each thread's last 10 finished
   background jobs, with the end of their output, are saved in your profile and stay after a
   restart. They are removed with their thread or project.
3. Avoid long-running foreground commands.

### 5. Use Browser Automation Safely
1. Review the browser action target, origin, and approval scope.
2. Approve only the expected page interaction. A file upload card names the exact file and the
   page that receives it; the page can send the file on as soon as it gets it.
   A JavaScript card shows the script itself: it runs with the page's access and can read and
   change the page and send requests as the page.
   In Ask, `Allow` approves one action. On a form field it also covers the form's other fields on
   that page; its buttons, passwords, one-time codes and payment cards ask again. `Allow for this turn` allows ordinary page actions
   such as navigation, inspection, reading, clicking, dragging, typing, selecting options and
   answering the page's questions on the same origin for this turn. A different origin asks
   again; uploads, downloads, JavaScript execution and recording keep separate approvals.
3. Pages and recordings use the browser built into ADDOM. The first recording downloads a small video
   component (ffmpeg) into local app data.

## Thread-Scoped Approvals
Threads can run in the background at the same time (on by default), so tool approvals are
thread-scoped:
- Each approval request carries the originating `threadId` and `turnId`.
- The approval card only appears inside its own thread.
- Threads with a pending approval show `Needs approval` in the thread list until you answer.
- Approvals in threads you are not viewing raise a non-blocking notice with a `Review` action
  (and a system notification when ADDOM is in the background). The title bar shows how many
  approvals are waiting across all threads.
- A turn that finishes, fails or asks you a question while ADDOM is in the background raises a
  system notification too. Clicking it opens the thread; a turn you stop yourself raises none.
  **Settings > General > Notifications** turns off the ones for finished and failed turns.
- Setting, changing, resuming or deleting an [automation](./automations-guide.md) asks in every mode, Full access
  included.
- Cancelling a thread only dismisses approvals belonging to that thread.
- Approval timeouts and countdowns are per-thread.

## Write Conflict Gating
When multiple threads execute concurrently:
- Concurrent reads, reasoning, and non-overlapping tool work are allowed.
- Write-capable tools capture a base revision before execution and check it after writing.
- If another thread wrote to the same file between the read and the write, a conflict is detected.
- Conflicting writes are still recorded in the artifact store but flagged with `conflict: true`.
- A `chat:write-conflict` event is emitted to the originating thread.
- No hidden automatic merge modifies disk state when cross-thread divergence is detected.

## Command Safety Notes
- `permissionMode` is the user-facing execution control. A choice in the chat header applies to that thread only; `Settings > Safety` sets the default for the others:
  - `Ask`: project edits and safe commands run automatically; asks before risky actions, network access, access outside the project, or generating an image on your OpenAI API key.
  - `Autonomy`: runs everything Ask runs, plus other host commands except system-wide installs, and project renames, commits and artifact restores. The first web fetch, browser action or project dependency install in each app session still asks, and so do file deletes and access outside the project.
  - `Full access`: can run destructive commands, perform global installs, and request elevated host access without asking. Deleting or moving anything outside the project still asks every time, in every mode; the system temporary folder is exempt in Full access. Protected locations and prohibited operations stay blocked.
- `Autonomy` never asks for more than `Ask`: an action that runs on its own in Ask also runs on its own in Autonomy.
- Dedicated Plan tools manage local app-owned state without routine approval. Reading the current thread's managed plan document is also automatic; raw writes to managed storage remain blocked, and other threads' documents retain their access checks.
- User-denied approvals do not automatically mark the whole turn as failed.
- First risky web fetches and project dependency installs are remembered per project for the current app session only.
- Install sandbox behavior can enforce safer install pathways.
- Browser actions have their own approval-policy view and can require explicit elevated approval depending on target class/origin.
- Provider-hosted tools are a separate egress boundary from local ADDOM state:
  - Local workspace state, memory, and settings stay on-device by default.
  - Hosted tool paths can still send prompts, selected attachments, and tool activity to provider infrastructure.
  - OpenAI's web search runs on OpenAI's side, so a search does not ask for approval. Pages opened with `fetch_page` still do.
  - OpenAI MCP can additionally forward that data to configured third-party MCP servers.
- ADDOM stops runaway tool-call loops inside a turn: the same calls again and again with the same results. Calls whose results change, such as stepping through a page, count as progress.

## Terminal Sessions
- Terminal sessions are a separate subsystem from `run_command` and `local_shell`.
- Opening a terminal session uses the explicit `terminal_session_open` approval path.
- Reuse actions such as `terminal_session_write` and `terminal_session_signal` stay explicit and do not collapse into undocumented shell passthrough.
- In Ask and Autonomy, a `terminal_session_write` that submits a command is checked like `run_command`: it asks first unless the same command would run without asking through `run_command` in that mode. Literal input that does not press Enter is not prompted.
- Spawned shells keep normal host environment variables but omit credential-shaped values such as API keys, access tokens, passwords, and private keys; provider credentials stored by ADDOM are never injected into terminal sessions.
- Terminal panel visibility and model-facing `terminal_session_*` tool exposure both follow terminal runtime health.
- The live Terminal panel is a real emulator-backed surface:
  - `@xterm/xterm` owns terminal semantics in the renderer
  - PTY bytes stay raw in the live path
  - ADDOM does not fall back to transcript rendering for interactive terminal behavior
- Terminal runtime health is gated by:
  - PTY dependency load/probe state
  - explicit hard-disable env: `ADDOM_DISABLE_TERMINAL_SESSIONS=1`
  - explicit rollout env: `ADDOM_TERMINAL_SESSIONS_ROLLOUT=off|windows_only|all`
- Current rollout is Windows-first:
  - Windows has direct PTY validation for `cmd`, `powershell.exe`, redraw-heavy output, and a fullscreen TUI-style flow
  - additional shells remain dependent on what is installed on the host
  - on macOS and Linux terminals are off by default, because they have not had comparable testing

### Terminal Capability Matrix

| Category | Current capability |
| --- | --- |
| Approval family | `terminal_session_*` tools use the terminal-session approval identity, separate from `run_command`. |
| Model tools | Open, read snapshot, attach, write, resize, signal, and close. |
| Runtime gating | Terminal tool exposure is removed when PTY runtime health is failed or disabled. |
| Renderer surface | Live output is raw PTY bytes rendered by xterm; archived output is read-only. |
| User-to-AI context | Live and archived output reach chat only through the send, explain and summarize actions. |

## Stop Behavior
- Stop is a soft-stop request, not a hard rollback barrier.
- After stop is requested, ADDOM should avoid starting new mutating actions.
- Already-started actions may still finish, so use Artifacts rollback for local file recovery when needed.

## Common Pitfalls
### What Can Go Wrong
- Running destructive command without review.
  - Fix: verify command input before approval.
- Long-running process started in foreground.
  - Fix: re-run in background mode.
- Over-permissive profile in sensitive environment.
  - Fix: switch back to `Ask` and keep the command inside the workspace guardrails.

## Related Settings
- `permissionMode`
- `riskyActionPolicy`
- `approvalCommandRules`
- `commandSafety.showDeveloperOptions`

## Related References
- [Tool Catalog](./reference/tool-catalog.md)
- [Settings Catalog](./reference/settings-catalog.md)
- [Command Palette and Shortcuts](./command-palette-and-shortcuts.md)
