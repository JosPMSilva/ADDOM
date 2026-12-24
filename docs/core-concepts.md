# Core Concepts

## Who This Is For
- New and existing ADDOM users who want a solid mental model before using advanced features.

## Prerequisites
- ADDOM installed and opened at least once.
- Basic familiarity with "project folder", "thread", and "model".

## What This Feature Does
Explains the core objects and flows used across the app so behavior in Chat, Editor, Memory, and Agents is predictable.

## Core Model

### Workspace and Project
- A workspace is your local ADDOM data store.
- A project is a folder you add and manage in the projects pane.
- Project-level data is persisted (threads, timeline, artifact revisions).

### Thread and Turn
- A thread is a conversation context inside a project.
- A turn is one user request and all system/tool activity produced to respond to it.
- Turn activity is persisted and visible in the turn’s execution details.

### Timeline and Execution Details
- The timeline stores messages and system/tool events.
- Each turn groups its execution events under a turn header; select it to see every step.
- **Files changed** under a reply opens the turn's diffs in the **Changes** panel.

### Side Panel
- The side panel opens beside the chat. It holds a terminal, browser pages, the Git panel, and the
  thread's changes, plan, notes, commands and agents.

### Modes
- `Execute`: assistant can use tools (approval-gated).
- `Plan`: research and a written plan you review and then implement; project changes are blocked.
- `Thinking`: ideation and tradeoff exploration with read and research tools; project changes are blocked.

### Tools and Approval
- Tool calls are never silent.
- High-impact tools require explicit user approval before execution.
- Permission mode and runtime guardrails determine when execution pauses for approval versus continuing automatically.

### Artifacts and Revisions
- AI file writes and isolated agent changes become artifact revisions.
- AI and agent writes keep the line endings the file already uses (CRLF or LF).
- You can compare, apply, rollback, and delete revision history.

### Memory and Continuity
- The Memory page shows the instruction files ADDOM sends and the active thread's history.
- Continuity packages relevant context into later turns.

### Agents
- The root assistant can delegate scoped work to helpers it defines, or to roles you saved.
- Child permissions cannot exceed the root turn's permission ceiling.
- Agent writes use isolated workspaces and return through a reviewed integration path.
- Agent-count, nesting, concurrency and active execution limits bound delegated work.
- Token usage is reported when available; ADDOM does not promise a hard token spending cap.

## Step-by-Step Tasks
1. Add a project with **New project** in the projects pane.
2. Create or open a thread in Chat.
3. Send a request in Execute mode.
4. Approve a tool action when prompted.
5. Inspect the turn’s execution details and file changes.
6. Review resulting revisions in Artifacts.

## Common Pitfalls
### What Can Go Wrong
- Confusing project-level state with thread-level state.
- Expecting Plan/Thinking mode to change project files.
- Assuming staged agent output is already applied to disk.
- Skipping the execution details and missing why a change happened.

## Related Settings
- Chat mode.
- Permission mode and guardrails.
- Continuity policy.
- Agent delegation, roles, capacity, and advanced limits.

## Related References
- [Settings Catalog](./reference/settings-catalog.md)
- [Events and Runbook](./reference/events-and-runbook.md)
- [Tool Catalog](./reference/tool-catalog.md)
