# Changelog

This changelog is maintained going forward from the current repository baseline.

## Unreleased

## 0.3.0-beta

Changes since 0.2.0-beta. ADDOM is now licensed under the Mozilla Public License
2.0 (MPL-2.0); previously distributed MIT copies keep their original terms.
Official downloads are Windows only for this release (see
[the developer's note](./README.md#a-note-from-the-developer-about-macos-and-linux)).

### Providers and models

- **Continue with ChatGPT.** Sign in with a ChatGPT plan in Settings › Providers
  and chat on it with ADDOM's own tools, approvals and compaction. It is the
  default OpenAI route; an OpenAI API key still works and is used for image
  generation.
- Refreshed the curated model lists for every provider from models.dev, with
  the current OpenAI, Anthropic, Gemini, Grok, Kimi, Mistral and DeepSeek
  models, including Claude Opus 5.6 and Sonnet 5.6. Deprecated models were
  removed. New defaults: Claude Sonnet 5.6 and Gemini Helium.
- Reasoning effort controls for every route that supports them, including
  DeepSeek, Kimi, Gemini, Grok, Mistral, OpenRouter and local models. A role
  keeps its own effort.
- A new thread starts on the route you last picked, and a model picked in a
  thread stays with that thread. The chat mode (Execute, Plan or Thinking)
  belongs to its thread too. The model menu and
  composer rail are simpler, and models that cannot use tools are hidden in
  Execute mode.
- Anthropic: conversation and system prompt are both cached, thinking is
  summarized, and long thinking no longer reads as a stalled turn. A thread
  keeps working after compaction on Claude models that check earlier thinking
  against the conversation.
- Ollama keeps the model loaded for 30 minutes between requests.
- Dropped provider streams reconnect instead of failing the turn.
- Mistral is asked to watermark generated text, and the provider notice says
  that replies come from AI and can be wrong.

### Chat and turns

- Write while a turn runs: Enter adds the message to the running turn, Tab
  queues it for after. Queued messages can be edited, sent now or removed,
  survive a restart, and can carry images and files.
- Each turn shows one execution stream: steps named by what they did, text
  written between steps, compactions at their place, and who started the turn.
  The finished header names failed steps in quiet text; a failure card's
  technical details show the raw error.
- A command that ends with an error code names the code on its row. Text the
  command printed is no longer taken for its exit code.
- Running agents have an accent-colored dot; finished ones stay grey.
- The revision menu in Artifacts has one line per request, named by its message
  and showing everything that request changed. Its single edits open below it.
- Artifacts says when a file has changed since its latest recorded revision.
- A long file list in Artifacts can be filtered by name or folder.
- The command palette opens Git, Changes and the browser.
- Searching the terminal's output highlights and counts the matches instead of closing the panel with an error.
- The terminal's right-click menu stays whole near the bottom and the edges.
- Terminal output sent to the chat or copied is what the screen shows: progress lines drawn over
  since are left out, and a line wrapped by a narrow panel stays one line.
- Browser steps are named by the button or field they used, and a screenshot or
  printed page by what it is, instead of page code and time-stamped file names.
- A screenshot the agent takes shows as a small picture under its step. Click it to see
  what the agent saw at full size.
- The numbers of the first two setup steps sit in the middle of their circles.
- Chat text is as sharp as the rest of the window on screens at 100% scaling.
- On Windows the app icon is a colored tile with a light logo, so it stands out
  on dark and light taskbars at every size. The icon by the clock is the same.
- A helper agent starts when the model names its provider and model as one label.
- When a provider declines a reply, the turn says so and the partial text is
  removed. If nothing ran in that turn, later requests leave the message out.
- An edit that was refused and then done no longer leaves "1 step failed" on a running turn.
- The Send and Stop icon is easy to see in the light theme with every accent color.
- Stopping a turn with Esc takes a second press, so a stray one cannot end it.
- Continue after you stop the newest turn; Retry when the latest turn failed or
  was stopped. When a command finishes after you stopped, the notice names it and
  **Use the result** hands its output to the model.
- Switching to Full access also settles an approval already on screen, unless it
  is one Full access still asks about.
- A revised plan highlights the new words and strikes through the removed ones.
- A command stopped with its turn is listed once after the thread is reopened, and
  the next message no longer re-reads the history after it.
- A page's question in the browser shows its message first, with the page's address in small
  text beside the buttons. A download no longer leaves a partial file in your Downloads folder,
  even for an instant, before you accept it.
- A thread that opens with context is named by the request that follows it.
- When ADDOM cannot save something, the turn says so instead of blaming the model.
- When ADDOM is in the background, a system notification tells you that an approval is waiting, or that a turn finished, failed or has a question. Clicking it opens the thread.
- The model still sees earlier screenshots in later turns, also after a compaction, and a restart no longer costs the thread its prompt cache.
- The model knows your local date, time and time zone, also in agents and long turns, without costing the prompt cache.
- Git totals count large new files, and a PDF no longer counts as lines.
- A page that cannot be reached says so in the pane, in the app's colours, with **Reload**.
- A local address clicked in the terminal opens in ADDOM's browser.
- A file chosen from the `@` menu keeps its path in your sentence.
- A task list with notes the model keeps across compaction, docked above the
  composer.
- Answers draw math, Mermaid diagrams, charts and GitHub alerts; tables and
  diagrams can be expanded and copied, long code wraps, and selections can be
  copied or added to the composer.
- Ask for a mockup and the agent shows it live in its reply: buttons, inputs and scripts work, and it
  follows the app's theme. A whole page or a redesign opens in ADDOM's browser instead. A mockup runs
  apart from the app and cannot reach your files or the network.
- Images, PDFs and videos a turn creates or shows appear under the reply.
- `/pipeline`, `/review` and `/council` run inside your turn. The @ menu ranks
  suggestions from Git, and the @ and / menus share one look. The / menu says
  what each command does.
- Searching the project list also finds threads by what was said in them, and shows the matching words under the thread's name.
- The message box is spell-checked in the language ADDOM is shown in as well as in the system's.
- A link in a reply to a page on this computer opens in ADDOM's browser; Ctrl+click opens it in your own.
- Right-clicking a project or a thread in the list opens its actions.
- With **@**, a source file is listed before its test.
- **Commands** shows the finished commands when none is running.
- While an agent works, a row of steps names the step under way instead of counting it as done.
- Internal source references a model leaves in its text after a web search are no longer shown.
- An answer that used the web lists its **Sources**: the pages the model opened, then the other results.
- An agent that looks for a skill in the wrong folder is told where it is, without asking you to approve the read.
- File history marks lines whose only change is indentation, so the diff matches its line counts.
- The agent can attach large files to a page. Before, a file over about 24 MB broke the
  browser's connection, and its last page stayed on top of the side panel.
- When the agent clicks a page's upload button, Windows' file window no longer opens. The agent
  attaches the project file itself, after you approve it.
- The agent sees buttons a page draws as plain boxes, and names an unnamed icon by its row.
  If several file fields fit an upload, it is told which ones instead of using the first.
- When a page's message blocks a click, or a file goes to a hidden field, the agent is told.
- Browser steps name the file they attached and the words they looked for.
- While a local model starts, the turn says it is loading the model, then reading the conversation.
- The browser's page menu can add a screenshot of the page to your message.
- An empty thread greets you with starter prompts; first use is two setup
  steps. A new thread joins the list once you send a prompt or name it.
- OpenAI models can search the web in the main chat. It is on by default and can
  be turned off in `advanced.toml`.
- The estimated cost of a reply on an OpenAI API key includes OpenAI's fee for
  each web search.

### Plans

- After you answer a plan's questions, the chat shows each question with your answer.
- Plan mode writes a managed plan document you can review, revise and
  implement. Implement shows as your own message, a chat order can implement a
  plan under review, and you can leave a plan at any stage.
- Plans are named by their title and saved in the project under
  `.addom/plans/`. The plan's steps fold behind their summary line in the side
  panel.
- A plan ready for review has an Open plan button beside its other actions, and
  a plan that opens by itself no longer leaves the screen you are on.
- When a change to a plan fails or you stop it, the plan you had stays: choose
  Keep current plan to go on with it, or Retry. The model's own explanation now
  shows in the chat.
- After a change of direction that worked, Keep current plan brings back the plan
  you had, with its direction and Implement, until a new plan is written.
- After a restart, the plan's buttons work on the saved plan instead of an older
  version from the thread's history.

### Context and compaction

- ADDOM's own compaction engine runs on every route: it summarizes the
  conversation before the context window fills, keeps the request in place, and
  lets the model search what was summarized (`search_conversation`,
  `read_tool_result`). A failed automatic compaction ends the turn with its
  reason.
- Choose when compaction happens in Settings › Providers › Automatic
  compaction, or with `/auto-compact`; `/compact` compacts now. OpenAI routes
  compact at 90 % of the model's input cap.
- The context meter shows the system, summary and conversation split of the
  last request, counted from what the provider reports.
- Each request carries a Turn State block (mode, plan step, task list) that
  keeps the prompt cache intact across tool rounds.
- Reading a compacted conversation costs less on OpenRouter, Mistral, Moonshot and Grok: ADDOM's own notes keep their place, so the prompt cache still applies.
- The context panel's bar leaves the free part empty, and the thread's total,
  cache reads and cost sit in one list.
- When no earlier message has every word the agent searches for, it gets the
  closest ones, so details left out of a summary are found again.

### Instructions and memory

- ADDOM.md (all projects, private), the project's AGENTS.md (shared) and the
  project's ADDOM.md (private, kept out of Git) are sent with every turn and
  re-read at compaction. The Memory panel has an Instructions tab for them,
  replacing the custom-instructions setting.
- The model saves lasting rules you state in passing to the right file, with
  your own words quoted, in every mode including Plan.
- Skills from the project, your user folder and installed packages are listed
  on every route; built-in skills are served at `addom://skills`.
- Ctrl+S saves the instructions you are editing in Memory.

### Agents

- The model can start helper agents with their own instructions, provider,
  model and effort, run them in parallel, wait for them, and message them both
  ways. Helpers keep their own task list, compact their own context, and
  report inside the turn.
- An agent's conversation opens in the side panel, beside the chat, and can
  switch to a full view and back. Your unsent message and reading position are
  kept.
- Agents change files by default, under the orchestrator's review. In Full
  access they can also run foreground commands in their own workspace.
- One run budget per task, set in Settings › Agents; helpers get time and cost
  signals.

### Tools, commands and the browser

- The browser opens in the side panel with up to 10 tabs shared by you and the
  agent, kept per thread across restarts. The agent can click, type, press
  keys, take screenshots of an element, region or full page, and size the
  viewport. It can also record the open page as a video, under a name it
  chooses, that plays under the reply.
- While the agent works in a page, the page says so and holds back your clicks and
  scrolling, so you never undo each other's work. **Stop** ends the turn.
- The agent can drag, double-click and right-click in the browser, and click a
  point on a map or drawing, so it can test sliders, maps and drag and drop.
- The agent can take a picture a chosen moment after a click or another action,
  to see an animation partway, and see a page as it prints on A4 or Letter, with
  the number of sheets. A page's print button opens no dialog while the agent acts.
- Pages can ask questions and offer files. A page's question appears over the
  page and waits for an answer, instead of being answered No unseen. A download
  is saved in Downloads once you or the agent accept it, instead of being
  dropped without a word.
- A page with unsaved changes asks whether to leave it, instead of ignoring
  links, Reload and new addresses.
- The agent reads forms better: each field comes with its label, type and
  whether it is ticked. PDFs open in the browser's viewer, where the agent can fill
  in a form, and the viewer's download button saves the filled copy.
- The agent fills in many fields of a form in one step, and the approval card lists
  them all. In a PDF it sees every box numbered on a
  picture of the page and reads each value back.
- The agent can read the text of a PDF in your project, page by page.
- The agent can click a button that is partly covered, as you can.
- The agent can test a page in dark or light mode and offline.
- A thread keeps its saved browser tabs when several parts of the app read them at
  the same moment, as can happen right after a start.
- Sites that work offline can do so in the browser; before, their offline part
  never started. This also holds when your Windows profile has a long path.
- Screenshots of a whole page or a tall element no longer lose their right edge,
  and a sticky header stays at the top.
- Browser settings: search engine, how long cookies are kept, blocked sites and
  deleting browsing data. Cookies and site data are now kept for each thread by
  default, so closing the browser no longer loses what a page saved.
- Allowing one field of a form also covers its other fields. Sending it,
  passwords and payment cards still ask.
- `fetch_page` reads HTML and text formats such as Markdown, JSON, XML and
  YAML, names the response status and media type, and can be allowed for a
  site for the rest of the turn. A page too large to keep whole is shortened
  and says so instead of ending the turn, and a failed connection gives its
  reason.
- Background commands can pause and wake; foreground commands run under a
  Windows job supervisor, and processes they leave behind show in the Commands
  panel and can be stopped. A windowed program such as Godot, run from
  PowerShell, is waited for, so its last output and exit code are kept.
- Rarely used tools load on demand (`tool_search`), so each request is smaller.
- `file_outline` and ranged reads replace whole-file reads where they can.
- Every command in a chain is judged before anything runs, delete and move
  targets are checked on Windows, macOS and Linux, and system and profile
  folders are refused in every permission mode. Full access asks for
  confirmation once and stays visible beside the composer.
- Each thread keeps its own permission mode; Settings › Safety sets the default.
- In Ask, more project searches run without a question (`Select-String`,
  `git grep`, `git ls-files`, `git blame`), while a search or Git command whose
  options can start a program or write a file (`rg --pre`, `git diff --output`)
  now asks first.
- Approval cards say in plain words what an action touches and for how long. A
  request waiting in another thread names it and opens it from the notice.
- Quitting while agent commands run asks whether to stop them or leave them
  running, and lists them by thread.
- Local PDFs can be read; vision routes can look at a single page.
- An agent's edit no longer fails when another program, such as a dev server or an
  antivirus scanner, has the file open for a moment.

### Git

- A rebuilt Git panel lists Conflicts, Staged, Changed and Untracked files, opens
  each diff in place, and stages, unstages, commits and discards changes.
- Pick several files in the Git panel with Ctrl+click or Shift+click and stage or
  unstage them together.
- Resolve merge conflicts in the panel: keep your side, the incoming side or
  both for each conflict, or ask the agent. Finish or abort a merge, rebase,
  cherry-pick or revert there too.
- Diffs in the Git and Changes panels open at full height, with the file name
  kept in view.
- Switch, create and copy branches from the panel's branch menu, and open
  another worktree as its own project. Switching waits while an agent turn runs,
  an operation is unfinished or the editor has unsaved tabs.
- The agent knows which branch is checked out.

### Workspace and editor

- One side panel with a launcher for the thread's changes, plan, notes,
  commands and agents, and for Git, terminals and browser pages. Two views can
  stack, tabs that do not fit move to a "+N" menu, and the panel can be hidden.
- Changes panel for a turn's file changes, with a combined diff; File history
  with a revision timeline and actions. Undoing a turn restores each file to
  its version from before the turn and refuses if the file changed since.
- When an agent or another program changes a file you are editing, **Compare**
  shows both versions side by side and takes changes one at a time. **Keep both**
  keeps your lines and theirs where both changed the same place.
- The editor opens two files side by side, previews Markdown (with front
  matter), images and PDF, and shows file-type icons.
- The editor's suggestions, Find and Go to line boxes use the app's colors, and
  the chosen suggestion is readable in the light theme.
- GDScript files have their own colors and symbol outline.
- Rust and Go files get hover, navigation, problems and formatting when
  rust-analyzer or gopls is installed.
- Terminal in the side panel with a shell picker. A terminal is not opened in a
  folder that does not exist, and the reason is shown.
- Keyboard shortcuts work on any keyboard layout, with a shortcuts dialog.
  Enter and Escape answer every decision card. Ctrl+B shows or hides the
  project list and Ctrl+Alt+B the side panel.
- Attachments open from the message in your usual program, under their own
  name. Programs, scripts, installers and disk images do not open from a click.
- Projects whose folder is missing are handled, same-named projects are told
  apart, and the pages moved to the title bar. An available update shows as a
  pill in the title bar.
- Hovering a project or thread shows its details beside the list instead of over the
  next thread.

### Appearance

- New theme system: Light and Dark with System and scheduled switching, a set of
  background tones for each (Slate and Paper by default), accent presets (Clay
  by default) and a custom hue, Soft, Standard and High contrast, code
  highlighting schemes, a custom colors editor kept per tone, and theme import
  and export.
- Choose the interface and code fonts; the editor follows the code font.
- Sliders for zoom, density and text size; the default zoom is 110 %.
- One line-icon set and styled tooltips across the app, and the new
  single-stroke AD mark, traced in the startup splash.

### Performance

- Faster startup: the window opens while the key store unlocks, boot loads
  less than half the JavaScript it did, and the packaged app is about a third
  of its former size.
- Threads open on their last rows, revisits fetch only what changed, and
  streamed output is batched.

### Removed or paused

- The OpenAI account (Codex) sign-in route was removed; Continue with ChatGPT
  replaces it.
- The Cursor provider was removed. "Open with Cursor" for files stays.
- Groq, Perplexity and LM Studio are paused: hidden by default, with their
  code and keys kept; `advanced.toml` can show them again.
- macOS and Linux downloads are paused; the code and builds remain for
  development.
- Windows terminals always use ConPTY; the winpty backend is no longer
  included.
- The old memory store was removed: the Memories tab, saved memory nodes,
  memory search in each turn, memory compression and its settings, and saving
  terminal sessions to memory. The local embedding model is no longer
  downloaded. The Memory panel keeps its Instructions and History tabs.

### Other

- Third-party notices cover every bundled library, and the packaged app is
  checked against that inventory.
- Settings › General › About has a link to report a bug or an inappropriate AI
  reply.
- Uninstalling the GitHub build keeps your local history and settings unless you
  clear that option. API keys are always deleted.
- Interface text in 15 languages, with corrected translations.
- Updated Electron to 45.

## 0.2.0-beta

- Added single-instance startup handling that focuses the existing window and
  explains why a second launch did not open another workspace.
- Hardened startup visibility, renderer-load failure handling, chat setup
  failures, provider capability cancellation, and large-workspace shell scans.
- Added release hygiene checks that keep internal planning and operational
  documents out of the public repository.
- Added a manually triggered Microsoft Store artifact workflow with AppX-aware
  output validation; it never publishes or submits a package automatically.
- Made Windows package entry points clean only their selected output channel and
  reject stale or mixed-version artifacts before upload.
- Added packaged-terminal smoke coverage to the Windows CI qualification path.

## 0.1.2-alpha

- Added a signed Microsoft Store package with Store-managed updates and WinGet
  installation through Store product ID `9N3MG7BJRSRB`.
- Refreshed the curated provider/model catalog, including GPT-6 Astra, GPT-6 Sol, GPT-6 Luna, Claude Opus 5.5, and current Gemini, xAI, and OpenRouter entries, with model-specific reasoning, Fast processing, attachment/tool, pricing, and capability settings.
- Hardened tool-call schemas, input validation, result retrieval, edit recovery, and provider-specific image delivery across account and API transports.
- Separated native command output from tool lifecycle events, batched high-volume streaming, and kept command identities and execution rows stable.
- Improved final-answer streaming, long-plan Markdown presentation, execution evidence summaries, command details, and delayed, scrollable command tooltips.
- Repaired first-message thread naming after an initial failed turn and refined companion/editor behavior at constrained widths.
- Updated the bundled ZIP dependency to its patched release for local model-runtime packaging.
- Updated public documentation for the `0.1.2-alpha` release and documented remaining localization gaps.
- Refined editor diagnostics, file-explorer path and action layout, terminal resizing, browser chrome, and local close controls for compact windows.
- Added a calm sidebar update control with available, download-progress, ready, blocked, installing, and failure states.
- Added launch and 30-minute background update checks with explicit user-controlled download and installation.
- Prevented update installation while tasks, approvals, terminals, or unsaved editor tabs are active, with a final idle-state recheck before restart.
- Switched Windows update handoff to silent installation and direct executable relaunch.
- Refined intermittent history, terminal, recovery, diagnostics, question, and memory surfaces to match ADDOM's compact visual language.
- Removed semantic-colored vertical edge accents from prompts, notices, dialogs, banners, recovery cards, and panels.
- Provider/model live qualification remains incomplete; this alpha release has automated coverage, but not a full paid-API streaming matrix.

## 0.1.1-alpha

- Added managed-plan reveal and save-copy actions with revision-safe document handling.
- Improved plan direction controls, companion layout, and project/thread entry behavior.
- Ordered provider settings by the primary product routes: OpenAI, Cursor, OpenRouter, Anthropic, Gemini, DeepSeek, and xAI Grok.
- Added focused coverage for plan workflows, initial thread creation, provider ordering, and preload contracts.
- Updated transitive build dependencies to resolve the current published security advisories.

## 0.1.0-alpha

- Reworked public setup, contribution, privacy, provider, and platform guidance against the current application.
- Updated the in-app Usage Guide and every locale override to the current Settings, Project Knowledge, and Agents surfaces.
- Added documentation drift checks for local links and documented npm scripts.
- Added opt-in Windows updates from official published GitHub releases.
- Sanitized updater failures before IPC and replaced raw provider responses with localized status messages.
- Prepared the initial public alpha release.
