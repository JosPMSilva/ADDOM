# Chat Guide

Chat is where you ask for work, follow it and review what changed.

## Choose A Mode

Pick a mode under the message box. `Ctrl/Cmd+.` moves to the next one.

- **Execute** works on the project: it runs tools and changes files within your permissions.
- **Plan** researches a task and writes a plan. See the [Plans Guide](./plans-guide.md).
- **Thinking** explores or explains a question.

Plan and Thinking can read and research, but do not change project files or run commands.

## Choose A Permission Mode

Use **Permission** in the chat header. The choice applies to the current thread only;
**Settings > Safety** sets the default for threads where you have not chosen one.

- **Ask** runs project edits and safe commands, and asks before risky actions, network access or
  anything outside the project.
- **Autonomy** also runs other project commands. It asks the first time in each app session before web
  access, browser actions or dependency installs.
- **Full access** runs commands and file changes directly, and asks you to confirm when you switch to
  it. An approval already on screen is settled too. Deleting or moving anything outside the project still asks.

Commands do not run in a sandbox. See [Tools and Approvals](./tools-and-approvals.md#command-safety-notes).

## Choose A Model

Pick the provider, model and reasoning effort under the message box. Each thread keeps its own choice,
and a new thread starts with the one you picked last. You can switch models during a conversation.

Execute mode hides models that cannot use tools; **Show models that cannot use tools** lists them.
OpenRouter models are grouped by vendor and show the listed price per 1M tokens.

## Write A Message

- `Enter` sends and `Shift+Enter` adds a line. In an empty box, the up arrow recalls your latest message.
- **+** adds files or images; you can also paste or drop them. See the
  [Attachments Guide](./attachments-guide.md).
- `@` finds project files and agent roles. A chosen file is attached, and its path stays in your
  message. ADDOM asks first for environment files, hidden paths and names that look like keys, because the
  whole file is sent to the provider.
- `/` opens commands:
  - `/compact` summarizes earlier conversation now.
  - `/auto-compact` sets when that happens on its own.
  - `/agent` and `/agents` hand work to saved roles.
  - `/pipeline`, `/council` and `/review` run those workflows in your turn.
  - `/shortcuts` lists keyboard shortcuts.

## Write While A Turn Runs

- `Enter` adds your message to the running turn. The model reads it at its next step.
- `Tab` queues it for after the turn. The queue holds up to five messages, and each starts its own turn.

You can edit, remove or send a queued message early. The queue survives a restart and pauses when a turn
fails, is stopped or asks you a question.

## Follow The Work

Select the turn header to see its steps: what was read, changed and run, with the model's messages
between them. Select a step to see its details or output.

For longer work, a task list sits above the message box.

Press `Esc` twice to stop the turn. Afterwards, **Continue in composer** drafts a message that picks it up again, and
**Retry** sends the same request as a new turn. If a background command finishes after you stopped, a notice above the
message box names it: **Use the result** lets the model read its output and carry on.

If a plan limit, the provider or your connection stops a turn after some steps, **Continue in composer** goes on from
them, and files already changed are kept. At a plan limit, **Switch account** opens your ChatGPT accounts.

## Try A Mockup

Ask for a mockup of a component, feature or page before it is built, such as "show me two ways this
menu could look".

- A small one runs in the reply: its buttons, inputs and scripts work. **Code** shows its HTML.
- The globe opens it in [ADDOM's browser](./browser-guide.md), beside the chat. A whole page or a
  redesign only shows a card in the reply and opens there.
- In the reply a mockup runs apart from the app and cannot reach your files or the network. One that
  stops responding is closed, and you can run it again.

## Review Changes

**Files changed** under a reply opens **Changes** in the side panel. Choose **This turn** or **All turns**,
open a file to read its diff, and use **Undo turn** to put files back as they were before the turn.

Undo leaves a file alone when it changed again afterwards, and says so. Renames cannot be undone there,
and **Delete created** removes new files separately. For older versions, use
[Artifacts](./artifacts-guide.md). To stage and commit, use [Git](./git-guide.md).

## The Side Panel

Select **Show panel** in the chat header, then **+** to open something in it:

- **Terminal** and **Browser** are always there. See the [Browser Guide](./browser-guide.md).
- **Changes**, **Plan**, **Notes**, **Commands** and **Agents** appear once the thread has them.
- **Git** appears when the project is in a repository.

Drag a tab down to show two views, one above the other. Drag the panel's edge to resize it.

## Long Conversations

The ring by the message box shows how much of the model's context the conversation uses. Hover it for the
split between instructions, summary and conversation.

Before the context fills, ADDOM asks the model to summarize earlier work, reloads your
[instruction files](./memory-guide.md) and continues. The full conversation stays in the thread, and the
model can search it. If compaction fails, the turn ends and says why.

Set the starting point in **Settings > Providers > Automatic compaction** or with `/auto-compact`.

For Ollama, the ring uses the window the model was loaded with, which can be smaller than the model's
maximum. ADDOM asks Ollama to keep a model loaded for 30 minutes between requests.

## Web Sources

When a reply used OpenAI's web search, **Sources** under it lists the pages the model opened and the other
search results. Choose an address to open it in your browser.

## Tokens And Cost

Hover **Turn details** under a reply for its tokens and estimated cost. The ring shows the thread's total,
including helper agents.

Costs are estimates from catalog prices and include OpenAI's fee for each web search. Use on a ChatGPT plan shows **Included in plan**, and local Ollama
models show **Local, no charge**. Images made through OpenAI are billed separately and are not counted.

## Manage Threads

Create a thread with **+** beside a project. A thread's menu renames or deletes it. Several threads can work
at the same time; see [Workspace and Threads](./workspace-threads-guide.md).

Hover a message to copy it. **Edit as new message** puts your earlier message back in the box and leaves the
conversation as it was.

## If Something Does Not Work

- **The project is not changing:** check that the mode is **Execute**.
- **A turn seems stuck:** look for an approval card or a question above the message box.
- **An attachment is blocked after switching models:** remove it or choose a model that accepts it.

See [Troubleshooting](./troubleshooting.md) for more.

## Related Guides

- [Plans Guide](./plans-guide.md)
- [Agents Guide](./agents-guide.md)
- [Command Palette and Shortcuts](./command-palette-and-shortcuts.md)
