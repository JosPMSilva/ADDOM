# Automations Guide

An automation starts a new chat for you at the times you choose, such as a check every morning. Open
**Automations** from the clock in the title bar. The page has two views: **Scheduled** and **Templates**.

Automations run while ADDOM is open, also when its window is closed to the tray, and while the PC is
awake.

## Set One Yourself

1. Select **New automation**. Give it a name or leave the name blank to use the start of your instructions.
2. Write everything the agent needs under **Instructions**. Each run starts a fresh chat. Check the provider, model and
   permissions below the instructions.
3. Choose a project and set **Repeat** to every day, weekdays, specific days, an interval (5 minutes to 7 days)
   or once. Check the next run at the bottom of the form.
4. Open **Advanced** to change the reasoning effort, time limit or end date.
5. Select **Create automation**. You can try it immediately with **Run now**.

**Templates** has a few to start from. Select one to open the form, filled in for you to review.
**Create with ADDOM** opens a new project chat with a draft you can finish and send, when a project is open
and agents are allowed to set automations.

To hear only about problems, say so in the text: "Run the tests and tell me only if one fails."

## Ask An Agent

You can also ask in a chat: "Every morning at 9, check the links, for a month." The agent proposes the
automation and a card shows its exact prompt, times, model and permissions. Nothing is saved until you
select **Allow**, in every permission mode. **Edit first** opens the form with the agent's proposal.

Agents can change the ones you already have, also those you made: "Make it every 2 hours", "only on
weekdays", "pause it". A card asks first; for a change it shows only what
changes. Pausing one an agent set needs no card.

An agent cannot give an automation more access than its chat has, and one it creates that repeats
needs an end date. While an automation's run works, it can end or pause that automation, but not set others. To keep agents
from setting any, turn off **Settings > Agents > Agents can set automations**; the ones they set are paused.

## What A Run May Do

A run works with the permissions you gave the automation; see
[Tools and Approvals](./tools-and-approvals.md). You may be away, so some things differ from your chats:

- An approval nobody answers within 15 minutes stops the run. Nothing is done without it.
- A question from the agent stops the run and waits for you.
- Pushing, publishing, rewriting Git history, global installs, deleting outside
  the project and changes to the project's instructions
  always wait for you, also in Full access.
- A run starts no helper agents, and the commands it started stop when it ends.

Runs use your plan or API key like any other chat. All automations together work at most 2 hours a day: the
one running then stops, and later times are skipped. Change the limit in **Settings**, below the two
views.

## Read The Results

**Scheduled** lists them all: first what needs your attention, then what runs next, then what is paused or
ended. An item that needs your attention shows why until you open the run's chat or select **Mark as read**,
which clears all of that automation's runs. A robot icon marks the ones an agent set. With nine or more, you can
search by name, instructions or project.

Select an automation to see its results, the newest first. Select a run to open its chat and go on from there, or
**Edit** to change the automation. **More actions** holds **Pause** and **Delete**; a paused automation has a
**Resume** button. An ended one starts again when you edit it. A run that ends normally stays out of the project's
chat list until you write in it; a search in the list finds it.

ADDOM notifies you only when a run needs you, fails, misses its one time or marks something worth a look.
The clock then shows a dot until you have read it.

## Missed Times

- If ADDOM was closed or the PC asleep, the latest missed time runs once when you are back, up to 7 days
  later. The other missed times share one line.
- Only one automation runs at a time. It waits while a chat works in its project, for an hour at most. It
  waits as long for keys that are locked.
- A time that comes while the last run is still going is skipped.
- After three failures in a row the automation is paused. A plan limit or no internet does not count.

## Archived And Removed Projects

Archiving a project pauses its automations; removing it from ADDOM removes them.

## Related Guides

- [Chat Guide](./chat-guide.md)
- [Tools and Approvals](./tools-and-approvals.md)
- [Settings Reference](./settings-reference.md)
