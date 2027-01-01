# Changelog

## Unreleased

## 0.3.2-beta

Changes since 0.3.1-beta. Your settings and threads stay as they are.

### Highlights

- **Automations:** ADDOM can start a chat by itself, once, at intervals (from 5 minutes up to 7 days) or on chosen days, while the app is open or in the tray. Set one on the **Automations** page (**Scheduled** and **Templates** views) or ask an agent, which always shows a confirmation card first. See the [Automations Guide](./docs/automations-guide.md).
- **Richer mockups and cross-provider images:** Mockups inspect the project before drawing and can use your project's own images, fonts and chat attachments, including in 3D scenes. With a saved OpenAI API key, models from every provider can generate images, including for mockups.
- **Notes on a web page:** Choose **Annotate the page** in the browser, click an element and write what should change. Your notes go to the agent with your next message.
- **A better message box:** Quote part of a reply, continue lists, go back through earlier messages, set a draft aside, and find skills, symbols, lines and other chats with `/` and `@`.
- **Faster multi-edit turns and real long-file diffs:** Recent OpenAI models can edit several places and several files in one step. Files over about 1,000 lines now show real added/removed line counts and only the changed hunks.
- **Smoother Windows UI and editor polish:** Chromium's newer canvas drawing engine is enabled on Windows, panel handles stay smooth while a diff is open, and the editor preserves your place when a file changes on disk.

### Automations

- **Scheduled** groups items by what needs your attention first, then active schedules, then paused and ended automations. Mark attention items as read without opening their chat, resume paused ones directly, and search when you have nine or more.
- **Templates** starts common recurring checks (tests, dependencies, daily review, release notes) or opens a chat draft with **Create with ADDOM**.
- Normal runs stay out of the project chat list until they need you, fail, mark something worth a look, or you write in them. Pushing, publishing, rewriting Git history, global installs, deleting outside the project and editing project instructions always wait for you, even in Full access.
- All automations share a configurable daily active-time limit, wait up to an hour for busy projects or locked keys, and report the exact skip reason.
- An automation's page shows its latest five runs, and older ones open in a list that scrolls.

### Mockups and images

- Mockups look at the project before drawing, can show the project's own pictures and fonts (also in 3D scenes) and chat images, and an agent can download a picture into the project for one.
- A mockup of a whole page is shown in the reply, shrunk to fit, and the globe still opens it in the browser at full size. Small mockups take only the width they need.
- With a saved OpenAI API key, models from every provider can generate images. Because images are billed to that key, Ask mode asks first and shows the request.
- Reading a design guide now shows a clear step name in the timeline.
- Opening a page from your computer again in the browser always shows the latest edit, styles included, instead of a saved copy.

### Message box

- Select part of a reply and choose **Quote** to answer that part, with a note if you like. You can send several quotes at once, also in an agent's chat.
- `Shift+Enter` in a numbered, bulleted or `[ ]` list starts the next item and renumbers the ones below.
- In an empty box, the up and down arrows go through the messages you sent in the chat, and `Ctrl+R` searches them.
- `Ctrl+S` sets a draft aside so you can send something else first, and puts it back later.
- `/` also lists your skills, anywhere in a message. `@` also finds symbols and other chats of the project, and `@file:10-40` attaches only those lines.
- Undo works after you pick something from the `/` or `@` menu, and `Enter` no longer sends while you compose Japanese, Chinese or Korean text.

### Chat, models and compaction

- A running turn is one calm stream: the newest step shows the turn's time and is the only row that moves. When the turn ends, its steps fold under **Worked for …**.
- Cards that wait for you share one look. A question shows its options as clear rows, marks the one the agent recommends, and takes an answer in your own words.
- A finished chart or mockup appears while the rest of the answer is still being written, and a mockup taller than about half the window starts folded.
- The project list keeps its **Needs input** mark after a restart, and a generated picture that is also saved in the project shows once.
- When a plan limit stops compaction, ADDOM says so clearly and lets you continue on another model or account. Compaction also asks for less output room before leaving out part of the conversation.
- A streaming chat message stays in one paragraph when its last words arrive late.
- What you can do after a failed or stopped turn shows as quieter buttons on their own line, with **Retry** written out.
- Commands are coloured and shown line by line under a plain name, in the chat and on approval cards.
- The image preview opens below the title bar, so its close button is no longer where the window's is.
- Failures and warnings are as large as the text around them, long tooltips stop at four lines, and the reasoning effort shows as one word beside the model.
- Notices about agents and background commands above the message box follow your chat text size.
- Reading the rest of a saved output has a clear step name, unanswered web searches or provider steps no longer stay stuck, **Switch account** opens Settings at the OpenAI account, and shortened thread titles keep a quoted name after a colon.

### Agents and approvals

- Agents start helpers on the chat's own model unless you or the project's instructions name another, save what each helper request read, cached and wrote, and delete a finished helper's isolated copy of the project cleanly.
- Very short or JSON helper answers reach the calling agent intact, and unread helper results wait in the chat if ADDOM closes before the agent reads them.
- In Ask mode, reading a line range in a project file and stopping a background command started in the same chat no longer ask for approval. Asking before following a linked name outside the project is enforced.
- An approval card no longer says a command uses paths outside the project because of a text pattern with backslashes, such as a filter that leaves out `node_modules`.
- Page scripts on a local address can be allowed for the rest of the turn (other sites still ask each time). Words or comments in scripts no longer trigger delete warnings, and oversized commands are refused with the limit and guidance before showing an approval card.

### Browser, editor and workspace

- The editor keeps your cursor and scroll position when a file changes on disk, shows when more tabs are open, clears Git change marks after a commit made outside ADDOM, and opens the right file when pressing Enter quickly in quick-open.
- The Changes panel keeps a turn's timestamp whole, panel resize handles stay smooth while a diff is open, and shutdown closes the database cleanly without waiting on refused deletes.
- The browser keeps the page size an agent set when the panel opens, reloads a local page when its dev server drops the connection, reports hidden elements with page size instead of missing, tells the agent which element has focus after a key press, and stops reporting URL-only script changes as a page replacement.
- **ADDOM is controlling this page** sits beside a phone-sized page when there is room, so the top of the page stays in view.
- An agent's click reaches the right element when several share a label or an id.
- Long lines wrap in **Memory > ADDOM.md**, each with one line number, and the Changes panel shows no line count for pictures.

## 0.3.1-beta

Changes since 0.3.0-beta. Your settings and threads stay as they are.

### Highlights

- **Web search is remembered.** An agent keeps what it found with OpenAI's web search and the
  pages it opened, also after you change the model in that chat. Before, it forgot them at its
  next step and searched again.
- **Stop really stops.** A form an agent was filling in on a web page no longer changes a moment
  after you press Stop.
- **Easier to tell me what you think.** Settings has a button to share feedback or ideas, and
  **Report a problem** fills in your ADDOM and Windows versions. Nothing is sent until you submit
  it on GitHub.

### Chat and models

- Continuing a chat with Gemini after another model used tools in it no longer shows a technical
  warning above the message box.
- When a plan limit, the provider or the connection stops a turn, **Continue in composer** goes on
  from the finished steps, the message says that changed files are kept, and a plan limit offers
  **Switch account**.
- The reminder about changing provider names the model and provider as the model menu does. The
  menu's tooltip opens beside the list, and Qwen models have a group of their own.
- A new chat's title keeps a name with a question or exclamation mark inside it whole, and no
  longer stops at opening words that only say where.
- File references that name several lines, such as `clock.ts:55–57`, are links and open at the
  first line.
- Pages that could not be opened are named as such, for example "6 pages not opened", instead of
  counting as failed steps. An address that OpenAI's search opened reads as a page.
- In a narrow panel, a group of steps still says how some of them ended. A step that changed
  several files says how many.

### Agents and plans

- Before many agents start, the question lists what each one will do, its model and whether it
  can change files. You can also go on without agents.
- Each agent has its own limit for the number of files it may change, instead of one shared by
  the whole request.
- Comments on a plan are listed above it, each with its own remove button, and the comment box
  shows the paragraph it belongs to. New plans are asked for shorter steps with sub-points.
- A background server started by an agent is named after the program that serves it.

### Browser and editor

- When a page asks a question while an agent fills in a form, clicks, types or chooses from a
  list, the waiting action ends and the agent is told that nothing was sent.
- An agent reads the full name of an icon button, and waiting for an option to appear in a closed
  list works.
- A page of a server on your computer loads again by itself when the server comes back.
- An edit no longer reports a write conflict because an agent's change to the same file is still
  waiting. **View what changed** shows the changes, and a conflict you dismissed or merged stays
  away.

### Settings

- **Settings > General > Notifications** can turn off the notification that ADDOM finished.
  Questions and approvals still notify you.
- Memory shows "Saved" only after you save, and explains why the "Next reply" count is higher
  than the file's own.
- In the light theme, a switch that is off is now clearly visible.

## 0.3.0-beta

Changes since 0.2.0-beta. ADDOM is now licensed under the Mozilla Public License
2.0 (MPL-2.0); previously distributed MIT copies keep their original terms.
Official downloads are Windows only for this release (see
[the developer's note](./README.md#a-note-from-the-developer-about-macos-and-linux)).

Settings and threads from earlier versions may not carry over. Export any
conversation you want to keep before updating.

### Highlights

- **Continue with ChatGPT:** use your ChatGPT plan, with ADDOM's own tools and approvals.
- **A shared browser:** you and the agent use the same pages, and it can fill in web and PDF forms.
- **Plans** you can comment on, revise and implement.
- **Helper agents** with their own models, working in parallel under review.
- **A new Git panel** to stage, commit, switch branches and resolve conflicts.
- **Long conversations** that keep going: ADDOM summarizes earlier work before the context fills.
- **Live mockups** inside the reply.
- **A new look,** with light and dark themes, accents, fonts and sizes.

### Providers and models

- Sign in with a ChatGPT plan in Settings › Providers. It is the default way to
  use OpenAI; an API key still works and is needed to make images.
- Refreshed model lists for every provider, including Claude Opus 5.6 and
  Sonnet 5.6. Deprecated models were removed.
- Reasoning effort for every route that supports it, including local models.
- Each thread keeps its own model, mode and permission. A new thread starts with
  the model you picked last.
- Prompt caching works on more providers, so long threads cost less.
- Dropped connections reconnect instead of ending the turn. When a provider
  declines a reply or your credit runs out, the turn says so.
- A local model says when it is loading and when it is reading the conversation.
  Ollama keeps it loaded for 30 minutes.
- OpenAI models can search the web in the main chat, and the answer lists its
  **Sources**. You can turn this off in `advanced.toml`.

### Chat

- Write while a turn runs: Enter adds the message to it, Tab queues it for after.
  The queue survives a restart.
- Each turn shows its steps under one header, named by what they did, with
  screenshots as small pictures you can open.
- **Continue** after stopping a turn, **Retry** after a failure, and **Use the result**
  when a command finishes after you stopped.
- Ask for a mockup and it runs in the reply, apart from your files and the
  network. A whole page opens in ADDOM's browser.
- Replies draw math, diagrams, charts and tables. Images, PDFs and videos appear
  under the reply.
- A task list with notes stays above the message box and survives compaction.
- `/pipeline`, `/review` and `/council` run inside your turn.
- Searching the project list also finds what was said in a thread.
- Windows notifies you when an approval is waiting or a turn ends while ADDOM is
  in the background.
- The model knows your local date and time.

### Plans

- Plan mode asks what it needs, then writes a plan in the side panel. Comment on
  a paragraph to change it; revisions mark new and removed words.
- **Implement** runs it with your current permissions. You can also approve it in
  the chat, go back to the plan you had, or leave the plan at any point.
- Plans are saved in the project under `.addom/plans/`.

### Context and instructions

- ADDOM summarizes earlier work before the context fills, on every provider. The
  full conversation stays, and the model can search it. `/compact` does it now;
  `/auto-compact` sets when it happens.
- The context meter shows what fills the window and what the thread has cost.
- `ADDOM.md` (all projects), the project's `AGENTS.md` (shared) and its `ADDOM.md`
  (private) go with every turn. Edit them in Memory › Instructions, or state a
  lasting rule in the chat and the model saves it.

### Agents

- The model can start helpers with their own instructions, model and effort, run
  them in parallel, and exchange messages with them.
- Their work opens beside the chat, and you can write to them.
- They can change files by default. Changes stay apart until the main assistant
  reviews and applies them.
- Limits for agents, nesting and cost are in Settings › Agents.

### Browser

- Up to 10 tabs per thread, shared by you and the agent and kept across restarts.
- The agent can click, type, drag, attach project files, answer a page's
  questions, record a video, and test dark mode, offline use and printing.
- It fills in many fields in one step, on web pages and in PDF forms, and the
  approval card lists them all.
- While it works in a page, the page says so and holds back your clicks. **Stop**
  ends the turn.
- Downloads wait for your answer before anything reaches your Downloads folder.
- Settings for the search engine, cookies, blocked sites and browsing data.

### Commands and approvals

- Approval cards say in plain words what an action touches and for how long.
- Every command in a chain is checked before anything runs. System and profile
  folders are refused in every mode, and deleting outside the project always asks.
- **Commands** lists what ran, with its output, including processes a command left
  behind. Quitting asks what to do with those still running.
- PDFs in a project can be read page by page.

### Git

- Review, stage and commit files, or several at once, with diffs in place.
- Resolve conflicts by side or with the agent, and finish or abort a merge,
  rebase, cherry-pick or revert.
- Switch and create branches, and open another worktree as its own project.

### Workspace and editor

- One side panel for changes, plan, notes, commands, agents, Git, terminals and
  browser pages. Two views can stack.
- **Changes** shows what a turn did and can undo it. Artifacts keeps every
  revision and says when a file changed since.
- When you and an agent edit the same file, **Compare** shows both versions, takes
  changes one at a time, or keeps both.
- The editor opens two files side by side, previews Markdown, images and PDFs, and
  supports Rust and Go when their tools are installed.
- Shortcuts work on any keyboard layout, with a list under Ctrl+/.

### Appearance and speed

- Light, Dark, System and scheduled themes, background tones, accents, contrast,
  code colors, custom colors, and theme import and export.
- Interface and code fonts, with zoom, density and text size.
- New app icon and AD mark.
- Faster startup and thread opening. The app is about a third of its former size.
- The interface is available in 15 languages; some screens still use English.

### Removed or paused

- The OpenAI account (Codex) sign-in was replaced by Continue with ChatGPT.
- The Cursor provider was removed. "Open with Cursor" for files stays.
- Groq, Perplexity and LM Studio are hidden by default; `advanced.toml` can show
  them again.
- macOS and Linux downloads are paused. The code and builds remain.
- The old memory store was removed, with its Memories tab and local embedding
  model.

### Installing and removing

- Uninstalling the GitHub build keeps your history and settings unless you clear
  that option. API keys are always deleted.
- Settings › General › About links to the license, the exact source of the build
  and a page to report a problem.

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
