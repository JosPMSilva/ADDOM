# Plans Guide

Plan mode researches a task and writes a plan you can review before anything in your project changes.

## Write A Plan

1. Choose **Plan** under the message box and describe the outcome you want.
2. ADDOM reads the project and may show a direction with up to five questions. Pick an answer or
   write your own. **Change direction** lets you correct it.
3. Select **Create plan**. The menu beside it offers an implementation plan, a technical design, an
   investigation or a deep implementation plan; the suggested one is marked.

Plan mode can read files and do research. It cannot change project files or run commands.

## Review It

The plan opens in the side panel. Hover a paragraph to suggest a change, add as many as you need,
then select **Submit changes**. You can also ask for a revision in the chat.
After **Change direction**, **Keep current plan** goes back to the plan you had and its direction, until
the new plan is written.
After a revision, new words are highlighted and removed ones are struck through; a long removed passage shows its opening and a button for the rest, and you can hide all removed text.

A copy is saved in your project under `.addom/plans/`, named by date and title. A revision updates
the same file.

## Implement It

Select **Implement**, or tell ADDOM in the chat to implement the plan. The work runs in Execute mode
with your current [permission mode](./tools-and-approvals.md). **Plan** in the side panel shows how
many steps are done.

## The Task List

In longer work the model keeps a task list above the message box, with or without a plan. It can
also keep notes there, such as decisions and findings. Both survive compaction and restarts. Open
**Notes** in the side panel to read them, or to delete ones you no longer want.

## Leave A Plan

Select **Terminate plan** in the plan's toolbar, or tell ADDOM to drop it. Plan files stay unless you
ask to delete them, and ADDOM asks you to confirm that.

## Related Guides

- [Chat Guide](./chat-guide.md)
- [Agents Guide](./agents-guide.md)
