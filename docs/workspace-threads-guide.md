# Workspace and Threads Guide

## Who This Is For
- Users managing multiple projects and thread histories.
- Users handling export/import, cleanup, and project transitions.

## Prerequisites
- ADDOM opened.
- At least one project path available.

## What This Feature Does
Workspace features persist projects, threads, and timeline state so you can resume work safely across sessions.

## Step-by-Step Tasks

### 1. Manage Projects
1. Use **New project** (the **+** button in the `Projects` sidebar) to add a folder.
2. Select a project in the projects pane to reopen it.
3. Use project actions:
   - Open folder (reveals the project folder in your file manager)
   - If the folder was moved or deleted, ADDOM says so and keeps the project's history
   - Archive project (stops active work first; **Restore to Recent** brings it back)
   - Remove from ADDOM (removes its ADDOM history, Artifacts and recovery data;
     project files stay)

### 2. Manage Threads
1. Create a thread for each task stream with **+** beside the project. It joins the list once you
   send a prompt or name it; until then, **New thread** reopens it with your draft.
2. Rename threads from the thread menu to keep intent clear.
3. Delete obsolete threads from the same menu.
4. Start a new thread for a clean transcript. There is no transcript-only reset for an
   existing thread in the current interface.

### 3. Export and Import Threads
1. Export the open conversation with **Settings > Data > Export current conversation**.
2. Import it into the current project with **Import conversation…** when needed.
3. Confirm provenance/compliance reminders where shown.

### 4. Leave Workspace Safely
1. If unsaved editor tabs exist, ADDOM prompts:
   - Save All & Switch
   - Discard & Switch
   - Cancel
2. Choose intentionally to avoid accidental loss.

## Concurrent Background Sessions

Multiple threads can run at the same time while only one is visible.

### How It Works
1. Start a run in thread A.
2. Switch to thread B and start another run.
3. Both threads continue executing in the background.
4. Switching back to thread A shows its live progress.

### Thread Status in the Projects Pane
The projects pane shows each thread’s status, and a project row shows its most urgent one:
- **Needs approval** — an approval is waiting; the thread pauses until you answer it.
- **Needs input** — the assistant asked you a question.
- **Session blocked** — a write conflict or policy denial needs review.
- **Session active** — running.
- **Failed** or **Completed** — finished in the background and not opened yet.
- **No indicator** — idle.

Precedence: `needs_approval` > `needs_input` > `blocked` > `failed` > `active` > `completed` > `idle`.

### Thread-Confined Approvals
- Approval prompts appear inline, only in their originating thread, and never block other threads.
- Threads with pending approvals show `Needs approval` in the projects pane until the user answers.
- A notice and the title-bar count point to approvals in threads you are not viewing.
- Opening the flagged thread immediately reveals the pending approval.
- No thread can hijack another thread's approval.

### Write Conflict Detection
When two threads modify the same file concurrently:
- The second write is still recorded in the artifact store.
- A `write_conflict` event is emitted to the originating thread.
- The thread shows **Session blocked** in the projects pane.
- The conflicting write must be reviewed manually before it is considered resolved.
- Non-overlapping file writes proceed normally with no conflict.

### Cancellation
- The stop button cancels only the currently visible thread.
- Background threads continue until explicitly cancelled.
- Thread switching preserves cancel/stop state.

### Provider/Model Per Thread
Each thread remembers its own provider and model selection. Switching threads restores the correct provider/model pair. A new thread starts with the provider and model you picked last.

## Persistence Notes
- Timeline and execution events are saved per thread.
- Provider/model context and activity metadata persist with thread history.
- Clearing project/thread does not delete your source files unless explicitly done elsewhere.

## Common Pitfalls
### What Can Go Wrong
- Removing project entry expecting files to be deleted.
  - Fix: understand this removes ADDOM project history entry, not disk files.
- Clearing wrong scope (thread vs project vs workspace).
  - Fix: verify action label and target before confirming.
- Forgetting unsaved tabs before leaving project.
  - Fix: use save-and-leave path in modal.

## Related Settings
- Data reset and transfer controls.
- Compliance export prompts.

## Related References
- [Updates, Backup, and Reset](./updates-backup-reset.md)
- [Settings Reference](./settings-reference.md)
- [window.addom API](./reference/window-addom-api.md)
