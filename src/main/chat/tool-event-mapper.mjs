import { namedCommandExitCode } from './command-exit-code.mjs'
import { keepOutputEnds } from '../../common/terminal/command-output-preview.mjs'
import { getBackgroundCommandDisplay } from '../tools/command-tools-background.mjs'
import { DEFAULT_COMMAND_TIMEOUT_MS } from '../tools/command-tools-policy.mjs'
import { extractPatchTargetOperations } from '../../common/chat/patch-target-headers.mjs'
import { MAX_NOTES, MAX_NOTE_CHARS, MAX_TASK_CHARS } from './task-list-state.mjs'
import { getDb } from '../memory/db.mjs'

// read_source on an attachment reads a file the user attached, so its row names that file
// ("Read 1 file") instead of "Reopened an earlier source". The name is for display only.
function attachmentFileName(sourceId) {
  const match = /^attachment:(att_[A-Za-z0-9_-]+)$/.exec(String(sourceId ?? '').trim())
  if (!match) return ''
  try {
    return String(getDb().prepare('SELECT file_name FROM chat_attachments WHERE id=?').get(match[1])?.file_name || '').trim()
  } catch {
    return ''
  }
}

export function trimText(value, max = 4000) {
  const text = String(value ?? '')
  if (text.length <= max) return text
  return `${text.slice(0, max)}... [truncated]`
}

function patchTargetMetadata(toolInput = {}) {
  const parsed = extractPatchTargetOperations(typeof toolInput.patch === 'string' ? toolInput.patch : '')
  const operationKey = (entry) => entry.operation === 'move'
    ? `${entry.operation}:${entry.from}:${entry.to}`
    : `${entry.operation}:${entry.path}`
  const operations = [...new Map(parsed.map((entry) => [operationKey(entry), entry])).values()]
  const paths = [...new Set(operations.flatMap((entry) => entry.operation === 'move' ? [entry.from, entry.to] : [entry.path]))]
  const targetPaths = paths.slice(0, 30)
  const retainedPaths = new Set(targetPaths)
  const targetOperations = operations.filter((entry) => entry.operation === 'move'
    ? retainedPaths.has(entry.from) && retainedPaths.has(entry.to)
    : retainedPaths.has(entry.path)).slice(0, 30)
  return {
    targetPaths,
    targetOperations,
    targetPathsTruncated: paths.length > targetPaths.length || targetOperations.length < operations.length,
  }
}

export function toToolEventInput(toolName, toolInput = {}, projectFolder = '') {
  if (!toolInput || typeof toolInput !== 'object') return {}

  if (toolName === 'fetch_page') return { url: String(toolInput.url ?? '').trim() }
  if (toolName === 'apply_patch' || toolName === 'workspace_apply_patch') {
    return patchTargetMetadata(toolInput)
  }
  if (toolName === 'plan_direction_update') return {
    draft_recommended_plan: toolInput.draft_recommended_plan === true,
    recommended_plan_profile: trimText(String(toolInput.recommended_plan_profile ?? ''), 80),
    recommendation_rationale: trimText(String(toolInput.recommendation_rationale ?? ''), 180),
    recommendation_rationale_chars: Array.from(String(toolInput.recommendation_rationale ?? '')).length,
    question_count: Array.isArray(toolInput.questions) ? toolInput.questions.length : 0,
    ...(toolInput.expected_revision != null ? { expected_revision: toolInput.expected_revision } : {}),
  }
  // The list is capped (task-list-state.mjs), so the stored row keeps it whole.
  if (toolName === 'task_list_write') return {
    ...(Array.isArray(toolInput.tasks) ? { tasks: toolInput.tasks.slice(0, 40).map((task) => ({
      content: trimText(String(task?.content ?? ''), MAX_TASK_CHARS),
      status: String(task?.status ?? '').trim().slice(0, 20),
    })) } : {}),
    ...(Array.isArray(toolInput.step_statuses) ? { step_statuses: toolInput.step_statuses.slice(0, 40).map((entry) => ({
      step: Number.isSafeInteger(entry?.step) ? entry.step : null,
      status: String(entry?.status ?? '').trim().slice(0, 20),
    })) } : {}),
    ...(Array.isArray(toolInput.add_notes) ? { add_notes: toolInput.add_notes.slice(0, MAX_NOTES).map((note) => trimText(String(note ?? ''), MAX_NOTE_CHARS)) } : {}),
    ...(Array.isArray(toolInput.remove_notes) ? { remove_notes: toolInput.remove_notes.slice(0, MAX_NOTES).map((note) => trimText(String(note ?? ''), MAX_NOTE_CHARS)) } : {}),
  }
  if (toolName === 'stop_background_command') {
    const job_id = String(toolInput.job_id ?? '').trim()
    return { job_id, ...getBackgroundCommandDisplay(job_id, projectFolder) }
  }

  if (toolName === 'rename_file') return {
    old_path: String(toolInput.old_path ?? '').trim(),
    new_path: String(toolInput.new_path ?? '').trim(),
  }

  if (toolName === 'run_command') {
    return {
      command: String(toolInput.command ?? '').trim(),
      cwd: String(toolInput.cwd ?? '.').trim() || '.',
      shell: String(toolInput.shell ?? 'auto').trim() || 'auto',
      timeout_ms: Number(toolInput.timeout_ms ?? DEFAULT_COMMAND_TIMEOUT_MS) || DEFAULT_COMMAND_TIMEOUT_MS,
      background: !!(toolInput.background || toolInput.wake_on_exit),
      ...(toolInput.wake_on_exit ? { wake_on_exit: true } : {}),
      // The model's reason titles the command's row in the chat and the Commands panel.
      ...(String(toolInput.reason ?? '').trim() ? { reason: trimText(String(toolInput.reason).trim(), 200) } : {}),
    }
  }

  if (toolName === 'write_file') {
    return {
      path: String(toolInput.path ?? '').trim(),
      contentBytes: Buffer.byteLength(String(toolInput.content ?? ''), 'utf8'),
    }
  }
  if (toolName === 'save_attachment') {
    return { path: String(toolInput.path ?? '').trim(), attachment_id: String(toolInput.attachment_id ?? '').trim() }
  }

  if (toolName === 'apply_artifact_revision') {
    return {
      revision_id: String(toolInput.revision_id ?? '').trim(),
      reason: trimText(String(toolInput.reason ?? '').trim(), 240),
    }
  }

  if (toolName === 'list_directory') {
    return { path: String(toolInput.path ?? '').trim() || '.' }
  }

  if (toolName === 'read_file') {
    return {
      path: String(toolInput.path ?? '').trim() || '.',
      ...(toolInput.start_line != null ? { start_line: Number(toolInput.start_line) } : {}),
      ...(toolInput.end_line != null ? { end_line: Number(toolInput.end_line) } : {}),
      ...(toolInput.start_column != null ? { start_column: Number(toolInput.start_column) } : {}),
      ...(toolInput.symbol ? { symbol: String(toolInput.symbol).trim() } : {}),
      ...(toolInput.anchor_line != null ? { anchor_line: Number(toolInput.anchor_line) } : {}),
    }
  }

  if (toolName === 'file_outline') {
    return {
      path: String(toolInput.path ?? '').trim(),
      ...(toolInput.exported_only === true ? { exported_only: true } : {}),
      ...(toolInput.symbol ? { symbol: String(toolInput.symbol).trim() } : {}),
    }
  }

  if (toolName === 'search_code') {
    return {
      query: String(toolInput.query ?? '').trim(),
      path: String(toolInput.path ?? '.').trim() || '.',
      ...(Array.isArray(toolInput.file_extensions) && toolInput.file_extensions.length > 0
        ? { file_extensions: toolInput.file_extensions }
        : {}),
      ...(toolInput.glob ? { glob: String(toolInput.glob).trim() } : {}),
      ...(toolInput.output_mode && toolInput.output_mode !== 'content' ? { output_mode: String(toolInput.output_mode).trim() } : {}),
      ...(Number(toolInput.context_lines) > 0 ? { context_lines: Number(toolInput.context_lines) } : {}),
    }
  }

  if (toolName === 'edit_file') {
    return {
      path: String(toolInput.path ?? '').trim(),
      old_text_preview: trimText(String(toolInput.old_text ?? ''), 200),
      new_text_preview: trimText(String(toolInput.new_text ?? ''), 200),
    }
  }

  if (toolName === 'create_directory' || toolName === 'delete_file') {
    return { path: String(toolInput.path ?? '').trim() }
  }

  if (toolName === 'search_conversation') {
    return { query_preview: trimText(String(toolInput.query ?? ''), 160) }
  }

  if (toolName === 'read_tool_result' || toolName === 'read_source') {
    const attachmentName = toolName === 'read_source' ? attachmentFileName(toolInput.source_id) : ''
    return {
      ...Object.fromEntries(['source_id', 'result_id', 'handle'].filter(key => toolInput[key])
        .map(key => [key, String(toolInput[key]).trim()])),
      ...(attachmentName ? { attachment_name: attachmentName } : {}),
      ...Object.fromEntries(['offset', 'max_chars'].filter(key => Number.isSafeInteger(toolInput[key]))
        .map(key => [key, toolInput[key]])),
      ...(toolInput.query ? { query_preview: trimText(String(toolInput.query), 160) } : {}),
    }
  }

  if (toolName === 'grep_file') {
    return {
      path: String(toolInput.path ?? '').trim(),
      pattern: String(toolInput.pattern ?? '').trim(),
      context_lines: Number(toolInput.context_lines || 0),
    }
  }

  if (toolName === 'rollback_file') {
    return {
      path: String(toolInput.path ?? '').trim(),
      ...(toolInput.revision_id ? { revision_id: String(toolInput.revision_id).trim() } : {}),
    }
  }

  if (toolName === 'find_files') {
    return {
      pattern: String(toolInput.pattern ?? '').trim(),
      path: String(toolInput.path ?? '.').trim() || '.',
      type: String(toolInput.type ?? 'file').trim(),
    }
  }

  if (toolName === 'git_status') {
    return {
      path: String(toolInput.path ?? '.').trim() || '.',
      short: toolInput.short !== false,
      show_untracked: toolInput.show_untracked !== false,
    }
  }

  if (toolName === 'git_diff') {
    return {
      path: String(toolInput.path ?? '.').trim() || '.',
      staged: !!toolInput.staged,
      context_lines: Number(toolInput.context_lines ?? 3) || 3,
    }
  }

  if (toolName === 'git_log') {
    return {
      path: String(toolInput.path ?? '.').trim() || '.',
      max_count: Number(toolInput.max_count ?? 20) || 20,
    }
  }

  if (toolName === 'git_commit') {
    const rawPaths = Array.isArray(toolInput.paths) ? toolInput.paths : []
    return {
      message_preview: trimText(String(toolInput.message ?? '').trim(), 200),
      add_all: !!toolInput.add_all,
      paths: rawPaths.map((p) => String(p ?? '').trim()).filter(Boolean).slice(0, 30),
    }
  }

  if (toolName === 'git_checkout_file') {
    return {
      path: String(toolInput.path ?? '').trim(),
      ref: String(toolInput.ref ?? 'HEAD').trim() || 'HEAD',
    }
  }

  if (toolName === 'browser_action') {
    return {
      action: String(toolInput.action ?? '').trim().toLowerCase(),
      ...(toolInput.url ? { url: String(toolInput.url).trim() } : {}),
      ...(toolInput.path ? { path: String(toolInput.path).trim() } : {}),
      ...(Number.isSafeInteger(toolInput.tab) ? { tab: toolInput.tab } : {}),
      ...(Number.isSafeInteger(toolInput.element_index) ? { element_index: toolInput.element_index } : {}),
      ...(toolInput.query ? { query_preview: trimText(String(toolInput.query), 160) } : {}),
      ...Object.fromEntries(['mode', 'level', 'type', 'preset'].filter(key => toolInput[key])
        .map(key => [key, String(toolInput[key]).trim().toLowerCase()])),
      ...Object.fromEntries(['limit', 'status', 'width', 'height'].filter(key => Number.isSafeInteger(toolInput[key]))
        .map(key => [key, toolInput[key]])),
      ...(typeof toolInput.include_hidden === 'boolean' ? { include_hidden: toolInput.include_hidden } : {}),
      ...(toolInput.selector ? { selector: String(toolInput.selector).trim() } : {}),
      ...(toolInput.text != null ? { text_preview: trimText(String(toolInput.text ?? ''), 160) } : {}),
      ...(Array.isArray(toolInput.fields) ? { fields: toolInput.fields.slice(0, 50).map((field) => ({
        ...(field?.selector ? { selector: trimText(String(field.selector), 120) } : { x: Number(field?.x) || 0, y: Number(field?.y) || 0 }),
        ...(typeof field?.text === 'string' ? { text_preview: trimText(field.text, 160) } : {}),
      })) } : {}),
      ...(toolInput.code != null ? { code_preview: trimText(String(toolInput.code ?? ''), 160) } : {}),
      ...(toolInput.direction ? { direction: String(toolInput.direction).trim().toLowerCase() } : {}),
      ...(toolInput.amount != null ? { amount: Number(toolInput.amount || 0) || 0 } : {}),
      ...(toolInput.value != null ? { value: String(toolInput.value ?? '').trim() } : {}),
      ...(toolInput.label != null ? { label: String(toolInput.label ?? '').trim() } : {}),
      ...(toolInput.timeout_ms != null ? { timeout_ms: Number(toolInput.timeout_ms || 0) || 0 } : {}),
      ...(typeof toolInput.headless === 'boolean' ? { headless: toolInput.headless } : {}),
    }
  }

  if (toolName === 'question_user') {
    const options = Array.isArray(toolInput.options)
      ? toolInput.options
        .map((option) => {
          if (typeof option === 'string') {
            const label = trimText(option.trim(), 240)
            return label ? { label } : null
          }
          if (!option || typeof option !== 'object') return null
          const label = trimText(String(option.label ?? '').trim(), 240)
          if (!label) return null
          return {
            ...(option.id ? { id: String(option.id).trim() } : {}),
            label,
            description: trimText(String(option.description ?? '').trim(), 500),
            recommended: option.recommended === true,
          }
        })
        .filter(Boolean)
        .slice(0, 12)
      : []
    return {
      header: trimText(String(toolInput.header ?? '').trim(), 240),
      question: trimText(String(toolInput.question ?? '').trim(), 4000),
      options,
    }
  }

  if (toolName === 'terminal_session_open') {
    return {
      cwd: String(toolInput.cwd ?? toolInput.workdir ?? '.').trim() || '.',
      shell: String(toolInput.shell ?? 'default').trim() || 'default',
      cols: Number(toolInput.cols ?? 80) || 80,
      rows: Number(toolInput.rows ?? 24) || 24,
    }
  }

  if (toolName === 'terminal_session_read_snapshot') {
    return {
      sessionId: String(toolInput.sessionId ?? '').trim(),
      sinceSequence: Number(toolInput.sinceSequence ?? 0) || 0,
      ...(toolInput.maxChars != null ? { maxChars: Number(toolInput.maxChars ?? 0) || 0 } : {}),
      ...(toolInput.mode ? { mode: String(toolInput.mode ?? '').trim().toLowerCase() } : {}),
    }
  }

  if (toolName === 'terminal_session_list') {
    return toolInput.maxSessions != null ? { maxSessions: Number(toolInput.maxSessions) || 0 } : {}
  }

  if (toolName === 'terminal_session_wait_for_output') {
    return {
      sessionId: String(toolInput.sessionId ?? '').trim(),
      ...(toolInput.pattern ? { pattern: trimText(String(toolInput.pattern), 120) } : {}),
      ...(toolInput.text ? { text: trimText(String(toolInput.text), 120) } : {}),
      ...(toolInput.sinceSequence != null ? { sinceSequence: Number(toolInput.sinceSequence) || 0 } : {}),
      ...(toolInput.timeoutMs != null ? { timeoutMs: Number(toolInput.timeoutMs) || 0 } : {}),
    }
  }

  if (toolName === 'terminal_session_attach') {
    return {
      sessionId: String(toolInput.sessionId ?? '').trim(),
      sinceSequence: Number(toolInput.sinceSequence ?? 0) || 0,
    }
  }

  if (toolName === 'terminal_session_write') {
    const data = String(toolInput.data ?? '')
    const submitted = toolInput.submit === true || /[\r\n]/.test(data)
    // Literal input can be a prompt answer or a secret, so only a submitted
    // command keeps its text in the stored event.
    return {
      sessionId: String(toolInput.sessionId ?? '').trim(),
      ...(submitted ? { data_preview: trimText(data, 200), submit: true } : {}),
      dataBytes: Buffer.byteLength(data, 'utf8'),
    }
  }

  if (toolName === 'terminal_session_resize') {
    return {
      sessionId: String(toolInput.sessionId ?? '').trim(),
      cols: Number(toolInput.cols ?? 0) || 0,
      rows: Number(toolInput.rows ?? 0) || 0,
    }
  }

  if (toolName === 'terminal_session_signal' || toolName === 'terminal_session_close') {
    return {
      sessionId: String(toolInput.sessionId ?? '').trim(),
      ...(toolInput.signal ? { signal: String(toolInput.signal).trim() } : {}),
    }
  }

  if (toolName === 'wait_agents') {
    const agentIds = Array.isArray(toolInput.agent_ids)
      ? toolInput.agent_ids.map((id) => String(id ?? '').trim()).filter(Boolean).slice(0, 20)
      : []
    return {
      ...(agentIds.length > 0 ? { agent_ids: agentIds } : {}),
      ...(toolInput.mode ? { mode: String(toolInput.mode).trim().toLowerCase() } : {}),
      ...(Number.isFinite(Number(toolInput.wait_seconds)) ? { wait_seconds: Math.round(Number(toolInput.wait_seconds)) } : {}),
    }
  }

  if (toolName === 'send_message') {
    return {
      agent_id: String(toolInput.agent_id ?? '').trim(),
      ...(toolInput.message != null ? { message_preview: trimText(String(toolInput.message ?? '').trim(), 240) } : {}),
    }
  }

  if (toolName === 'interrupt_agent') {
    return {
      agent_id: String(toolInput.agent_id ?? '').trim(),
      ...(toolInput.reason ? { reason: trimText(String(toolInput.reason).trim(), 200) } : {}),
    }
  }

  return {}
}

export function asTokenCount(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

export function extractRunCommandMeta(resultText, toolInput = {}, isError = false) {
  const text = String(resultText ?? '')
  const stdoutMatch = text.match(/stdout:\n([\s\S]*?)(?:\n\nstderr:|\n\n(?:Shell )?Hints:|$)/i)
  const stderrMatch = text.match(/stderr:\n([\s\S]*?)(?:\n\nstdout:|\n\n(?:Shell )?Hints:|$)/i)
  const hintsMatch = text.match(/\n\nHints:\n([\s\S]*)$/i)
  const stdoutPreview = keepOutputEnds(stdoutMatch?.[1] ?? '')
  const stderrPreview = keepOutputEnds(stderrMatch?.[1] ?? '')
  const hintFlags = hintsMatch
    ? hintsMatch[1]
      .split('\n')
      .map((line) => line.replace(/^-\s*/, '').trim())
      .filter(Boolean)
      .slice(0, 12)
    : []
  // Completed nonzero exits are normal tool results and name their exit code.
  // A background start has not exited yet.
  const isBackground = !!(toolInput.background || toolInput.wake_on_exit)
  const exitCode = namedCommandExitCode(text) ?? (!isError && !isBackground ? 0 : null)

  return {
    command: String(toolInput.command ?? '').trim(),
    shell: String(toolInput.shell ?? 'auto').trim() || 'auto',
    cwd: String(toolInput.cwd ?? '.').trim() || '.',
    background: isBackground,
    status: isError ? 'error' : 'success',
    exitCode,
    stdoutPreview,
    stderrPreview,
    hintFlags,
  }
}
