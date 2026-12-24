# Git Guide

The Git panel shows what changed in your project and lets you stage, commit, switch branches and
resolve conflicts beside the conversation. It needs Git installed and a project inside a repository.

## Open The Panel

Select the branch name in the chat header, or choose **Git** in the side panel. The branch name
shows the project's uncommitted line counts, including new files Git does not track yet.

To see only what a turn changed, use **Changes** instead; see the [Chat Guide](./chat-guide.md).

## Review, Stage And Commit

Files are listed under **Conflicts**, **Staged**, **Changed** and **Untracked**. Filter or search
the list when it is long.

1. Select a file to read its diff in place.
2. Stage or unstage one file from its row, or a whole section from its heading. To move several,
   **Ctrl+click** them (**Cmd+click** on a Mac), or **Shift+click** the last of a range, then use the
   button on any of them. Changed and untracked files can be picked together. **Esc** clears the choice.
3. Type a message and select **Commit**. Only staged changes are committed.

**Unstage all** leaves conflicted files as they are. To stage or discard single changes inside a
file, use the [editor](./editor-guide.md#review-git-changes).

## Branches

Select the branch line at the top of the panel to:

- switch to another local branch;
- create a branch with **Create branch from …**;
- copy the branch name;
- open a branch checked out in another worktree, which opens that folder as its own project.

Switching waits while an agent turn runs in the repository, while a merge, rebase, cherry-pick or
revert is unfinished, or while the editor has unsaved tabs. The menu says which one applies. If Git
refuses a switch, the panel shows Git's reason.

The agent is told which branch is checked out, so it notices a switch between turns.

## Resolve Conflicts

When a merge, rebase, cherry-pick, revert or stash pop stops on conflicts, a line above the list
says what is in progress and how many files are left.

1. Open a conflicted file. Your side is green and the incoming side is blue.
2. For each conflict, open **Keep…** and choose your side, the incoming side, or both. You can also
   edit the file yourself and delete the marker lines.
3. Check the file, then select **Mark resolved**. It stays off while conflict markers remain.

Some conflicts have no lines to combine. When one side deleted the file, you keep or delete it. For
a binary file, you keep one side whole.

**Ask the agent** writes a request for that file in the message box. Nothing is sent until you send
it, and the agent is asked to leave the file for you to review.

Save the file in the editor first if it has unsaved edits; **Keep…** does not write over them.

## Finish Or Abort

- **Merge:** once every conflict is resolved, commit. The message is filled in with Git's own.
- **Rebase:** select **Continue rebase**. Git keeps each commit's message and may stop again at the
  next conflict.
- **Cherry-pick or revert:** commit, or continue with the next commit. **Skip this commit** leaves one out.
- **Stash pop:** Git keeps the stash after a conflict. Choose **Drop the stash** or **Keep it**.

To give up, open the menu on the operation line and choose **Abort**. Git puts the branch and its
files back as they were before it started, and changes made while resolving are lost.

## Limits

- The panel works with local branches. Use a terminal or ask the agent to fetch, pull, push, start a
  merge or delete a branch.
- Changes made outside ADDOM appear within about ten seconds, or at once when you select **Refresh**.

## Related Guides

- [Editor Guide](./editor-guide.md)
- [Chat Guide](./chat-guide.md)
- [Tools and Approvals](./tools-and-approvals.md)
