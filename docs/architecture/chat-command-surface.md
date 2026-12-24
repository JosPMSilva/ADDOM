# Chat Command Surface Architecture

## Scope
This document covers the chat-composer command surface:
- slash command discovery and registry
- direct agent mention syntax
- `/pipeline`, `/council`, `/review` and compaction parsing
- insertion UI vs execution path separation

## Primary Modules
- `src/renderer/components/chat/slash-command-registry.mjs`
- `src/renderer/components/chat/SlashCommandMenu.jsx`
- `src/renderer/components/chat/ChatComposerDraftTextarea.jsx`
- `src/renderer/components/chat/use-chat-panel-composer-actions.mjs`
- `src/renderer/components/chat/direct-agent-command-parser.mjs`
- `src/renderer/components/chat/pipeline-command-parser.mjs`
- `src/renderer/components/chat/council-command-parser.mjs`
- `src/renderer/components/chat/review-command-parser.mjs`
- `src/renderer/components/chat/ComposerAgentQuickMenu.jsx`

## Two Layers
ADDOM deliberately separates:
1. command discovery/insertion
2. command execution

The slash menu is only a discovery and insertion UI. It does not execute commands directly.

Execution stays in `use-chat-panel-composer-actions.mjs`, which inspects the final composer text on send and routes to the right specialized action.

## Slash Command Registry
`slash-command-registry.mjs` is the extensibility surface for the slash menu.

Each command entry defines:
- `id`
- `label`
- `description`
- `category`
- `aliases`
- `insertText`
- `example`

Current top-level slash commands:
- `/compact`
- `/auto-compact`
- `/agent`
- `/agents`
- `/pipeline`
- `/council`
- `/review`
- `/shortcuts`

Registry helpers:
- `resolveSlashCommandQuery()`
- `filterSlashCommands()`
- `resolveSlashCommandMenuState()`
- `applySlashCommandSelection()`

## Slash Menu Flow
```mermaid
flowchart TD
    A["Draft textarea input"] --> B["resolveSlashCommandMenuState()"]
    B --> C["SlashCommandMenu"]
    C --> D["insertText template only"]
    D --> E["send composer text"]
    E --> F["use-chat-panel-composer-actions.mjs"]
    F --> G["specialized parser + execution path"]
```

## Direct Agent Mentions
Direct agent dispatch uses `direct-agent-command-parser.mjs`.

Supported direct mention syntax:
- `@roleId <instruction>`
- Role selections from the composer pickers are stored as structured role IDs, separately from instruction text. Typed or pasted `@{...}` stays literal, including Git reflogs and PowerShell hashtables.
- repeated mentions for fanout

It also supports explicit slash delegation:
- `/agent <role> :: <instruction>`
- `/agents <role1>, <role2> :: <instruction>`

`ComposerAgentQuickMenu.jsx` selects structured role targets without changing instruction text. Role chips can be removed independently; draft and sent-message metadata retain the selected IDs.

## Pipeline, Council, Review
- `pipeline-command-parser.mjs`
  - supports `/pipeline list`
  - supports `/pipeline <pipelineId> [context]`
- `council-command-parser.mjs`
  - supports `/council <instruction>`
- `review-command-parser.mjs`
  - supports `/review <context>`

These parsers do not own the transport. They only produce a normalized command payload for the send-action layer.

A `/pipeline <id>`, `/review` or `/council` send is one normal chat turn carrying `turnOptions.requiredCommand`.
Before the model answers, `src/main/chat/required-command.mjs` runs the workflow or council in that turn (its agents
show in the turn's stream) and hands the results to the model as an ADDOM notice, recorded as `command_result`. The
model then answers with the turn's normal instructions and tools. A built-in workflow step with no saved agent of its
name runs on its built-in template, on the chat's current model. A failed run ends the turn with its error.

## Execution Layer
`use-chat-panel-composer-actions.mjs` is the central dispatcher. It decides whether the composer text should:
- send a normal chat turn
- run compaction
- dispatch direct agents
- execute a pipeline
- start a council run
- invoke the review workflow

## Extension Rules
To add a new slash command cleanly:
1. Add metadata to `slash-command-registry.mjs`.
2. Add a dedicated parser module if the shape is non-trivial.
3. Wire the parser into `use-chat-panel-composer-actions.mjs`.
4. Add integration coverage for discoverability, parser behavior, and execution routing.

## Related Docs
- [Chat Guide](../chat-guide.md)
- [Agents Guide](../agents-guide.md)
- [window.addom API](../reference/window-addom-api.md)
