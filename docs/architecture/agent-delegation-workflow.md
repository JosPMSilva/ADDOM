# Agent Delegation Workflow

This document shows the delegation path. The root assistant can define helpers and select
ready provider/model routes and reasoning per task, or use optional role presets. ADDOM
owns discovery, selection validation, scheduling, permissions, and persistence.

## End-To-End Flow

```mermaid
flowchart TD
    A["User request or root inference"] --> B["agent_catalog returns sanitized presets and ready routes"]
    B --> C["Root model calls delegate_tasks with task briefs"]
    C --> D["ADDOM resolves pinned roles, presets or task-defined helpers"]
    D --> E["Preflight validates roles, providers, permissions, and limits"]
    E -->|invalid| F["Bounded repair or explicit preflight failure"]
    E -->|valid| G["Create durable Agent Run graph"]
    G --> H["Scheduler admits children within capacity"]
    H --> I["Provider adapters run attributable child attempts"]
    I --> J["Isolated tools, approvals, events, transcripts, and artifacts"]
    J --> K["Child returns bounded result to parent"]
    K --> L["Root synthesizes the only chat final answer"]
    J --> M["Agents panel projects durable run state"]
```

## Stable Model-Facing Contract

`agent_catalog` is read-only. It lets any supported provider or model inspect the same
application-owned preset and ready-route inventory, including model capability and
reasoning facts, without parsing screenshots or private configuration files.

`delegate_tasks` is the single model-facing dispatch tool. Its task briefs describe the
work and optional instructions, label, provider/model route, reasoning level, or preset;
ADDOM converts them to the internal canonical
`delegate_to_agents` executor. This mapping keeps provider schemas compact while the
application retains control of role identity and execution policy.

The model states each preset with `role_key`, each route with `provider_id`/`model_id`,
and repeated independent assignments with `count` or separate tasks. User wording is
context, never a server-side role, count, route, or mutation-authorization override.
An explicit application selection of all configured roles expands from the live catalog. A composer pin wins; otherwise a preset may be overridden for one task,
or the assistant may define a helper without a preset. Unavailable routes return ready
alternatives; unsupported reasoning levels are adjusted and reported. Default routing
prefers direct authentication, while an explicit tool route is honored. A quota error
never permits a silent paid fallback. Generic Playwright tests and external Playwright
CLI commands require one-action approval in every permission mode.

## Runtime Ownership

The main process owns:

- preset and ready-route catalog generation and sanitization
- semantic role resolution, explicit overrides, and task-defined helper routing
- bounded preflight repair
- provider/model availability checks
- capacity, depth, descendant, estimated cost, and active duration limits
- token usage accounting without an unverified hard token ceiling
- child permission inheritance and write isolation
- durable Agent Run, event, transcript, approval, usage, and artifact storage
- root-owned synthesis and final-message authority

Provider adapters may expose different levels of native collaboration detail. The same
Agent Run protocol records managed, native, and honestly opaque children without
inventing unsupported capabilities.

## Primary Modules

- `src/main/moa/agent-catalog-service.mjs`
- `src/main/moa/delegation-request-resolver.mjs`
- `src/main/moa/partial-delegation-preflight.mjs`
- `src/main/chat/delegation-tool-surface.mjs`
- `src/main/chat/moa-tool-flow.mjs`
- `src/main/tools/agent-executor.mjs`
- `src/main/agents/agent-run-service.mjs`
- `src/main/agents/agent-scheduler.mjs`
- `src/main/agents/agent-managed-runtime.mjs`
- `src/main/agents/agent-event-store.mjs`
- `src/main/agents/agent-event-projector.mjs`
- `src/main/agents/workspaces/`
- `src/main/agents/providers/`

The remaining `moa:*` event names and `src/main/moa` directory are legacy internal
identifiers. They do not represent a second user-facing system; the product surface is
called **Agents**.

## Related Docs

- [Agents Guide](../agents-guide.md)
- [Agent Orchestration Architecture](./agent-orchestration.md)
- [Tool Catalog](../reference/tool-catalog.md)
- [Events and Runbook](../reference/events-and-runbook.md)
