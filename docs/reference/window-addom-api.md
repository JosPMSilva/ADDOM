# window.addom API Reference

## Who This Is For
- Power users and maintainers validating UI/runtime behavior against exposed renderer APIs.

## Prerequisites
- Familiarity with ADDOM panels and workflows.
- Read access to `src/preload/index.mjs`.

## What This Feature Does
Documents the `window.addom` API surface exposed through preload and context bridge.

## Step-by-Step Tasks
1. Identify needed namespace from sections below.
2. Use method/event contract from this page.
3. Validate behavior against runbook/timeline and integration tests.

## Root Metadata and Versioning
- `_version`: app package version string.
- `_ipcVersion`: IPC API channel version (`v1`).
- `ipc` and `v1` helpers:
  - `send(channel, payload)`
  - `invoke(channel, payload)`
  - `on(channel, callback)`

## Namespaces

## `window.addom.window`
- `minimize()`
- `maximize()`
- `close()`

## `window.addom.app`
- `openLegalDocument(documentId)`

## `window.addom.dialog`
- `openFolder()`
- `openFiles()`

## `window.addom.shell`
- `openPath(path)`
- `openExternal(url)`

## `window.addom.attachments`
- `stage(projectId, threadId, attachments, turnId?)`
- `stat(attachmentId, scope?)`
- `open(attachmentId, scope?)`
- `getTextExtractionStatus(options?)`

## `window.addom.vault`
- `getProviders(forceRefresh?)`
- `getModelCapabilities(providerId, modelId, forceRefresh?)`
- `setKey(providerId, apiKey)`
- `deleteKey(providerId)`

## `window.addom.chat`
- Actions:
  - `stream(providerId, model, messages, projectFolder, permissionMode, mode, projectId, threadId, turnId, currentUserMessage, assistantMessageId, turnOptions?)`
  - `cancel(threadId?, turnId?)`
  - `logComplianceEvent(payload)`
- Event subscriptions:
  - `onChunk`
  - `onDone`
  - `onError`
  - `onToolsPending`
  - `onToolExecuting`
  - `onToolResult`
  - `onLocalModelStart`
  - `onReasoningChunk`
  - `onReasoningDone`
  - `onCancelled`
  - `onUsage`
  - `onSourceUrl`
  - `onSourceDocument`
  - `onProviderToolOutput`
  - `onProviderToolStatus`
  - `onRuntimeDiagnostics`
  - `onCostEstimate`
  - `onPromptComposition`
  - `onTurnState`
  - `onFileChange`
  - `onContextCompacted`
  - `onContinuityStatus`
  - `onContinuityPacket`
  - `onOpenAIContinuityStatus`
  - `onOpenAICompactionEvent`
  - `onOpenAIWebSocketReconnect`
  - `onBackgroundResponseQueued`
  - `onBackgroundResponseCompleted`
  - `onBackgroundResponseFailed`
  - `onApprovalCountdown`
  - `onApprovalTimeout`
  - `onComplianceEvent`
  - `onNotice`

## `window.addom.workspace`
- `listProjects()`
- `openProject(projectPath)`
- `setActiveProject(projectId)`
- `listThreads(projectId)`
- `createThread(projectId, title?)`
- `setActiveThread(projectId, threadId)`
- `renameThread(projectId, threadId, title)`
- `listTimeline(threadId, opts?)`
- `exportThread(threadId, options?)`
- `importThread(projectId, payload?)`
- `clearThread(threadId)`
- `deleteThread(threadId)`
- `clearProject(projectId)`
- `deleteProject(projectId)`
- `clearAll()`

## `window.addom.processes`
- `listBackground(project)`
- `stopBackground(id)`
- `stopAllBackground(project)`

## `window.addom.tool`
- `onApprovalRequest(callback)`
- `respond(approvalId, decision, responseChannel, denyReason?, approvalMeta?)`

## `window.addom.file`
- `listTree(project)`: lists the project without blocking the main process. Dependency and build-output folders (`node_modules`, `dist`, `build`, `out`, `target`, and similar) and folders beyond the eager listing budget are returned with `deferred: true` and empty `children`; `.git` is not listed. A folder with more than 2,000 entries lists its first 2,000 (folders first) and ends with a `{ type: 'omitted', omittedCount }` entry for the rest.
- `listDirectory(project, dirPath)`: loads one level of a deferred folder with project-relative paths.
- `readFile(project, filePath)`
- `saveFile(project, filePath, content)`
- Events:
  - `onExternalChange`
  - `onWatcherStatus`

## `window.addom.editor`
- `service.syncDocument(payload?)`
- `service.request(payload?)`
- `requestInlineCompletion(payload?)`

## `window.addom.updater`
- `checkForUpdates()`
- `downloadUpdate()`
- `installUpdate()`
- Events:
  - `onChecking`
  - `onAvailable`
  - `onNotAvailable`
  - `onError`
  - `onProgress`
  - `onDownloaded`

## `window.addom.settings`
- `get()`
- `set(patch)`
- `takeStartupNotices()`: notices about `advanced.toml` and `settings.json` found at startup; empty after the first call
- `openNoticeFile(source)`: opens `advanced.toml` (`advanced`) or `settings.json` (`settings`)
- `acceptSecurityChange(source)`: takes the security values now in that file as the expected ones

## `window.addom.localData`
- `getSummary()`
- `deleteApiKeys()`
- `resetAllAndRestart()`

## `window.addom.skills`
- `list(payload?)`
- `categories(payload?)`
- `get(skillId)`
- `search(query, payload?)`
- `install(payload?)`

## `window.addom.pipeline`
- `list()` — the saved workflows for the composer's `/pipeline ` menu. Workflows and councils run through a chat turn (`/pipeline`, `/review`, `/council`).

## `window.addom.openaiAssets`
- `listProjectAssets(projectId)`
- `ensureProjectVectorStore(projectId)`
- `uploadFiles(payload?)`
- `attachFilesToProjectVectorStore(payload?)`
- `removeProjectAsset(assetId)`
- `deleteProjectVectorStore(projectId)`
- `syncProjectAssets(projectId)`

## `window.addom.openaiMcp`
- `listServers()`
- `saveServer(config?)`
- `deleteServer(serverId)`
- `setServerSecret(serverId, secret?)`
- `testServer(serverId)`

## `window.addom.agents`
- `listRoleTemplates()`
- `onFanoutConfirmRequest(callback)`
- `respondFanoutConfirm(requestId, decision)`

## `window.addom.agentRuns`
- `list({ projectId, threadId, cursor?, limit? })`
- `get({ projectId, threadId, runId })`
- `getTranscriptPage({ projectId, threadId, runId, nodeId, cursor?, limit? })`
- `subscribe({ projectId, threadId, runId? }, callback)`
- `control({ projectId, threadId, runId, nodeId?, action, reason? })`
- `message({ projectId, threadId, runId, fromNodeId, toNodeId, text })`
- `retry({ projectId, threadId, runId, nodeId })`

All methods are explicitly project/thread scoped. `subscribe()` resolves to an async
unsubscribe function and multiplexes the single versioned `agent-runs:event` bridge.

## `window.addom.artifacts`
- `listFiles(project)`
- `listRevisions(project, filePath)`
- `getRevision(id)`
- `getLatestForFiles(project, filePaths?)`
- `rollback(project, filePath, revId)`
- `applyToDisk(project, filePath, revId)`
- `undoFileChange(project, fileChange)`
- `undoTurnFileChanges(project, changes)`
- `deleteFile(project, filePath)`
- `deleteRevision(project, filePath, id)`
- Event:
  - `onUpdated`

## Common Pitfalls
### What Can Go Wrong
- Invoking project/thread scoped APIs without active IDs.
- Expecting event order guarantees beyond documented lifecycle flow.
- Assuming every invoke path uses versioned fallback in the same way.

## Related Settings
- `settings.get()` and `settings.set()` patches drive runtime behavior, especially
  `permissionMode`, `riskyActionPolicy`, `agentSettings`, and advanced `commandSafety`.

## Related References
- [Tool Catalog](./tool-catalog.md)
- [Settings Catalog](./settings-catalog.md)
- [Events and Runbook](./events-and-runbook.md)
