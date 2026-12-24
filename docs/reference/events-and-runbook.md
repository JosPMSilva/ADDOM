# Events and Runbook Reference

## Who This Is For
- Users and maintainers validating execution transparency in timeline/runbook.

## Prerequisites
- Familiarity with chat timeline and runbook UI.

## What This Feature Does
Documents the major event types shown during chat turns and how they map to runbook/file-change views.

## Step-by-Step Tasks
1. Start an Execute-mode turn.
2. Observe timeline as events stream.
3. Expand runbook and file-change cards for details.
4. Correlate event kinds using this reference.

## Turn Lifecycle (High Level)
1. Turn starts (`chat:turn-state` started).
2. Model output streams (`chat:chunk`).
3. Optional reasoning streams (`chat:reasoning-chunk`, `chat:reasoning-done`).
4. Optional tool orchestration:
   - pending
   - executing
   - result
5. Optional file-change and compaction events.
6. Turn done or error/cancel.

## Live Execution Stream
- `Execution Stream` is the compact live view that groups reasoning, tool progress, diagnostics, and file activity for the current turn.
- Narrative reasoning can render as structured prose blocks.
- Short milestone-style reasoning can render as compact step rows instead of full prose cards.
- Provider/runtime warnings can appear inline when a turn completes with degraded capability or missing tool support.

## Key Chat Event Families

## Streaming and Completion
- `chat:chunk`
- `chat:done`
- `chat:error`
- `chat:cancelled`

## Tooling and Approval
- `chat:tools-pending`
- `chat:tool-executing`
- `chat:tool-result`
- `chat:approval-countdown`
- `chat:approval-timeout`
- `tool:approval-request` (overlay trigger)

## Reasoning and Usage
- `chat:reasoning-chunk`
- `chat:reasoning-done`
- `chat:usage`
- `chat:cost-estimate`

## Context And Continuity
- `chat:context-compacted`
- `chat:openai-continuity-status`

## File and Artifacts
- `chat:file-change`
- `artifacts:updated`

## Compliance and Notices
- `chat:compliance-event`
- `chat:notice`

## Agent Event Family

The `moa:*` names are internal event identifiers of the current Agents runtime.
- `agents:fanout-confirm-request`
- `moa:delegation-planned`
- `moa:delegation-fanout-confirmed`
- `moa:delegation-start`
- `moa:delegation-retry`
- `moa:delegation-skip`
- `moa:agent-start`
- `moa:agent-file-staged`
- `moa:agent-recovery`
- `moa:agent-done`
- `moa:agent-error`
- `moa:delegation-done`

`/pipeline` and `/council` runs emit their own `moa:pipeline-*` and `moa:council-*` events.

## Agent Status Semantics
- `timeout`: delegation or agent work exceeded the hard configured time budget.
- `stale`: the delegated agent stream stopped producing progress before the hard delegation deadline was reached.
- `completed_with_errors`: delegation finished, but at least one agent did not complete cleanly.

## Agent Recovery Semantics
- `moa:agent-recovery`: loop guard tripped, ADDOM narrowed the tool surface for one explicit retry, and the event is shown in the runbook before the worker either recovers or fails.

## What The Interface Shows
- Each turn groups its steps under a turn header.
- **Files changed** under a reply opens the turn's diffs in the Changes panel.

## Compaction Event Semantics
- ADDOM's local engine is the only compaction engine. Each compaction records one `context_compacted` event.
- The row is concise by default: it says whether the compaction was manual or automatic and how many messages were summarized.
- Runtime diagnostics keep full raw key/value detail for debugging, but those details are developer-oriented and not the default user-facing stream.
- Compactions are shown as milestones in the execution stream.

## Common Pitfalls
### What Can Go Wrong
- Reading assistant text only and missing event diagnostics.
  - Fix: inspect runbook + event kind details.
- Confusing event arrival timing with strict transactional order.
  - Fix: use turn/sequence metadata and final state markers.

## Related Settings
- Continuity policy.
- Agent capacity, policy, and budget settings.

## Related References
- [window.addom API](./window-addom-api.md)
- [Chat Guide](../chat-guide.md)
- [Agents Guide](../agents-guide.md)
