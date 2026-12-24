# Continuity System Architecture

## Scope
This document covers how ADDOM keeps a long conversation inside the model's context window. The
code lives in `src/main/chat/continuity/` and `src/main/chat/context-compaction.mjs`.

ADDOM's own engine is the only compaction engine. It runs on every provider and on both OpenAI
routes (API key and ChatGPT plan). Provider-side compaction, such as OpenAI `context_management`
or Anthropic compaction, is not requested.

## High-Level Flow
```mermaid
flowchart TD
    A["chat-stream-precall-round"] --> B["/compact requested?"]
    B -- yes --> C["manual local compaction"]
    B -- no --> D["continuityRuntime.applyBeforeModelCall()"]
    C --> D
    D --> E["compactHistoryForContextWindow()"]
    E --> F["checkpoint committed when the trigger is reached"]
    F --> G["pre-call history conditioning and send gate"]
    G --> H["provider call"]
```

## Runtime
`continuity-runtime.mjs` builds one runtime per turn. Its `applyBeforeModelCall()`:
- runs `compactHistoryForContextWindow()` against the model window and the dispatch budget;
- returns `{ history, compacted, compaction }`;
- fails the turn when compaction was required but could not complete.

The runtime also exposes:
- `compactionBoundary()`: the trigger and the minimum progress for a given budget;
- `updateModelContext()`: applies a refreshed window, for example after a local model probe;
- `recoverCheckpoint()`: when the head checkpoint cannot be read, re-summarizes the recorded sources at once and replaces it; a failure is the turn's error.

## Trigger
Compaction starts at the `/auto-compact` value when one is set. Otherwise it starts at ADDOM's
default point: the input window minus 15% or 16k, whichever is larger (16k only from a 32k window),
or just under the long-context price step when the
model has one. The trigger always comes before the send gate.

## Summary Call
`summary-call.mjs` writes the summary with one model call. The request is the envelope the chat
dispatches, unchanged, with the summary prompt as its last user message, so the provider can reuse
its cached prefix. When that envelope does not fit the window less the room kept for the reply, the
history goes as one text transcript instead, its oldest exchanges shortened first. A reply without
the summary template gets one reminder; a second miss fails the job. A "too long" rejection resends
the transcript at smaller sizes, then fails. The template has seven sections: objective,
requirements, decisions, work state, next move, relevant files and important context.

## Checkpoints and Sources
A compaction commits a checkpoint (`context-checkpoints.mjs`, `checkpoint-store.mjs`). The
checkpoint holds the summary and the coverage of the recorded sources it replaces. Later requests
send the checkpoint summary, then the sources after it, verbatim. User requests stay verbatim
outside the summary. `checkpoint-dispatch.mjs` selects the checkpoint for each dispatch. When a
selection no longer fits, it asks for a reduction instead of falling back to the covered originals.

## OpenAI Requests
OpenAI sends stable system instructions as Responses `instructions`. Each new API user turn is
rebuilt from ADDOM's saved history, with only the current execution brief and runtime
counters after its opening request. Tool rounds keep the active response chain
(`previous_response_id`), which is continuation, not compaction. A new local checkpoint replaces
the old server response chain. On GPT-5.6 and newer supported families, an explicit cache
boundary before the changing brief allows reuse of the conversation prefix. Cache hits depend on
the provider.

## Events
- `context_compacted`: a local compaction milestone, for manual or automatic compaction.
- `compaction_wait`: the summary call is waiting on a provider rate limit.
- `openai_continuity_status`: OpenAI response-chain metadata (response id, conversation, store).

## Verification Coverage
- `tests/integration/compaction-dispatch-integrity.test.mjs`
- `tests/integration/compaction-guarantees.test.mjs`
- `tests/integration/compaction-boundary-awareness.test.mjs`
- `tests/integration/compaction-task-fidelity-evals.test.mjs`
- `tests/integration/auto-compact-setting.test.mjs`

## Related Docs
- [Core Concepts](../core-concepts.md)
- [Settings Reference](../settings-reference.md)
- [Events and Runbook](../reference/events-and-runbook.md)
- [Event Bridge and Execution Stream](./event-bridge-and-execution-stream.md)
