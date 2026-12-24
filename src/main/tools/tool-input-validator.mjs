// Ajv loads with the first validation, not at startup (utils/lazy-require.mjs).
import { lazyRequire } from '../utils/lazy-require.mjs'
const loadAjv = lazyRequire('ajv')
import { browserActionInputError } from './browser-element-approval.mjs'
import { topologyAllowanceError } from '../../common/agents/agent-delegation-topology.mjs'
import { createTerminalOutputMatcher } from './terminal-session-output-text.mjs'

import { BASE_TOOLS } from './tool-definitions-base.mjs'
import { TERMINAL_SESSION_TOOLS } from './tool-definitions-terminal.mjs'

const TOOL_DEFINITION_BY_NAME = new Map(
  [...BASE_TOOLS, ...TERMINAL_SESSION_TOOLS]
    .map((definition) => [String(definition?.name || '').trim(), definition])
    .filter(([toolName]) => toolName),
)

let ajvInstance = null
const ajv = () => (ajvInstance ??= new (loadAjv().default)({ allErrors: true, strict: false }))
const validatorByToolName = new Map()

// Page-size fields mean "up to N", so a value outside the range is clamped to it instead of
// rejected. The limit is the same; a model that cannot see it (the account route drops schema
// limits) still gets its page instead of a failed round.
const CLAMPED_FIELDS_BY_TOOL = new Map(Object.entries({
  read_tool_result: ['max_chars'],
  read_source: ['max_chars'],
  list_directory: ['depth', 'limit'],
  search_code: ['limit', 'context_lines'],
  grep_file: ['context_lines'],
  find_files: ['limit'],
  git_diff: ['context_lines'],
  git_log: ['max_count'],
  browser_action: ['limit', 'timeout_ms'],
  terminal_session_list: ['maxSessions'],
  terminal_session_read_snapshot: ['maxChars'],
  terminal_session_wait_for_output: ['maxChars'],
  list_background_commands: ['wait_seconds'],
  wait_agents: ['wait_seconds'],
}))

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function clampPageSizeFields(toolName, schema, value) {
  const fields = CLAMPED_FIELDS_BY_TOOL.get(toolName)
  if (!fields || !isPlainObject(value)) return value
  const clamped = { ...value }
  for (const field of fields) {
    const fieldSchema = schema?.properties?.[field]
    const entry = clamped[field]
    if (!fieldSchema || typeof entry !== 'number' || !Number.isFinite(entry)) continue
    // A fraction for an integer field is rejected whatever its size, so the model learns the type.
    if ([].concat(fieldSchema.type).includes('integer') && !Number.isInteger(entry)) continue
    clamped[field] = Math.min(fieldSchema.maximum ?? Infinity, Math.max(fieldSchema.minimum ?? -Infinity, entry))
  }
  return clamped
}

function readAtInstancePath(schema, value, instancePath = '') {
  let fieldSchema = schema
  let fieldValue = value
  for (const part of String(instancePath || '').split('/').filter(Boolean)) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~')
    fieldSchema = Array.isArray(fieldValue) ? fieldSchema?.items : fieldSchema?.properties?.[key]
    fieldValue = fieldValue?.[key]
  }
  return { fieldSchema, fieldValue }
}

function describeReceived(value) {
  const text = JSON.stringify(value) ?? String(value)
  return text.length > 80 ? `${text.slice(0, 77)}...` : text
}

// "must be from 1 to 12; got 100" lets the model retry with a valid value.
function formatRangeOrTypeIssue(issue = {}, location = 'input', context = null) {
  if (!context) return ''
  const { fieldSchema, fieldValue } = readAtInstancePath(context.schema, context.value, issue.instancePath)
  if (fieldValue === undefined) return ''
  // The model cannot count its own text, so a length issue states the length it sent.
  if ((issue.keyword === 'maxLength' || issue.keyword === 'minLength') && typeof fieldValue === 'string') {
    const length = Array.from(fieldValue).length
    return issue.keyword === 'maxLength'
      ? `${location} is ${length} characters; the limit is ${fieldSchema?.maxLength}. Shorten it to ${fieldSchema?.maxLength} characters or fewer`
      : `${location} is ${length} characters; it needs at least ${fieldSchema?.minLength}`
  }
  const received = `; got ${describeReceived(fieldValue)}`
  if (issue.keyword === 'type') return `${location} ${String(issue.message || 'has the wrong type').trim()}${received}`
  if (!['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum'].includes(issue.keyword)) return ''
  const min = fieldSchema?.minimum
  const max = fieldSchema?.maximum
  if (Number.isFinite(min) && Number.isFinite(max)) return `${location} must be from ${min} to ${max}${received}`
  return `${location} ${String(issue.message || 'is out of range').trim()}${received}`
}

function normalizeOptionalNulls(schema, value) {
  if (!schema || typeof schema !== 'object') return value

  if (Array.isArray(value)) {
    const itemSchema = Array.isArray(schema.items) ? null : schema.items
    return itemSchema
      ? value.map((entry) => normalizeOptionalNulls(itemSchema, entry))
      : value
  }

  if (!isPlainObject(value) || !isPlainObject(schema.properties)) return value

  const required = new Set(Array.isArray(schema.required) ? schema.required : [])
  const normalized = {}
  for (const [key, entry] of Object.entries(value)) {
    const propertySchema = schema.properties[key]
    if (propertySchema && !required.has(key)) {
      if (entry === null) continue
      // Preserve literal text (including empty input and "null"). Omit only
      // sentinel values that this optional field cannot meaningfully accept.
      const types = Array.isArray(propertySchema.type) ? propertySchema.type : [propertySchema.type]
      if ((entry === '' || entry === 'null')
        && (Array.isArray(propertySchema.enum) ? !propertySchema.enum.includes(entry) : !types.includes('string'))) continue
      // An empty optional list means none, even where a given list must name at least one entry.
      if (Array.isArray(entry) && entry.length === 0 && Number(propertySchema.minItems) >= 1) continue
    }
    normalized[key] = normalizeOptionalNulls(propertySchema, entry)
  }
  return normalized
}

function closeObjectSchemas(schema) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema
  const next = { ...schema }
  if (isPlainObject(next.properties)) {
    next.properties = Object.fromEntries(
      Object.entries(next.properties).map(([key, propertySchema]) => [
        key,
        closeObjectSchemas(propertySchema),
      ]),
    )
    if (!Object.prototype.hasOwnProperty.call(next, 'additionalProperties')) {
      next.additionalProperties = false
    }
  }
  if (next.items) {
    next.items = Array.isArray(next.items)
      ? next.items.map((itemSchema) => closeObjectSchemas(itemSchema))
      : closeObjectSchemas(next.items)
  }
  for (const keyword of ['allOf', 'anyOf', 'oneOf']) {
    if (Array.isArray(next[keyword])) {
      next[keyword] = next[keyword].map((branch) => closeObjectSchemas(branch))
    }
  }
  if (next.not) next.not = closeObjectSchemas(next.not)
  return next
}

// Fields missing from every branch of one alternative ("give context or paths"), so the
// message names each choice instead of only the first branch's field.
function missingAlternativeFields(issue = {}, issues = []) {
  if (issue.keyword !== 'required') return []
  const belongsTo = (entry, alternative) => entry?.instancePath === alternative.instancePath
    && String(entry?.schemaPath || '').startsWith(`${alternative.schemaPath}/`)
  const alternative = issues.find((entry) => (entry?.keyword === 'anyOf' || entry?.keyword === 'oneOf')
    && belongsTo(issue, entry))
  if (!alternative) return []
  return [...new Set(issues
    .filter((entry) => entry?.keyword === 'required' && belongsTo(entry, alternative))
    .map((entry) => String(entry.params?.missingProperty || '').trim())
    .filter(Boolean))]
}

// A misplaced field is still rejected. Point only to a schema ancestor that
// declares it, never another task or an inferred destination from the text.
function ancestorPropertyHint(issue, context) {
  const property = issue.params?.additionalProperty
  if (!property || !context?.schema) return ''
  const parts = String(issue.instancePath || '').split('/').filter(Boolean)
  const names = parts.map(part => part.replace(/~1/g, '/').replace(/~0/g, '~'))
  for (let length = parts.length - 1; length >= 0; length -= 1) {
    const ancestorPath = length ? `/${parts.slice(0, length).join('/')}` : ''
    const { fieldSchema } = readAtInstancePath(context.schema, context.value, ancestorPath)
    if (!fieldSchema?.properties || !Object.hasOwn(fieldSchema.properties, property)) continue
    const destination = [context.toolName, ...names.slice(0, length), property].filter(Boolean).join('.')
    return `; ${property} belongs at ${destination}, next to ${names[length]}, not at ${names.join('.')}`
  }
  return ''
}

function formatValidationIssue(issue = {}, issues = [], context = null) {
  const path = String(issue.instancePath || '')
    .split('/')
    .filter(Boolean)
    .join('.')
  const alternatives = missingAlternativeFields(issue, issues)
  if (alternatives.length > 1) {
    return `${path || 'input'} needs ${alternatives.slice(0, -1).join(', ')} or ${alternatives.at(-1)}`
  }
  if (issue.keyword === 'required') {
    const missingProperty = String(issue.params?.missingProperty || '').trim()
    return `${path ? `${path}.` : ''}${missingProperty || 'value'} is required`
  }
  const location = path || 'input'
  if (issue.keyword === 'enum') return `${location} must be one of the allowed values. Allowed values: ${issue.params?.allowedValues?.map((entry) => JSON.stringify(entry)).join(', ')}`
  if (issue.keyword === 'additionalProperties') return `${location} must NOT have additional properties (${issue.params?.additionalProperty || 'unknown field'})${ancestorPropertyHint(issue, context)}`
  if (issue.keyword === 'anyOf') return `${location} does not satisfy a required alternative`
  return formatRangeOrTypeIssue(issue, location, context) || `${location} ${String(issue.message || 'is invalid').trim()}`
}

function getValidator(toolName) {
  const normalizedName = String(toolName || '').trim()
  if (!normalizedName) return null
  if (validatorByToolName.has(normalizedName)) return validatorByToolName.get(normalizedName)
  const schema = TOOL_DEFINITION_BY_NAME.get(normalizedName)?.parameters
  if (!schema) {
    validatorByToolName.set(normalizedName, null)
    return null
  }
  const validator = ajv().compile(closeObjectSchemas(schema))
  validatorByToolName.set(normalizedName, validator)
  return validator
}

export class ToolInputValidationError extends Error {
  constructor(toolName, issues = [], context = null) {
    const firstIssue = formatValidationIssue(issues[0], Array.isArray(issues) ? issues : [], { ...context, toolName })
    super(`Invalid input for ${String(toolName || 'tool')}: ${firstIssue}.`)
    this.name = 'ToolInputValidationError'
    this.code = 'invalid_tool_input'
    this.toolName = String(toolName || '').trim()
    this.issues = Array.isArray(issues) ? issues.map((issue) => ({ ...issue })) : []
  }
}

// workdir is an older name for cwd that the schemas no longer list: a call that uses it still
// runs with it as cwd, and one that gives both with different values is refused, not guessed.
const CWD_ALIAS_TOOLS = new Set(['run_command', 'terminal_session_open'])

function foldCwdAlias(toolName, input) {
  if (!CWD_ALIAS_TOOLS.has(toolName) || !input || typeof input !== 'object' || input.workdir == null) return { input }
  const { workdir, ...rest } = input
  const folder = (value) => String(value).trim().replace(/[\\/]+$/, '') || '.'
  if (rest.cwd != null && folder(rest.cwd) !== folder(workdir)) {
    return { input, error: `cwd ${JSON.stringify(String(rest.cwd))} and workdir ${JSON.stringify(String(workdir))} disagree; give cwd only` }
  }
  return { input: { ...rest, cwd: rest.cwd ?? workdir } }
}

// The runtime's own matcher, so a wait that it would refuse is refused before it is sent.
function terminalWaitMatcherError(value) {
  try {
    createTerminalOutputMatcher(value)
    return ''
  } catch (error) {
    if (error?.code === 'terminal_session_wait_pattern_invalid') {
      return `${String(error.message).replace(/\.$/, '')}; use JavaScript RegExp source without /.../ delimiters or inline flags such as (?i), or wait for literal text, e.g. {"text":"Ready"}`
    }
    return String(error?.message || error).replace(/\.$/, '')
  }
}

export function validateToolInput(toolName, input) {
  const normalizedName = String(toolName || '').trim()
  const definition = TOOL_DEFINITION_BY_NAME.get(normalizedName)
  const validator = getValidator(normalizedName)
  const folded = foldCwdAlias(normalizedName, input)
  if (folded.error) return { success: false, error: new ToolInputValidationError(normalizedName,
    [{ keyword: 'cwd_alias', message: folded.error }]) }
  const value = definition
    ? clampPageSizeFields(normalizedName, definition.parameters, normalizeOptionalNulls(definition.parameters, folded.input ?? {}))
    : (folded.input ?? {})
  if (!validator || validator(value) === true) {
    const browserInputError = normalizedName === 'browser_action' ? browserActionInputError(value) : ''
    if (browserInputError) return { success: false, error: new ToolInputValidationError(normalizedName,
      [{ keyword: 'browser_action_input', message: browserInputError }]) }
    const matcherError = normalizedName === 'terminal_session_wait_for_output' ? terminalWaitMatcherError(value) : ''
    if (matcherError) return { success: false, error: new ToolInputValidationError(normalizedName,
      [{ keyword: 'output_matcher', message: matcherError }]) }
    const topologyError = normalizedName === 'delegate_tasks' ? topologyAllowanceError(value) : ''
    if (topologyError) return { success: false, error: new ToolInputValidationError(normalizedName,
      [{ keyword: 'topology', message: topologyError }]) }
    return { success: true, value }
  }
  return {
    success: false,
    error: new ToolInputValidationError(normalizedName, validator.errors || [], { schema: definition?.parameters, value }),
  }
}

export function assertValidToolInput(toolName, input) {
  const result = validateToolInput(toolName, input)
  if (!result.success) throw result.error
  return result.value
}

export const __testToolInputValidator = Object.freeze({
  CLAMPED_FIELDS_BY_TOOL,
  closeObjectSchemas,
  normalizeOptionalNulls,
})
