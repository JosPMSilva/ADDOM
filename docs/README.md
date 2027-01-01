# ADDOM Documentation

These guides describe the current `0.3.2-beta` release. Start with the setup path, then use the task guides and references for the surface you are working with.

Localization remains partial in `0.3.2-beta`: supported locales cover the translation-backed application shell and many primary workflows, but some newer or infrequent renderer surfaces still fall back to English. Commands, paths, provider/model IDs, protocols, and support-critical technical tokens remain canonical English.

## Start Here

1. [Quickstart](./quickstart.md)
2. [Windows Store and WinGet](./windows-store-and-winget.md)
3. [Core Concepts](./core-concepts.md)
4. [Chat Guide](./chat-guide.md)
5. [Tools and Approvals](./tools-and-approvals.md)
6. [Plans Guide](./plans-guide.md)
7. [Editor Guide](./editor-guide.md)
8. [Git Guide](./git-guide.md)
9. [Browser Guide](./browser-guide.md)

## Workspace Guides

- [Workspace and Threads](./workspace-threads-guide.md)
- [Command Palette and Shortcuts](./command-palette-and-shortcuts.md)
- [Settings Reference](./settings-reference.md)
- [Attachments Guide](./attachments-guide.md)
- [Updates, Backup, and Reset](./updates-backup-reset.md)
- [Troubleshooting](./troubleshooting.md)

## Advanced Features

- [Agents Guide](./agents-guide.md)
- [Automations Guide](./automations-guide.md)
- [Memory Guide](./memory-guide.md)
- [Artifacts Guide](./artifacts-guide.md)
- [OpenRouter Setup and Compatibility](./openrouter-byok-and-smoke.md)

## Architecture

- [Agent Orchestration Architecture](./architecture/agent-orchestration.md)
- [Agent Delegation Workflow](./architecture/agent-delegation-workflow.md)
- [Chat Command Surface](./architecture/chat-command-surface.md)
- [Event Bridge and Execution Stream](./architecture/event-bridge-and-execution-stream.md)
- [Continuity System](./architecture/continuity-system.md)
- [Reasoning Render Pipeline](./architecture/reasoning-render-pipeline.md)
- [Shared Rich Content Renderer](./architecture/shared-rich-content-renderer-contract.md)

## Reference

- [window.addom API](./reference/window-addom-api.md)
- [Tool Catalog](./reference/tool-catalog.md)
- [Settings Catalog](./reference/settings-catalog.md)
- [Events and Runbook](./reference/events-and-runbook.md)
- [OpenRouter Compatibility](./reference/openrouter-compatibility-matrix.md)
- [Model Catalog Maintenance](./model-catalog-maintenance.md)

## Project Policies

- [Contributing Guide](../CONTRIBUTING.md)
- [Security Policy](../SECURITY.md)
- [Privacy Policy](../PRIVACY.md)
- [Code Signing Policy](./code-signing-policy.md)
- [Security CSP Threat Model](./security-csp-threat-model.md)
- [Changelog](../CHANGELOG.md)

Run `npm run check:docs-links` and `npm run check:public-docs` after documentation changes. These checks validate links, anchors, tracked targets, documented npm commands, and the explicit public-document inventory.
