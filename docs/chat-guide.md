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

- `Enter` sends and `Shift+Enter` adds a line. In a numbered, bulleted or `[ ]` list it starts the next item and
  renumbers the ones below; on an empty item it ends the list.
- In an empty box, the up and down arrows go through the messages you sent in this chat. `Ctrl/Cmd+R` searches them.
- `Ctrl/Cmd+S` sets your draft aside, so you can send something else first. In an empty box it puts the draft back.
- **+** adds files or images; you can also paste or drop them. See the
  [Attachments Guide](./attachments-guide.md).
- `@` finds project files, agent roles, other chats and symbols. A chosen file is attached, and its path stays in
  your message. Type lines after the path, as in `@src/app.js:10-40`, to attach only those. A function, class or type
  is found by the first three letters of its name or more, and attaches its own lines. A chat from the same project
  attaches what you and the assistant wrote in it, the newest first to fit. ADDOM asks first for environment files, hidden paths and names that look like keys, because the
  whole file is sent to the provider.
- To quote a reply, select part of it and choose **Quote**. Write a note if you like and press `Enter`; `Esc` drops the
  quote. Quotes wait in the message box, where you can open, change or remove each one, and go with your next message.
  In an agent's chat they go to that agent.
- `/` opens commands:
  - `/compact` summarizes earlier conversation now.
  - `/auto-compact` sets when that happens on its own.
  - `/agent` and `/agents` hand work to saved roles.
  - `/pipeline`, `/council` and `/review` run those workflows in your turn.
  - `/shortcuts` lists keyboard shortcuts.
- `/` also lists your skills (`SKILL.md` folders in the project's `.agents/skills` or `.claude/skills`, in
  `.agents/skills` in your home folder, or installed ones), anywhere in a message. The model reads a skill you name
  before it starts. Skills marked `disable-model-invocation: true` stay out of its sight until you name them.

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

- It runs in the reply: its buttons, inputs and scripts work. **Code** shows its HTML.
- A whole page is shrunk to fit the chat, and a tall mockup starts folded.
- The globe opens it in [ADDOM's browser](./browser-guide.md), beside the chat. Only you can press it.
- It can show your project's own images and fonts. When it needs a picture the project does not have, the
  agent can download one into the project; whether that asks you first follows the chat's access mode.
- With an OpenAI API key saved, the agent can also generate a picture for it, whichever provider the chat
  uses. OpenAI bills it to that key. In **Ask** you see the request first; the other modes do not ask.
- A mockup runs apart from the app. It cannot open your files or reach the network: ADDOM puts the images
  it names into it. One that stops responding is closed, and you can run it again.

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
- [Automations Guide](./automations-guide.md)
- [Command Palette and Shortcuts](./command-palette-and-shortcuts.md)
