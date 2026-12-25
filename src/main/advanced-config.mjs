import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parse as parseToml } from 'smol-toml'

import { getUserDataPath } from './platform/electron-app.mjs'
import { observeAdvancedConfigSecurity } from './advanced-config-security-audit.mjs'
import { validateAdvancedConfigTomlObject } from './advanced-config-schema.mjs'

export const ADVANCED_CONFIG_FILE_NAME = 'advanced.toml'
export const ADVANCED_CONFIG_DIAGNOSTICS_FILE_NAME = 'advanced-config-diagnostics.json'

export const DEFAULT_ADVANCED_CONFIG_TOML = `# ADDOM advanced settings
# Uncomment only the keys you need. Invalid files are ignored as a whole.
# Lines with "key = value" are settings; the line above each one says what it does and the allowed range.
# ADDOM reads the file again when it changes. Restart ADDOM if a change does not show.

[runtime]
# Show each step of a running turn (tool calls, commands, agents) live in the chat.
# live_execution_stream_enabled = true
# Keep a task list with notes for each thread. ADDOM shows it to the model on every request, so compaction never loses it, and shows it under the turn.
# task_list_enabled = true

[command_safety.install_sandbox]
# Run package installs (npm, pip and similar) in a sandbox first.
# enabled = false
# The first install pass skips package install scripts.
# ignore_scripts_first_pass = false
# Sandbox to use: "auto", "docker", "wsl" or "none".
# preferred_backend = "auto"
# "strict" refuses the install when the sandbox cannot limit network access; "best_effort" runs it anyway.
# network_enforcement_mode = "strict"
# Package registries the sandbox may reach (host names, up to 50).
# registry_allowlist = []
# Package cache folders shared with the sandbox (up to 20).
# cache_dirs = []

[providers.openai.runtime]
# OpenAI API key route.
# How requests are sent: "responses_auto", "responses_stream" or "responses_websocket_experimental".
# transport_mode = "responses_auto"
# When the WebSocket transport fails, retry over a normal stream.
# websocket_fallback_to_stream = true
# Over WebSocket, send a warm-up request before the first turn of a chat.
# websocket_warmup_enabled = false
# Reasoning summaries in the reply: "auto" or "none".
# reasoning_summary = "auto"
# Answer length: "provider_default", "low", "medium" or "high".
# text_verbosity = "provider_default"
# Processing tier: "auto", "default", "flex" (cheaper, slower) or "priority" (faster, costs more).
# service_tier = "auto"
# Let OpenAI cache repeated prompt prefixes (cheaper input).
# prompt_caching_enabled = true
# How long OpenAI keeps that cache: "in_memory" (short) or "24h".
# prompt_cache_retention = "in_memory"
# Continue from the previous stored response instead of resending the whole chat.
# use_previous_response_id = true
# Continue from a stored OpenAI conversation object.
# use_conversation_state = false
# Largest answer, in tokens; 0 uses the model's default, values under 256 count as 256 (0-2000000).
# default_max_output_tokens_override = 0
# Tool output kept per result and per turn, in characters; 0 uses the model's default (0-2000000).
# tool_result_budget_chars_override = 0
# Check the prompt size before sending and keep it under the model's input limit.
# prompt_preflight_hard_guard_enabled = true
# Run requests in OpenAI background mode on models that support it (uses the stream transport).
# enable_background_mode = false
# How much page text hosted web search adds: "low", "medium" or "high".
# web_search_context_size = "medium"
# Send your time zone with hosted web searches for local results.
# web_search_approximate_location_enabled = false
# Most results returned by hosted file search (1-50).
# file_search_max_num_results = 8
# Image format from hosted image generation: "webp", "png" or "jpeg".
# image_generation_output_format = "webp"
# Image quality: "auto", "low", "medium" or "high".
# image_generation_quality = "medium"

[providers.openai.hosted_tools]
# Tools that run on OpenAI's side. Web search is on by default; with an API key OpenAI bills each search.
# Turn hosted tools on or off.
# enabled = true
# Which ones: "web_search", "file_search", "code_interpreter", "image_generation", "mcp", "shell", "apply_patch".
# enabled_tools = ["web_search"]

[providers.anthropic.runtime]
# Anthropic API key route.
# Largest answer, in tokens; 0 uses the model's default, values under 256 count as 256 (0-2000000).
# default_max_output_tokens_override = 0
# Tool output kept per result and per turn, in characters; 0 uses the model's default (0-2000000).
# tool_result_budget_chars_override = 0
# Check the prompt size before sending and keep it under the model's input limit.
# prompt_preflight_hard_guard_enabled = true

[providers.moonshot.runtime]
# Largest answer, in tokens; 0 uses the model's default, values under 256 count as 256 (0-2000000).
# default_max_output_tokens_override = 0
# Tool output kept per result and per turn, in characters; 0 uses the model's default (0-2000000).
# tool_result_budget_chars_override = 0
# Check the prompt size before sending and keep it under the model's input limit.
# prompt_preflight_hard_guard_enabled = true

[attachment_text_extraction]
# Convert attached documents (PDF, Word and similar) to text locally when a model cannot read the file.
# enabled = false
# Most characters taken from one attachment (500-200000).
# max_chars_per_attachment = 12000
# Most characters taken from all attachments in one message (2000-500000).
# max_chars_per_turn = 60000
# Most attachments converted per message (1-16).
# max_attachments_per_turn = 4
# Time allowed for one conversion, in milliseconds (2000-120000).
# timeout_ms = 20000

[model_catalog.paused_providers]
# Groq, Perplexity and LM Studio are paused: hidden from the provider list, model pickers and agents.
# Their keys and past threads are kept.
# Set to true to show Groq again.
# groq = false
# Set to true to show Perplexity again.
# perplexity = false
# Set to true to show LM Studio again.
# lmstudio = false

[agents]
# Agent delegation: the assistant hands parts of a task to helper agents.
# Run time of one agent run, in milliseconds; 0 means no limit. At the limit the agent returns what it found (0-14400000).
# max_duration_ms = 0
# Allow saving your own multi-step agent pipelines.
# custom_pipelines_enabled = false

[agents.delegation]
# Limits for one delegation (one delegate_tasks call) and each agent in it.
# Model calls per agent turn; 0 means no cap. A cap keeps its last call for conclusions (0-200).
# max_agent_calls = 0
# Longest report one agent may return, in characters (500-500000).
# max_output_chars = 100000
# Loop guard: an agent that repeats the same tool calls this many rounds in a row is stopped (2-50).
# max_identical_tool_rounds = 3
# Loop guard: an agent that keeps reading the same things this many rounds in a row is stopped (2-50).
# max_repeated_exploration_rounds = 8
# Times a stopped agent is told to narrow its scope and go on before it fails (0-10).
# max_loop_recovery_attempts = 1
# Fail an agent whose cloud model sends nothing for this long, in milliseconds (5000-1800000).
# stream_idle_timeout_ms = 1200000
# Same for local models (Ollama, LM Studio) (5000-1800000).
# local_stream_idle_timeout_ms = 1200000
`

let advancedConfigCache = null
let advancedConfigCachePath = ''
let advancedConfigCacheMtimeMs = null
let advancedConfigCacheSize = -1

function cloneJsonSafe(value) {
  return JSON.parse(JSON.stringify(value))
}

function atomicWriteTextFile(targetPath, payload) {
  const safeTargetPath = String(targetPath || '').trim()
  if (!safeTargetPath) return
  const tempPath = `${safeTargetPath}.${crypto.randomBytes(8).toString('hex')}.tmp`
  fs.mkdirSync(path.dirname(safeTargetPath), { recursive: true })
  fs.writeFileSync(tempPath, String(payload ?? ''), 'utf8')
  try {
    fs.renameSync(tempPath, safeTargetPath)
  } catch {
    fs.writeFileSync(safeTargetPath, String(payload ?? ''), 'utf8')
    try { fs.unlinkSync(tempPath) } catch { /* best-effort cleanup */ }
  }
}

function sha256(value = '') {
  return crypto.createHash('sha256').update(String(value ?? '')).digest('hex')
}

export function getAdvancedConfigPaths() {
  const userDataPath = getUserDataPath()
  return {
    userDataPath,
    advancedTomlPath: path.join(userDataPath, ADVANCED_CONFIG_FILE_NAME),
    diagnosticsPath: path.join(userDataPath, ADVANCED_CONFIG_DIAGNOSTICS_FILE_NAME),
  }
}

function createDiagnostics({
  ok = true,
  status = 'missing',
  sourcePath = '',
  diagnosticsPath = '',
  loadedAt = Date.now(),
  mtimeMs = null,
  hash = '',
  overlay = {},
  errors = [],
  warnings = [],
  created = false,
  securityAudit = null,
} = {}) {
  return {
    schemaVersion: 1,
    ok,
    status,
    sourcePath,
    diagnosticsPath,
    loadedAt,
    mtimeMs,
    hash,
    created,
    overlayKeys: collectLeafPaths(overlay),
    errors: Array.isArray(errors) ? errors : [],
    warnings: Array.isArray(warnings) ? warnings : [],
    securityAudit: securityAudit
      ? {
          auditPath: securityAudit.auditPath,
          securityHash: securityAudit.securityHash,
          securityKeys: collectLeafPaths(securityAudit.securityFields),
        }
      : null,
  }
}

function collectLeafPaths(source, prefix = []) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return []
  const out = []
  for (const [key, value] of Object.entries(source)) {
    const next = [...prefix, key]
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      out.push(...collectLeafPaths(value, next))
    } else {
      out.push(next.join('.'))
    }
  }
  return out.sort()
}

function writeDiagnosticsFile(diagnostics) {
  try {
    atomicWriteTextFile(diagnostics.diagnosticsPath, JSON.stringify(diagnostics, null, 2))
  } catch (error) {
    console.warn('[advanced-config] failed to write diagnostics:', error?.message || error)
  }
}

function buildResult({
  overlay = {},
  diagnostics,
  sourcePath = '',
  mtimeMs = null,
  hash = '',
} = {}) {
  return {
    overlay: cloneJsonSafe(overlay),
    diagnostics: cloneJsonSafe(diagnostics),
    sourcePath,
    mtimeMs,
    hash,
  }
}

function ensureDefaultAdvancedConfigFile(advancedTomlPath) {
  if (fs.existsSync(advancedTomlPath)) return false
  atomicWriteTextFile(advancedTomlPath, DEFAULT_ADVANCED_CONFIG_TOML)
  return true
}

function parseAdvancedToml(sourceText, sourcePath) {
  try {
    return { parsed: parseToml(sourceText) || {}, errors: [] }
  } catch (error) {
    return {
      parsed: null,
      errors: [{
        path: '',
        code: 'parse_error',
        message: error?.message ? `Failed to parse ${path.basename(sourcePath)}: ${error.message}` : 'Failed to parse advanced.toml.',
      }],
    }
  }
}

export function reloadAdvancedConfig({ createIfMissing = true } = {}) {
  const paths = getAdvancedConfigPaths()
  const loadedAt = Date.now()
  let created = false

  try {
    fs.mkdirSync(paths.userDataPath, { recursive: true })
    if (!fs.existsSync(paths.advancedTomlPath)) {
      if (!createIfMissing) {
        const diagnostics = createDiagnostics({
          ok: true,
          status: 'missing',
          sourcePath: paths.advancedTomlPath,
          diagnosticsPath: paths.diagnosticsPath,
          loadedAt,
        })
        writeDiagnosticsFile(diagnostics)
        advancedConfigCache = buildResult({ overlay: {}, diagnostics, sourcePath: paths.advancedTomlPath })
        advancedConfigCachePath = paths.advancedTomlPath
        advancedConfigCacheMtimeMs = null
        advancedConfigCacheSize = -1
        return buildResult(advancedConfigCache)
      }
      created = ensureDefaultAdvancedConfigFile(paths.advancedTomlPath)
    }

    const sourceText = fs.readFileSync(paths.advancedTomlPath, 'utf8')
    const stat = fs.statSync(paths.advancedTomlPath)
    const mtimeMs = Number(stat?.mtimeMs || 0) || 0
    const size = Number(stat?.size ?? -1)
    const hash = sha256(sourceText)
    const parsedResult = parseAdvancedToml(sourceText, paths.advancedTomlPath)
    if (parsedResult.errors.length > 0) {
      const diagnostics = createDiagnostics({
        ok: false,
        status: 'invalid',
        sourcePath: paths.advancedTomlPath,
        diagnosticsPath: paths.diagnosticsPath,
        loadedAt,
        mtimeMs,
        hash,
        errors: parsedResult.errors,
        warnings: [{ code: 'overlay_ignored', message: 'advanced.toml was ignored for this run.' }],
        created,
      })
      writeDiagnosticsFile(diagnostics)
      advancedConfigCache = buildResult({ overlay: {}, diagnostics, sourcePath: paths.advancedTomlPath, mtimeMs, hash })
      advancedConfigCachePath = paths.advancedTomlPath
      advancedConfigCacheMtimeMs = mtimeMs
      advancedConfigCacheSize = size
      return buildResult(advancedConfigCache)
    }

    const validation = validateAdvancedConfigTomlObject(parsedResult.parsed)
    const securityAudit = validation.ok
      ? observeAdvancedConfigSecurity(validation.overlay, { valid: true })
      : null
    const diagnostics = createDiagnostics({
      ok: validation.ok,
      status: validation.ok ? (created ? 'created' : 'valid') : 'invalid',
      sourcePath: paths.advancedTomlPath,
      diagnosticsPath: paths.diagnosticsPath,
      loadedAt,
      mtimeMs,
      hash,
      overlay: validation.overlay,
      errors: validation.errors,
      warnings: validation.ok ? [] : [{ code: 'overlay_ignored', message: 'advanced.toml was ignored for this run.' }],
      created,
      securityAudit,
    })
    writeDiagnosticsFile(diagnostics)
    advancedConfigCache = buildResult({
      overlay: validation.ok ? validation.overlay : {},
      diagnostics,
      sourcePath: paths.advancedTomlPath,
      mtimeMs,
      hash,
    })
    advancedConfigCachePath = paths.advancedTomlPath
    advancedConfigCacheMtimeMs = mtimeMs
    advancedConfigCacheSize = size
    return buildResult(advancedConfigCache)
  } catch (error) {
    const diagnostics = createDiagnostics({
      ok: false,
      status: 'error',
      sourcePath: paths.advancedTomlPath,
      diagnosticsPath: paths.diagnosticsPath,
      loadedAt,
      errors: [{
        path: '',
        code: 'io_error',
        message: error?.message || 'Failed to load advanced.toml.',
      }],
      warnings: [{ code: 'overlay_ignored', message: 'advanced.toml was ignored for this run.' }],
      created,
    })
    writeDiagnosticsFile(diagnostics)
    advancedConfigCache = buildResult({ overlay: {}, diagnostics, sourcePath: paths.advancedTomlPath })
    advancedConfigCachePath = paths.advancedTomlPath
    advancedConfigCacheMtimeMs = null
    advancedConfigCacheSize = -1
    return buildResult(advancedConfigCache)
  }
}

export function getAdvancedConfig({ createIfMissing = true } = {}) {
  const paths = getAdvancedConfigPaths()
  if (!fs.existsSync(paths.advancedTomlPath)) return reloadAdvancedConfig({ createIfMissing })
  try {
    const stat = fs.statSync(paths.advancedTomlPath)
    const mtimeMs = Number(stat?.mtimeMs || 0) || 0
    const size = Number(stat?.size ?? -1)
    if (
      advancedConfigCache
      && advancedConfigCachePath === paths.advancedTomlPath
      && advancedConfigCacheMtimeMs === mtimeMs
      && advancedConfigCacheSize === size
    ) {
      // An unchanged modification time and size mean an unchanged file: no read, no hash.
      return buildResult(advancedConfigCache)
    }
  } catch {
    return reloadAdvancedConfig({ createIfMissing })
  }
  return reloadAdvancedConfig({ createIfMissing })
}

export function ensureAdvancedConfigBootstrap() {
  return getAdvancedConfig({ createIfMissing: true }).diagnostics
}
