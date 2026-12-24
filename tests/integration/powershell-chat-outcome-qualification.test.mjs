import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { runCommand } from '../../src/main/tools/command-tools-runner.mjs'
import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'
import { mapActivityToCanonicalExecutionEvents } from '../../src/renderer/store/chat/live-execution-store-activity.mjs'
import { reduceCanonicalExecutionEvent } from '../../src/renderer/store/chat/live-execution-canonical-reducer.mjs'
import { reducePersistedTimelineRecords } from '../../src/renderer/store/chat/timeline-execution-event-adapter.mjs'

test('real PowerShell error records survive approval execution and live/saved command steps', {
  skip: process.platform !== 'win32',
}, async () => {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-shell-chat-'))
  try {
    fs.writeFileSync(path.join(projectFolder, 'input.json'), '{"":1}')
    const cases = [
      ["Get-Content -Raw './input.json' | ConvertFrom-Json; Write-Output 'later success'", true],
      ["try { Get-Content -Raw './input.json' | ConvertFrom-Json -ErrorAction Stop } catch {}; Write-Output 'ok'", false],
      ["node -e \"console.error('native diagnostic')\"; Write-Output 'ok'", false],
    ]
    for (const [command, expectedError] of cases) {
      const tc = { id: 'shell-call', name: 'run_command' }
      const toolInput = { command, shell: 'powershell', timeout_ms: 15_000 }
      const execution = await executeApprovedToolStep({
        tc, toolInput, projectFolder, activeThreadId: 'shell-thread', activeTurnId: 'shell-turn',
        loop: { abortController: new AbortController(), cancelled: false },
        helpers: {
          takeShellWriteSnapshot: async () => null, detectShellWriteArtifactChanges: async () => [],
          isOpenAILocalRuntimeToolName: () => false,
          executeTool: (root, name, input, options) => {
            assert.equal(name, 'run_command')
            return runCommand(root, input, options)
          },
          resolveToolWriteArtifactMeta: async () => null,
          buildMissingDependencyInstallHint: () => '', isAbortError: () => false,
        },
      })
      assert.equal(execution.isError, expectedError, command)
      const facts = { source: 'powershell_clixml', errorStream: true, exitCode: 0 }
      if (expectedError) {
        assert.equal(execution.toolErrorCode, 'powershell_error_stream')
        assert.deepEqual(execution.shellErrorFacts, facts)
        assert.match(execution.result, /later success/)
      } else assert.equal(execution.shellErrorFacts, null)

      const sent = []
      const saved = []
      const turnToolResults = []
      recordToolStepOutcome({
        ...execution, tc, toolInput, toolEventInput: toolInput, projectFolder,
        threadId: 'shell-thread', turnId: 'shell-turn', stepId: 'shell-step',
        sequence: 1, startedAt: 10, finishedAt: 20, durationMs: 10, decision: 'approved',
        turnToolResults,
        send: (channel, payload) => sent.push({ channel, payload }),
        persistTimelineEvent: (kind, payload) => saved.push({ kind, ...payload }),
      })
      const live = sent.find(row => row.channel === 'chat:tool-result').payload
      const persisted = saved.find(row => row.kind === 'tool_result')
      assert.equal(live.isError, expectedError)
      assert.equal(persisted.meta.isError, expectedError)
      assert.equal(turnToolResults[0].isError, expectedError)
      if (expectedError) {
        assert.deepEqual(live.shellErrorFacts, facts)
        assert.deepEqual(persisted.meta.shellErrorFacts, facts)
      }
      const liveState = mapActivityToCanonicalExecutionEvents({ ...live, type: 'result' }).reduce(
        (state, event) => reduceCanonicalExecutionEvent(state, event),
        { turnsById: {}, turnOrder: [] },
      )
      const savedState = reducePersistedTimelineRecords([persisted])
      for (const state of [liveState, savedState]) {
        const sessions = Object.values(state.turnsById['shell-turn'].sessionsById)
        assert.equal(sessions.length, 1)
        assert.equal(sessions[0].toolKind, 'command')
        assert.equal(sessions[0].state, expectedError ? 'failed' : 'succeeded')
      }
    }
  } finally {
    fs.rmSync(projectFolder, { recursive: true, force: true })
  }
})
