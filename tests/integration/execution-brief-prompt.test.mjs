import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildExecutionBriefPrompt,
  buildRecentExecutionBriefContext,
  upsertExecutionBriefPrompt,
} from '../../src/main/chat/execution-brief-prompt.mjs'

test('buildExecutionBriefPrompt degrades zero-tool execute turns to a compact response-only brief', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'addom_native',
    activeTools: {},
    modelSupportsTools: true,
  })

  assert.match(prompt, /\[ADDOM EXECUTION BRIEF\]/)
  assert.doesNotMatch(prompt, /Mode:/)
  assert.match(prompt, /Execution state: response_only/)
  assert.match(prompt, /Respond as a normal assistant for this turn/i)
  assert.match(prompt, /Provide code, edits, or other concrete output inline when helpful/i)
  assert.match(prompt, /strict structured contract such as "output only JSON"/i)
  assert.match(prompt, /Never propose saving ad hoc files, registering JSON manually/i)
  assert.match(prompt, /Do not claim that you ran tools, changed files, executed commands, or verified results/i)
  assert.doesNotMatch(prompt, /Permission mode:/)
  assert.doesNotMatch(prompt, /Tool surface:/)
  assert.doesNotMatch(prompt, /Tool calling:/)
  assert.doesNotMatch(prompt, /Enabled tools:/)
  assert.doesNotMatch(prompt, /call it now/i)
  assert.doesNotMatch(prompt, /advisory-only/i)
})

test('buildExecutionBriefPrompt keeps the zero-tool fallback even when model tool support is unavailable', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'autonomy',
    toolSurfaceKind: 'openai_local_runtime',
    activeTools: {},
    modelSupportsTools: false,
    modelCapabilities: { source: 'provider_probe' },
  })

  assert.match(prompt, /Execution state: response_only/)
  assert.match(prompt, /Mention tool unavailability only when it is necessary to answer accurately/i)
  assert.doesNotMatch(prompt, /Tool calling: unavailable/i)
  assert.doesNotMatch(prompt, /Enabled tools: none/i)
  assert.doesNotMatch(prompt, /Keep going until the task is complete or runtime policy blocks you/i)
})

test('buildExecutionBriefPrompt distinguishes provider-owned runtime-only tool semantics from generic unavailability', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'perplexity_search',
    activeTools: { read_file: {}, run_command: {} },
    modelSupportsTools: false,
    modelCapabilities: {
      source: 'merged_catalog',
      toolSupportMode: 'provider_owned_runtime_only',
    },
  })

  assert.match(prompt, /Tool surface: perplexity_search/)
  assert.match(prompt, /Tool calling: provider-owned runtime only \(merged_catalog\)/i)
  assert.match(prompt, /Execution state: the newest ADDOM Turn State sets the mode; plan and thinking refuse writes, commands, terminals and agents per call./)
})

test('buildExecutionBriefPrompt falls back to normalized any-tool-surface truth when toolSupportMode is absent', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'provider_owned_runtime',
    activeTools: { read_file: {} },
    modelSupportsTools: false,
    modelCapabilities: {
      source: 'merged_catalog',
      supportsAnyToolSurface: true,
    },
  })

  assert.match(prompt, /Tool calling: non-local tool surface only \(merged_catalog\)/i)
  assert.match(prompt, /Execution state: the newest ADDOM Turn State sets the mode; plan and thinking refuse writes, commands, terminals and agents per call./)
})

test('buildExecutionBriefPrompt carries full_access permission mode through the turn contract', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'full_access',
    toolSurfaceKind: 'addom_native',
    activeTools: { run_command: {} },
    modelSupportsTools: true,
  })

  assert.match(prompt, /Permission mode: full_access/)
  assert.match(prompt, /Execution state: the newest ADDOM Turn State sets the mode; plan and thinking refuse writes, commands, terminals and agents per call./)
  assert.match(prompt, /Enabled tools: run_command/)
  assert.match(prompt, /Capability catalog: unavailable/)
  assert.match(prompt, /Write strategy: read_only/)
  assert.match(prompt, /Shell target: addom_native/)
  assert.match(prompt, /Approval outlook: file tools direct; shell commands run directly when policy allows/i)
  assert.match(prompt, /Visible tool families: shell/i)
  assert.match(prompt, /Recent context: none/i)
})

test('a permission mode switch leaves the cached execution rules unchanged and rides with the turn', () => {
  const build = (permissionMode) => buildExecutionBriefPrompt({ asParts: true, mode: 'execute', permissionMode,
    toolSurfaceKind: 'addom_native', activeTools: { run_command: {}, read_file: {} }, modelSupportsTools: true })
  const full = build('full_access')
  const ask = build('ask')
  assert.equal(full.stable, ask.stable)
  assert.doesNotMatch(ask.stable, /Permission mode:|Approval outlook:/)
  assert.equal(full.fields.permissionMode, 'full_access')
  assert.equal(ask.fields.permissionMode, 'ask')
  assert.match(full.fields.approvalOutlook, /shell commands run directly when policy allows/)
  assert.match(ask.fields.approvalOutlook, /may require approval/)
})

test('buildExecutionBriefPrompt biases trivial file work toward write_file and brief execution', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'full_access',
    toolSurfaceKind: 'openai_local_runtime',
    activeTools: { write_file: {}, apply_patch: {}, run_command: {} },
    modelSupportsTools: true,
  })

  assert.match(prompt, /Use write_file for whole-file creation or replacement/i)
  assert.match(prompt, /Use edit_file for exact-text replacements and apply_patch for targeted diffs, multi-file edits, or file moves\/deletes/i)
  assert.match(prompt, /Never invoke apply_patch inside run_command, bash, or PowerShell/i)
  assert.match(prompt, /send one canonical patch string/i)
  assert.match(prompt, /strict structured output contracts \(such as output-only JSON or in-app card payloads\)/i)
  assert.match(prompt, /Write strategy: apply_patch_preferred/i)
  assert.match(prompt, /Visible tool families: files\(read\/write\), shell/i)
})

test('buildRecentExecutionBriefContext extracts recent file and failed tool context from canonical history', () => {
  const recentContext = buildRecentExecutionBriefContext([
    {
      role: 'assistant',
      content: [
        {
          type: 'tool-call',
          toolName: 'read_file',
          input: { path: 'src/auth.js' },
        },
      ],
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolName: 'apply_patch',
          output: { type: 'text', value: 'Tool error: pre-execution lint [apply_patch_missing_hunk] Apply patch requires unified diff hunks.' },
          failureClass: 'MALFORMED_PATCH_SYNTAX',
          isError: true,
        },
      ],
    },
  ])

  assert.deepEqual(recentContext, {
    lastFilePath: 'src/auth.js',
    lastFailedToolName: 'apply_patch',
    lastFailureClass: 'MALFORMED_PATCH_SYNTAX',
    lastToolFamily: 'apply_patch',
  })
})

test('buildExecutionBriefPrompt keeps recent context bounded and stable', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'addom_native',
    activeTools: { read_file: {}, edit_file: {}, write_file: {} },
    modelSupportsTools: true,
    recentContext: {
      lastFilePath: 'src/auth.js',
      lastFailedToolName: 'apply_patch',
      lastFailureClass: 'MALFORMED_PATCH_SYNTAX',
      lastToolFamily: 'apply_patch',
    },
  })

  assert.match(prompt, /Write strategy: prefer_edit_file_or_write_file/i)
  assert.match(prompt, /Shell target: not_available/i)
  assert.match(prompt, /Approval outlook: safe tool calls can proceed; sensitive operations may require approval/i)
  assert.match(prompt, /Visible tool families: files\(read\/write\)/i)
  assert.match(prompt, /Recent context: last file=src\/auth\.js; recent failure=apply_patch/i)
  assert.match(prompt, /Recent fact context: none/i)
  assert.match(prompt, /Capability catalog: read addom:\/\/capabilities\/index\.md before assuming a hidden capability is unavailable/i)
  assert.doesNotMatch(prompt, /Description:/i)
})

test('buildExecutionBriefPrompt prefers deterministic fact context over raw history context when available', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'addom_native',
    activeTools: { read_file: {}, edit_file: {}, write_file: {} },
    modelSupportsTools: true,
    recentContext: {
      lastFilePath: 'stale/raw.js',
      lastFailedToolName: '',
      lastToolFamily: '',
    },
    toolContextFacts: [
      {
        kind: 'file_read',
        toolName: 'read_file',
        filePath: 'src/facts.js',
        contentHash: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      },
      {
        kind: 'failure_class',
        toolName: 'apply_patch',
        failureClass: 'MALFORMED_PATCH_SYNTAX',
      },
    ],
  })

  assert.match(prompt, /Recent context: last file=src\/facts\.js; recent failure=apply_patch \(MALFORMED_PATCH_SYNTAX\)/i)
  assert.match(prompt, /Recent fact context: failure apply_patch \(MALFORMED_PATCH_SYNTAX\); read src\/facts\.js$/im)
  assert.doesNotMatch(prompt, /stale\/raw\.js/i)
})

function skillListing(prompt) {
  return prompt.split('\n').filter((line) => line.startsWith('- ') && line.includes('addom://skills/'))
}

test('buildExecutionBriefPrompt lists the built-in skills for the active tools instead of inlining their guidance', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'addom_native',
    activeTools: { read_file: {}, fetch_page: {}, browser_action: {}, run_command: {} },
    modelSupportsTools: true,
  })

  assert.match(prompt, /Skills: before work a skill covers, read its file with read_file; read it again if its text is no longer in this conversation\./)
  const listing = skillListing(prompt)
  assert.deepEqual(listing.map((line) => line.match(/^- ([a-z-]+) /)[1]), ['browser', 'web-research'])
  assert.match(listing[0], /\(addom:\/\/skills\/browser\/SKILL\.md\): Read before the first browser_action/)
  // The playbooks now live in the skill files, not in every request.
  assert.doesNotMatch(prompt, /Attempt direct fetch at most once per host|Playwright CLI|Cookie\/consent|cookie\/consent dialogs/i)
  assert.doesNotMatch(prompt, /Helpers have no browser/)
  assert.match(prompt, /Before showing a screenshot, inspect it/)
})

test('buildExecutionBriefPrompt lists skills only when read_file can open them', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    activeTools: { fetch_page: {}, browser_action: {}, run_command: {} },
    modelSupportsTools: true,
  })
  assert.doesNotMatch(prompt, /Skills: before work/)
  assert.deepEqual(skillListing(prompt), [])
  assert.deepEqual(skillListing(buildExecutionBriefPrompt({ activeTools: { read_file: {}, run_command: {} } })), [])
})

test('buildExecutionBriefPrompt keeps browser steps with the root when helpers can be delegated', () => {
  // The main chat must not hand a browser or screenshot request to helpers that can only fetch pages.
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'addom_native',
    activeTools: { fetch_page: {}, browser_action: {}, delegate_tasks: {} },
    modelSupportsTools: true,
    delegationAvailable: true,
  })
  assert.match(prompt, /Helpers have no browser: keep interaction, cookie choices and screenshots for yourself/)
  assert.match(prompt, /instead of delegating another fetch-only agent/)
})

test('browser screenshot guidance requires checking the requested detail instead of claiming an obscured price', () => {
  const prompt = buildExecutionBriefPrompt({ activeTools: { browser_action: {}, show_file: {} } })
  assert.match(prompt, /Before showing a screenshot, inspect it and verify that the requested detail is visible/)
  assert.match(prompt, /Dismiss obstructing country dialogs and reject non-essential cookies/i)
  assert.match(prompt, /if an overlay still hides the detail, say so/i)
  assert.doesNotMatch(buildExecutionBriefPrompt({ activeTools: { read_file: {} } }), /dismiss obstructing country dialogs/i)
})

test('buildExecutionBriefPrompt points curated skill and terminal session requests to their skills', () => {
  const curated = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'openai_hosted',
    activeTools: { read_file: {}, list_curated_skills: {}, install_curated_skill: {}, run_command: {} },
    modelSupportsTools: true,
  })
  assert.match(curated, /Visible tool families: .*skills/i)
  assert.match(skillListing(curated).join('\n'), /^- curated-skills \(addom:\/\/skills\/curated-skills\/SKILL\.md\)/)
  assert.doesNotMatch(curated, /For curated OpenAI skill requests/)

  const terminal = buildExecutionBriefPrompt({
    mode: 'execute',
    activeTools: { read_file: {}, terminal_session_open: {} },
    modelSupportsTools: true,
  })
  assert.match(skillListing(terminal).join('\n'), /^- terminal-sessions \(addom:\/\/skills\/terminal-sessions\/SKILL\.md\)/)
})

test('buildExecutionBriefPrompt lists visible thread terminal sessions with access state', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'addom_native',
    activeTools: {
      terminal_session_list: {},
      terminal_session_open: {},
      terminal_session_read_snapshot: {},
      terminal_session_wait_for_output: {},
      terminal_session_attach: {},
      terminal_session_write: {},
    },
    modelSupportsTools: true,
    visibleTerminalSessions: [
      {
        sessionId: 'term_user_1',
        cwd: 'C:\\Users\\example\\Documents\\ADDOM',
        shell: 'powershell',
        owner: 'user',
        focusedSurface: 'chat_dock',
        access: 'locked_by_user',
        outputSequence: 17,
        suggestedUse: 'visible only until the user hands it back to AI',
      },
      {
        sessionId: 'term_ai_1',
        cwd: 'C:\\Users\\example\\Documents\\ADDOM',
        shell: 'powershell',
        owner: 'model',
        focusedSurface: 'chat_dock',
        access: 'ai_reusable',
        outputSequence: 42,
        suggestedUse: 'reuse this session for the ongoing interactive workflow',
      },
    ],
  })

  assert.match(prompt, /Visible terminal sessions: term_user_1 \(cwd=C:\\Users\\example\\Documents\\ADDOM, shell=powershell, owner=user, surface=chat_dock, access=locked_by_user, next=17, use=visible only until the user hands it back to AI\); term_ai_1 \(cwd=C:\\Users\\example\\Documents\\ADDOM, shell=powershell, owner=model, surface=chat_dock, access=ai_reusable, next=42, use=reuse this session for the ongoing interactive workflow\)/i)
  assert.match(prompt, /Recent terminal context: none/i)
  assert.match(prompt, /If a listed terminal says access=locked_by_user, acknowledge it exists without claiming read or write access until the user hands it back/i)
  assert.match(prompt, /If a listed terminal says access=ai_reusable, reuse that sessionId directly instead of opening another terminal/i)
  // The how-to lines moved to the terminal-sessions skill.
  assert.doesNotMatch(prompt, /Use terminal_session_wait_for_output after terminal_session_write/i)
})

test('buildExecutionBriefPrompt adds terminal reuse and anti-loop guidance from recent terminal facts', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'addom_native',
    activeTools: {
      terminal_session_list: {},
      terminal_session_open: {},
      terminal_session_read_snapshot: {},
      terminal_session_wait_for_output: {},
      terminal_session_write: {},
    },
    modelSupportsTools: true,
    toolContextFacts: [
      {
        kind: 'terminal_session',
        toolName: 'terminal_session_write',
        action: 'write',
        sessionId: 'term_ai_1',
        commandPreview: 'npm run dev',
        commandHash: 'a'.repeat(64),
        outputSequence: 42,
      },
      {
        kind: 'terminal_session',
        toolName: 'terminal_session_wait_for_output',
        action: 'wait_for_output',
        sessionId: 'term_ai_1',
        outputSequence: 42,
        sinceSequence: 42,
        outputProgress: false,
        matched: false,
        timedOut: true,
      },
      {
        kind: 'terminal_session',
        toolName: 'terminal_session_wait_for_output',
        action: 'wait_for_output',
        sessionId: 'term_ai_1',
        outputSequence: 42,
        sinceSequence: 42,
        outputProgress: false,
        matched: false,
        timedOut: true,
      },
    ],
    visibleTerminalSessions: [
      {
        sessionId: 'term_ai_1',
        cwd: 'C:\\Users\\example\\Documents\\ADDOM',
        shell: 'powershell',
        owner: 'model',
        focusedSurface: 'chat_dock',
        access: 'ai_reusable',
        outputSequence: 42,
        suggestedUse: 'reuse this session for the ongoing interactive workflow',
      },
    ],
  })

  assert.match(prompt, /Recent context: recent tool family=terminal_session_wait_for_output; recent terminal=term_ai_1 action=wait_for_output command=npm run dev/i)
  assert.match(prompt, /Recent terminal context: term_ai_1, action=wait_for_output, command=npm run dev, next=42, reusable=term_ai_1, loop_risk=wait_timeout_streak/i)
  assert.match(prompt, /Prefer reusing term_ai_1 \(shell=powershell\) when continuing the same interactive workflow instead of opening another terminal/i)
  assert.match(prompt, /prefer sinceSequence=42 on the next snapshot or wait call/i)
  assert.match(prompt, /Recent terminal waits timed out repeatedly without output progress\. Do not loop on the same wait pattern again/i)
})

test('buildExecutionBriefPrompt says when the reusable terminal is not the one the model used before', () => {
  // The model wrote PowerShell to its own session; after a restart only the user's cmd session is open.
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'addom_native',
    activeTools: { terminal_session_open: {}, terminal_session_write: {}, terminal_session_wait_for_output: {} },
    modelSupportsTools: true,
    toolContextFacts: [{
      kind: 'terminal_session',
      toolName: 'terminal_session_write',
      action: 'write',
      sessionId: 'term_old',
      commandPreview: 'Write-Output "Hello"',
      commandHash: 'b'.repeat(64),
      outputSequence: 31,
    }],
    visibleTerminalSessions: [{
      sessionId: 'term_new',
      cwd: 'C:\\Users\\example\\Documents\\ADDOM',
      shell: 'default',
      shellKind: 'cmd',
      owner: 'user',
      focusedSurface: 'chat_dock',
      access: 'ai_reusable',
      outputSequence: 6,
      suggestedUse: 'reuse this session for the ongoing interactive workflow',
    }],
  })

  assert.match(prompt, /term_new \(cwd=[^)]*shell=cmd,/)
  assert.match(prompt, /Your last terminal term_old is no longer open\. term_new is a different session \(shell=cmd\); write commands for its shell, not the earlier one\./)
  assert.doesNotMatch(prompt, /Prefer reusing term_new/)
  assert.doesNotMatch(prompt, /sinceSequence=31/)
})

test('buildExecutionBriefPrompt lets the model infer delegation without forcing escalation after failed attempts', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'addom_native',
    activeTools: { read_file: {}, delegate_tasks: {}, edit_file: {} },
    modelSupportsTools: true,
    delegationAvailable: true,
  })

  assert.match(prompt, /Honor explicit user requests to delegate when a bounded task can be formed/i)
  assert.match(prompt, /parallel or independent specialist work materially helps/i)
  assert.match(prompt, /keep trivial or tightly serial work local/i)
  assert.doesNotMatch(prompt, /two different attempts leave the same problem unchanged/i)
  assert.match(prompt, /They run on your own model; set another ready model only when the user or the project instructions name it/)
  assert.match(prompt, /Check cheap agent findings yourself or report them as unverified/i)
  assert.match(prompt, /if you did work an agent was asked to do, say so/i)
  assert.doesNotMatch(prompt, /Lead Engineer and Orchestrator of a multi-agent team/i)
})

test('buildExecutionBriefPrompt omits MoA hint when delegation is not available this turn', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'addom_native',
    activeTools: { read_file: {}, edit_file: {} },
    modelSupportsTools: true,
    delegationAvailable: true,
  })

  assert.doesNotMatch(prompt, /Honor explicit user requests to delegate/i)
  assert.doesNotMatch(prompt, /Use semantic routing unless the user explicitly requests a configured role/i)
})

test('buildExecutionBriefPrompt omits duplicated micro-rules already governed by SYSTEM_PROMPT', () => {
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'full_access',
    toolSurfaceKind: 'addom_native',
    activeTools: { read_file: {}, write_file: {}, run_command: {}, create_directory: {} },
    modelSupportsTools: true,
  })

  assert.doesNotMatch(prompt, /ordered execute request with cues like first, then/i)
  assert.doesNotMatch(prompt, /choose yourself, you decide, or use your judgment/i)
  assert.doesNotMatch(prompt, /Preserve exact required output filenames/i)
})

test('upsertExecutionBriefPrompt replaces prior execution brief block instead of duplicating it', () => {
  const first = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    activeTools: { read_file: {}, write_file: {} },
    modelSupportsTools: true,
  })
  const second = buildExecutionBriefPrompt({
    mode: 'thinking',
    permissionMode: 'ask',
    activeTools: {},
    modelSupportsTools: true,
  })

  const seeded = `You are ADDOM.\n\n${first}\n\n[ADDOM Runtime Context]\nOS: Windows`
  const updated = upsertExecutionBriefPrompt(seeded, second)

  assert.equal((updated.match(/\[ADDOM EXECUTION BRIEF\]/g) || []).length, 1)
  assert.match(updated, /\[ADDOM Runtime Context\]/)
  assert.match(updated, /Execution state: response_only/)
  assert.doesNotMatch(updated, /read_file/)
})

test('upsertExecutionBriefPrompt keeps base prompt text that names the brief in prose', () => {
  const base = 'You are ADDOM.\nYou will receive an authoritative "[ADDOM EXECUTION BRIEF]" block for the current turn.\nRead files first.\n\n[ADDOM Runtime Context]\nos_family=windows'
  const first = upsertExecutionBriefPrompt(base, '[ADDOM EXECUTION BRIEF]\nMode: execute\n[ADDOM EXECUTION BRIEF END]')
  const second = upsertExecutionBriefPrompt(first, '[ADDOM EXECUTION BRIEF]\nMode: plan\n[ADDOM EXECUTION BRIEF END]')

  assert.equal(second, `${base}\n\n[ADDOM EXECUTION BRIEF]\nMode: plan\n[ADDOM EXECUTION BRIEF END]`)
  assert.equal(upsertExecutionBriefPrompt(second, ''), base)
})

test('buildExecutionBriefPrompt never transfers a cursor from a still-open user-locked terminal', () => {
  // The user took over the previous terminal; the AI can use a different shell.
  const prompt = buildExecutionBriefPrompt({
    mode: 'execute',
    permissionMode: 'ask',
    toolSurfaceKind: 'addom_native',
    activeTools: { terminal_session_open: {}, terminal_session_write: {}, terminal_session_wait_for_output: {} },
    modelSupportsTools: true,
    toolContextFacts: [{
      kind: 'terminal_session',
      toolName: 'terminal_session_write',
      action: 'write',
      sessionId: 'term_old',
      commandPreview: 'Write-Output "Hello"',
      commandHash: 'b'.repeat(64),
      outputSequence: 31,
    }],
    visibleTerminalSessions: [{ sessionId: 'term_old', shellKind: 'powershell', access: 'locked_by_user', owner: 'user' }, {
      sessionId: 'term_new',
      cwd: 'C:\\Users\\example\\Documents\\ADDOM',
      shell: 'default',
      shellKind: 'cmd',
      owner: 'user',
      focusedSurface: 'chat_dock',
      access: 'ai_reusable',
      outputSequence: 6,
      suggestedUse: 'reuse this session for the ongoing interactive workflow',
    }],
  })

  assert.match(prompt, /term_new \(cwd=[^)]*shell=cmd,/)
  assert.match(prompt, /term_new is a different session \(shell=cmd\); write commands for its shell, not the earlier one\./)
  assert.doesNotMatch(prompt, /Your last terminal term_old is no longer open/)
  assert.doesNotMatch(prompt, /Prefer reusing term_new/)
  assert.doesNotMatch(prompt, /sinceSequence=31/)
})

test('the brief says OpenAI web search is built in, so the model does not look for it', () => {
  const brief = tool => buildExecutionBriefPrompt({ toolSurfaceKind: 'addom_native', activeTools: { read_file: {}, web_search: tool } })
  assert.match(brief({ type: 'provider', id: 'openai.web_search' }), /Enabled tools: [^\n]*web_search \(your built-in web search[^\n]*never through tool_search or call_tool\)/)
  assert.doesNotMatch(brief({ description: 'A tool ADDOM runs.' }), /built-in web search/)
})
