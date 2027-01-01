# window.addom API

ADDOM's interface runs in a sandboxed renderer. It reaches the main process only through `window.addom`,
which the preload script exposes. This page lists that surface for contributors. It is internal: names and
arguments can change in any release.

The preload source is in `src/preload/`. A `?` marks an optional argument. Functions that start with
`on` take a callback and return a function that removes it.

`_version` is the app version and `_ipcVersion` the version of the channels.

## `window.addom.app`

Startup, quit and legal documents.

- `openLegalDocument(documentId)`
- `replyQuitDecision(requestId, decision?)`
- `startupReady()`

Events: `onPrepareQuit`, `onSecondInstance`, `onRendererRecovered`.

## `window.addom.window`

Window controls and system notifications.

- `minimize()`
- `maximize()`
- `isMaximized()`
- `close()`
- `notify({ id, title, body }?)`
- `dismissNotification(id)`

Events: `onMaximizedChange`, `onNotificationClick`.

## `window.addom.automations`

Chats ADDOM starts at set times.

- `list()`
- `runs(id, before?)`
- `save({ id?, value })`
- `editProposal(id, value)`
- `pause(id)`
- `resume(id)`
- `runNow(id)`
- `stop(id)`
- `delete(id)`
- `opened({ threadId?, runId? })`

Events: `onChanged`, `onEnded`.

## `window.addom.dialog`

System pickers.

- `openFolder(options?)`
- `openFiles(options?)`

## `window.addom.shell`

Open paths and links outside ADDOM.

- `openPath(p)`
- `openExternal(url)`
- `openProjectPage(p)`

## `window.addom.clipboard`

Clipboard text.

- `readText()`
- `writeText(value?)`

## `window.addom.terminal`

Terminal sessions and their archive.

- `getRuntimeHealth()`
- `createSession(payload?)`
- `listSessions(options?)`
- `attachSession(sessionId, options?)`
- `publishVisibleSnapshot(sessionId, payload?)`
- `writeSession(sessionId, data, options?)`
- `resizeSession(sessionId, cols, rows, options?)`
- `interruptSession(sessionId, options?)`
- `closeSession(sessionId, signal?, options?)`
- `terminateSession(sessionId, options?)`
- `renameSession(sessionId, sessionTitle?, options?)`
- `takeOverSession(sessionId, options?)`
- `handBackSession(sessionId, options?)`
- `focusSessionSurface(sessionId, surface, options?)`
- `listArchivedSessions(options?)`
- `getArchivedSession(sessionId, options?)`
- `deleteArchivedSession(sessionId, options?)`
- `subscribe(options?, cb)`

## `window.addom.attachments`

Message attachments.

- `stage(projectId, threadId, attachments?, turnId?)`
- `stat(attachmentId, scope?)`
- `open(attachmentId, scope?)`
- `copy(attachment, scope?)`
- `reveal(attachment, scope?)`
- `saveAs(attachment, scope?)`
- `listOpenWith(attachment, scope?)`
- `openWith(attachment, applicationId, scope?)`
- `getTextExtractionStatus(options?)`

## `window.addom.vault`

Providers, models and saved keys.

- `getProviders(forceRefresh?)`
- `getProviderModels(providerId, forceRefresh?)`
- `getLocalProviders()`
- `getModelCapabilities(providerId, modelId, forceRefresh?)`
- `setKey(id, key)`
- `deleteKey(id)`
- `checkKey(id, force?)`

## `window.addom.chat`

Turns and their live events.

- `stream(providerId, model, messages, projectFolder, mode?, projectId?, threadId?, turnId?, currentUserMessage?, assistantMessageId?, turnOptions?)`
- `cancel(threadId?, turnId?)`
- `sendTurnMessage(payload?)`
- `withdrawTurnMessage(payload?)`
- `loadTurnMessageQueue()`
- `reattachLiveTurns(payload?)`
- `getBackgroundHelperSnapshot()`
- `stopWakeBackgroundCommands(threadId)`
- `getTaskList(payload?)`
- `removeTaskNotes(payload?)`
- `saveTurnMessageQueue(payload?)`
- `logComplianceEvent(payload?)`

Events: `onChunk`, `onAssistantCommentary`, `onDone`, `onError`, `onToolsPending`, `onToolExecuting`, `onToolOutput`, `onToolResult`, `onPlanDocumentReady`, `onPlanLifecycleEvent`, `onReasoningChunk`, `onReasoningDone`, `onCancelled`, `onUsage`, `onSourceUrl`, `onSourceDocument`, `onProviderToolOutput`, `onProviderToolStatus`, `onRuntimeDiagnostics`, `onCostEstimate`, `onPromptComposition`, `onTurnState`, `onTurnUserMessage`, `onFileChange`, `onArtifactTracking`, `onWriteConflict`, `onContextCompacted`, `onOpenAIContinuityStatus`, `onOpenAIWebSocketReconnect`, `onBackgroundResponseQueued`, `onBackgroundResponseCompleted`, `onBackgroundResponseFailed`, `onApprovalCountdown`, `onApprovalTimeout`, `onComplianceEvent`, `onNotice`, `onBackgroundJobEnded`, `onBackgroundHelpersRunning`, `onBackgroundCommandsRunning`.

## `window.addom.workspace`

Projects and threads.

- `listProjects()`
- `openProject(projectPath, options?)`
- `setActiveProject(projectId, options?)`
- `clearActiveProject(options?)`
- `listThreads(projectId)`
- `searchThreadText(query)`
- `createThread(projectId, title?, options?)`
- `autoTitleThread(projectId, threadId, prompt?)`
- `setActiveThread(projectId, threadId, options?)`
- `acknowledgeThreadActivity(threadId, acknowledgedAt)`
- `getThreadPermissionMode(threadId)`
- `setThreadPermissionMode(threadId, permissionMode)`
- `setThreadRoute(threadId, provider, model)`
- `renameThread(projectId, threadId, title)`
- `listTimeline(threadId, opts?)`
- `exportThread(threadId, options?)`
- `chooseThreadImport(title?)`
- `importThread(projectId, payload?, options?)`
- `getDisposalImpact(payload?)`
- `stopActiveWork(payload?)`
- `deleteThread(threadId, options?)`
- `removeProject(projectId, options?)`
- `projectFolderStatus()`
- `locateProject(projectId, options?)`

Events: `onActiveProjectChanged`.

## `window.addom.documents`

Documents and managed plans.

- `read(projectId, filePath)`
- `reveal(projectId, filePath)`
- `readPlanState({ projectRoot, threadId, planId }?)`
- `readManagedPlan({ projectRoot, threadId, planId }?)`
- `revealManagedPlan({ projectRoot, threadId, planId }?)`
- `saveManagedPlanCopy({ projectRoot, threadId, planId, expectedRevision }?)`
- `addPlanReviewChange({ projectRoot, threadId, planId, headingAnchor, blockId, blockKind, blockText, instruction, expectedRevision }?)`
- `removePlanReviewChange({ projectRoot, threadId, planId, changeId, expectedRevision }?)`
- `submitPlanReviewChanges({ projectRoot, threadId, planId, expectedRevision }?)`
- `terminatePlan({ projectRoot, threadId }?)`
- `implementManagedPlan({ projectRoot, threadId, planId, expectedRevision }?)`
- `answerPlanDirection({ projectRoot, threadId, planId, questionId, answer, expectedRevision, expectedDirectionRevision }?)`
- `changePlanDirection({ projectRoot, threadId, planId, feedback, expectedRevision, expectedDirectionRevision }?)`
- `retryPlanDirection({ projectRoot, threadId, planId, expectedRevision, expectedDirectionRevision }?)`
- `keepCurrentPlan({ projectRoot, threadId, planId, expectedRevision, expectedDirectionRevision }?)`
- `selectPlanAuthoringProfile({ projectRoot, threadId, planId, selectedProfile, expectedRevision, expectedDirectionRevision }?)`

## `window.addom.processes`

Commands an agent ran.

- `listBackground(project, options)`
- `readBackgroundOutput(id)`
- `listCommands(threadIds)`
- `clearFinished(threadIds, options)`
- `stopBackground(id)`
- `stopBackgroundCommands(ids)`
- `stopAllBackground(project)`

## `window.addom.tool`

Tool approvals.

- `respond(approvalId, decision, responseChannel?, denyReason?, approvalMeta?)`

Events: `onApprovalRequest`, `onApprovalWithdrawn`.

## `window.addom.instructions`

`ADDOM.md` and `AGENTS.md`.

- `read(payload?)`
- `save(payload?)`

Events: `onUpdated`.

## `window.addom.file`

Project files.

- `listTree(project)`
- `listDirectory(project, dirPath)`
- `findProjectFiles(project, query?)`
- `searchProjectText(project, query)`
- `suggestReferences(project, query?, options?)`
- `mutateEntry(project, { action, filePath, newPath }?)`
- `readFile(project, filePath)`
- `embedMockupFiles(project, html, threadId?)`
- `readAttachment(project, filePath)`
- `openExternal(project, filePath)`
- `revealEntry(project, filePath)`
- `saveFile(project, filePath, content, encoding?, expectedDiskRevision?)`

Events: `onTreeChanged`, `onExternalChange`, `onWatcherStatus`.

`listTree` returns dependency and build-output folders (`node_modules`, `dist`, `build`, `out`, `target` and similar), and folders beyond its first pass, with `deferred: true` and no children; load them with `listDirectory`. `.git` is not listed. A folder with more than 2,000 entries lists the first 2,000 and ends with an `omitted` entry that counts the rest.

## `window.addom.editor`

Language services and inline completion.

- `requestInlineCompletion(payload?)`
- `service.syncDocument(payload?)`
- `service.request(payload?)`
- `service.refreshRuntime(payload?)`

## `window.addom.updater`

App updates.

- `getState()`
- `checkForUpdates()`
- `downloadUpdate()`
- `refreshInstallReadiness(preflight)`
- `installUpdate(preflight)`

Events: `onStateChanged`.

## `window.addom.settings`

Settings, themes and startup notices.

- `get()`
- `set(patch)`
- `setProviderAuthMethod(providerId, authMethod)`
- `setProviderRuntimeSettings(providerId, runtimeSettings)`
- `setMoaRoles(moaRoles)`
- `setMoaAgentLimits(limits)`
- `exportTheme(name?, options?)`
- `importTheme(options?)`
- `takeStartupNotices()`
- `openNoticeFile(source)`
- `acceptSecurityChange(source)`

Events: `onUpdated`.

`takeStartupNotices` returns notices about `advanced.toml` and `settings.json` once. `acceptSecurityChange` takes the security values now in that file as the expected ones.

## `window.addom.localData`

Data summary, key deletion and reset.

- `getSummary()`
- `deleteApiKeys()`
- `resetAllAndRestart()`

## `window.addom.openaiPlan`

Sign-in with a ChatGPT plan.

- `getState()`
- `startLogin(mode?)`
- `cancelLogin(loginId)`
- `useAccount(accountId)`
- `signOut(accountId)`

Events: `onStateUpdated`.

## `window.addom.git`

Git panel actions.

- `getHeaderStatus(projectFolder)`
- `getRepositoryStatus(projectFolder)`
- `getFileDiff(projectFolder, filePath, options?)`
- `stageHunk(projectFolder, filePath, hunkId)`
- `discardHunk(projectFolder, filePath, hunkId)`
- `unstageHunk(projectFolder, filePath, hunkId)`
- `restoreFile(projectFolder, filePath)`
- `stageFile(projectFolder, filePath, payload?)`
- `unstageFile(projectFolder, filePath, payload?)`
- `keepConflictSide(projectFolder, filePath, payload?)`
- `markResolved(projectFolder, filePath, payload?)`
- `listBranches(projectFolder)`
- `switchBranch(projectFolder, name)`
- `createBranch(projectFolder, name)`
- `finishOperation(projectFolder, action, payload?)`
- `stageAll(projectFolder, payload?)`
- `setFilesStaged(projectFolder, files?, staged?)`
- `unstageAll(projectFolder)`
- `stageLines(projectFolder, filePath, payload?)`
- `unstageLines(projectFolder, filePath, payload?)`
- `discardLines(projectFolder, filePath, payload?)`
- `commitStaged(projectFolder, message, payload?)`

## `window.addom.skills`

Skills.

- `list(payload?)`
- `categories(payload?)`
- `get(skillId)`
- `search(query, payload?)`
- `install(payload?)`

## `window.addom.pipeline`

Saved workflows for `/pipeline`.

- `list()`

## `window.addom.openaiAssets`

OpenAI Project Knowledge.

- `listProjectAssets(projectId)`
- `ensureProjectVectorStore(projectId)`
- `uploadFiles(payload?)`
- `attachFilesToProjectVectorStore(payload?)`
- `removeProjectAsset(assetId)`
- `deleteProjectVectorStore(projectId)`
- `syncProjectAssets(projectId)`

## `window.addom.openaiMcp`

OpenAI MCP servers.

- `listServers()`
- `saveServer(config?)`
- `deleteServer(serverId)`
- `setServerSecret(serverId, secret?)`
- `testServer(serverId)`

## `window.addom.agents`

Agent roles and launch confirmation.

- `listRoleTemplates()`
- `respondFanoutConfirm(requestId, decision)`

Events: `onFanoutConfirmRequest`.

## `window.addom.artifacts`

File revisions.

- `listFiles(project, options?)`
- `listRevisions(project, filePath)`
- `getRevision(id, project?, filePath?)`
- `changedOnDisk(project, filePath)`
- `getLatestForFiles(project, filePaths?)`
- `rollback(project, filePath, revId)`
- `applyToDisk(project, filePath, revId)`
- `undoFileChange(project, fileChange?)`
- `undoTurnFileChanges(project, changes?)`
- `deleteFile(project, filePath)`
- `deleteRevision(project, filePath, id)`
- `requestMergeProposal(project, opts?)`
- `applyMergeResolution(project, opts?)`

Events: `onUpdated`.

## `window.addom.agentRuns`

Helper agent runs.

- `list(input?)`
- `get(input?)`
- `listSnapshotsForThread(input?)`
- `getTranscriptPage(input?)`
- `getConversation(input?)`
- `getConversationTranscriptPage(input?)`
- `subscribe(input?, callback)`
- `control(input?)`
- `followup(input?)`
- `sendTurnMessage(input?)`
- `withdrawTurnMessage(input?)`
- `cancelQueuedFollowup(input?)`
- `promoteConversation(input?)`
- `retry(input?)`

Calls are scoped to a project and thread. `subscribe` resolves to a function that ends the subscription.

## `window.addom.browserPreview`

The browser in the side panel.

- `attach(threadId, size)`
- `detach(threadId)`
- `clearData()`
- `editContext(threadId)`
- `edit(threadId, contextId, action, text?)`
- `open(threadId, url)`
- `history(threadId, action)`
- `tab(threadId, action, tabId?, index?)`
- `answerRequest(threadId, action, requestId, text)`
- `openFile(threadId, projectRoot?, filePath?)`
- `openMockup(threadId, html?)`
- `capture(threadId)`
- `saveScreenshot(threadId, projectRoot?)`
- `setViewport(threadId, viewport?)`
- `setDisplay(threadId, size)`
- `input(threadId, event?)`
- `ackFrame(threadId)`
- `setSurface(threadId, surface?)`
- `setControl(threadId, look?)`
- `focusPage(threadId)`

Events: `onFrame`, `onState`, `onShow`, `onSnapshot`, `onFocusAddress`, `onStopTurn`.

## Related References

- [Tool Catalog](./tool-catalog.md)
- [Settings Catalog](./settings-catalog.md)
- [Events and Runbook](./events-and-runbook.md)
