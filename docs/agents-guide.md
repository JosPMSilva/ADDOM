# Agents Guide

## What Agents Do

ADDOM can delegate bounded parts of a root task to specialized child agents. Child work
returns to the root assistant, which continues the user's turn and owns the final answer.

This keeps the normal chat contract intact:

- the user speaks to one root assistant
- the assistant can define its own helpers or use saved role presets
- ADDOM validates routes and owns scheduling, permissions, and persistence
- child agents provide attributable evidence and changes
- detailed child conversations remain inspectable in the Agents panel
- the root synthesizes large fan-out instead of pasting every report

## Configure Agents

Open **Settings > Agents**. The focused role manager provides:

- **Agent delegation:** whether the root may delegate to child agents
- **Agents can change files:** on by default. The root decides which delegated tasks may change
  files; agent changes stay in an isolated workspace until the root reviews and applies them.
  Turn it off to keep every agent read-only.
- **Ask before delegating:** the assistant asks you before it starts any agents
- **Agents at once:** how many agents may work concurrently, subagents included
- **Agents can start subagents:** whether helpers may start additional agents; **Subagents per task** controls the extra allowance
- **Agents can set automations:** whether agents may propose [automations](./automations-guide.md), each with your approval
- **Local models at once:** how many Ollama agents, and a local chat reply, may run together
- **Advanced limits:** agents per request, nesting depth, cost limit per turn, when to confirm a large launch, and limits per provider
- **Agent roles:** optional reusable presets; the assistant can also create helpers
  with instructions for the current task

Structural limits are enforced by the main process regardless of saved values. Delegation
and concurrency save immediately; advanced changes require an explicit save. Write
isolation is always required.

The limits for one delegation (calls per agent, report size, the loop guards and the idle
timeouts) are set in the `[agents.delegation]` section of `advanced.toml`; each key is explained
in the file. Calls go up to 200. The number of tasks in one delegation follows **Agents per
request** in Settings. Agent run time has no limit unless `agents.max_duration_ms`
is set in `advanced.toml` (up to 4 hours). Values outside the allowed ranges make the file
invalid, and it is then ignored as a whole.

When ADDOM stops an agent (its call cap, run time, the turn's cost limit, a loop guard, or a
provider that stops responding after the agent has done some work), the agent is marked cut off
and returns what it found so far.

Token usage is reported, never capped: ADDOM sets no token budget for a run or a helper and never pauses work to ask for more tokens. Reported usage includes failed attempts and retries; missing usage stays unknown. The controls are the number of agents, nesting, concurrency, permissions, an optional call cap per agent (none by default), the run time (unlimited unless set in advanced.toml) and the cost limit per turn.

The cost limit per turn counts the measured spending of every helper a chat turn starts, across all its delegations; the main chat's own requests are not counted. A turn at its limit starts no more helpers, and a running helper stops before its next tools run and returns what it found. A response already in flight can pass the limit. Models without catalog pricing have no dollar figure; use on a ChatGPT plan is included in the plan.

A role defines its name, provider, model, optional instruction, and whether it **can change files**
(templates suggest a default: implementation, test-writing, and documentation roles can; reviewers cannot). Providers can differ
between roles, including supported OpenRouter routes. A role cannot widen the root
turn's permission.

## Choose Helpers, Models, And Reasoning

You can ask for helpers directly, including their model and reasoning level:

- "Run two subagents to review your work."
- "Use two agents on DeepSeek V4.1 Flash to review this file."
- "Use an agent on GPT-6 Luna with high reasoning to write a test."

The assistant can write each helper's instructions and label, select any ready provider
and model that supports tools, and set its reasoning level where supported. Several
helpers may use the same model or preset. An unavailable route is reported with ready
alternatives; an unsupported reasoning level is adjusted to a supported level and reported.

Saved roles are optional presets for instructions, route, and access. A role selected in
the composer or named with an @mention takes priority. Otherwise the assistant can choose
a preset, override it for one task, or create a helper without a preset. A helper without
a specified route uses the current chat route when it can run agents, or a ready alternative.
Task briefs without an agent definition keep automatic role selection.

`agent_catalog` lists presets and ready routes with capability, reasoning, context, and
pricing information. `delegate_tasks` accepts both ordinary task briefs and optional
agent instructions, labels, provider/model selections, reasoning levels, and preset keys.
ADDOM validates these choices before execution. Helpers may also create helpers within
the existing depth and capacity limits. No additional cost cap is introduced for ad-hoc agents.

## Run And Inspect Delegation

The root may infer that a complex task benefits from delegation, or the user can request
specific roles directly. Direct role requests still execute inside the root turn.

During a run:

1. Compact child references appear in the root execution stream.
2. The **Agents** panel groups active and completed children.
3. Selecting a child, in the chat or in the panel, opens its conversation in the side panel, beside
   the chat, with its task list and context meter. **Open in full view** gives it the main area and
   **Show in side panel** brings it back; ADDOM remembers the last one you used. You can write to it
   in either: Enter adds your message to its running turn and Tab queues it for after.
4. The root can message a running helper, stop it, or give a finished one a follow-up. Helpers can
   message the root.
5. Child findings return to the root for synthesis under the original user intent.

Helpers run in parallel while the root carries on or waits for them. If helpers finish after the
root's turn ends, ADDOM starts a turn for their results, up to three times in a row.

The Agents view and step references show each helper's label, provider, model, and recorded
reasoning level. Its conversation shows its own reported token usage and cost estimate,
with account-included and local usage identified separately.

Independent tasks run side by side. ADDOM runs them one after another, passing each result on,
only when a later task works on files an earlier agent changes, or when the tasks do not
name their files.

Rows with descendants and large completed groups are collapsible so wide runs remain usable.

## Results, Cost, And Partial Runs

ADDOM asks before launching more children than the configured fan-out confirmation
threshold. Capacity and provider caps queue or reject excess work rather than creating
unbounded processes.

A run can complete with partial results. Completed children still return evidence;
failed children remain visible with their own error and retry capability where supported.

- **Stale:** the provider stopped producing progress for too long.
- **Timeout:** the total execution-duration boundary was reached.
- **Opaque:** the provider cannot expose reliable child-level detail or controls.

ADDOM does not silently reroute failed work to a different provider or fabricate child lineage.

## File Changes And Approvals

Parallel writers never share an unrestricted mutable workspace. File-writing children
use staged overlays or managed worktrees, with provenance preserved for review and merge.
An agent that may change files can stage creates, edits, moves and deletes; a move onto a file
that already exists, or of a file that has since disappeared, is refused when the root applies it.
When two agents change the same file, ADDOM combines their changes if they touch different
lines. If they changed the same lines, or the file changed in a way that cannot be combined, the
second change is not applied and the file is left as it is; the root can then make the remaining
change itself or leave it out.

Approvals are bound to the child attempt, permission, and workspace snapshot. Children
inherit and may narrow the root permission; they cannot widen it.

Agents read project files and can fetch public web pages with `fetch_page`. Each fetch asks
for your approval in the chat, one card at a time (Full access approves it). If you deny one,
web access stays off for the rest of that turn, for the root and every agent. Agents do not
use a provider's hosted web search, which only the main chat has.

In Full access, helpers can run foreground commands in the workspace they read and edit. A
command that would need your approval is refused and left to the root. In Ask and Autonomy, only the
root runs commands.

Helpers do not use the browser or generate images. The root owns those, background commands, and the
review and application of staged changes.

## Persistence

Agent graphs, transcript segments, usage, approvals, and artifacts are durable. After a
restart, ADDOM reconstructs the Agents panel and child conversations from the canonical
Agent Run store rather than a renderer-only cache.

## Related References

- [Agent Delegation Workflow](./architecture/agent-delegation-workflow.md)
- [Agent Orchestration Architecture](./architecture/agent-orchestration.md)
- [Settings Reference](./settings-reference.md)
- [Artifacts Guide](./artifacts-guide.md)
- [Events and Runbook](./reference/events-and-runbook.md)
