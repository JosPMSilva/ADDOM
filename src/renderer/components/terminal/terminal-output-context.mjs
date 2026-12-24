export const TERMINAL_CHAT_OUTPUT_MAX_CHARS = 12_000
export const TERMINAL_ERROR_OUTPUT_MAX_CHARS = 8_000
export const TERMINAL_SUMMARY_OUTPUT_MAX_CHARS = 16_000

const ANSI_PATTERN = new RegExp(
  String.raw`(?:\u001b\]|\u009d)[\s\S]*?(?:\u0007|\u001b\\|\u009c)|\u001b[PX^_][\s\S]*?\u001b\\|(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|\u001b[ -/]*[0-~]`,
  'g',
)

function asTrimmedString(value = '') {
  return String(value || '').trim()
}

function normalizeTerminalText(value = '') {
  return String(value || '')
    .replace(ANSI_PATTERN, '')
    .replace(new RegExp(String.raw`[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]`, 'g'), '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

export function boundTerminalOutputText(value = '', maxChars = TERMINAL_CHAT_OUTPUT_MAX_CHARS) {
  const text = normalizeTerminalText(value)
  const limit = Math.max(1, Number(maxChars || TERMINAL_CHAT_OUTPUT_MAX_CHARS) || TERMINAL_CHAT_OUTPUT_MAX_CHARS)
  if (text.length <= limit) {
    return {
      text,
      truncated: false,
      maxChars: limit,
      originalCharCount: text.length,
    }
  }
  const tail = text.slice(text.length - limit)
  // Starts at a whole line, unless one long line is all there is.
  const cutMidLine = text[text.length - limit - 1] !== '\n'
  const nextLine = tail.indexOf('\n') + 1
  return {
    text: cutMidLine && nextLine > 0 ? tail.slice(nextLine) : tail,
    truncated: true,
    maxChars: limit,
    originalCharCount: text.length,
  }
}

export function extractTerminalOutputContext({
  mode = 'selected_or_visible',
  selectedText = '',
  visibleText = '',
  fullScrollbackText = '',
  rawOutput = '',
  maxChars = TERMINAL_CHAT_OUTPUT_MAX_CHARS,
} = {}) {
  const normalizedMode = asTrimmedString(mode).toLowerCase() || 'selected_or_visible'
  const candidates = {
    selection: selectedText,
    visible: visibleText,
    // The raw stream also holds every progress line drawn over since; the screen comes first.
    recent_tail: fullScrollbackText || rawOutput || visibleText,
    full_bounded: fullScrollbackText || rawOutput || visibleText,
    selected_or_visible: selectedText || visibleText || rawOutput || fullScrollbackText,
  }
  const sourceMode = Object.prototype.hasOwnProperty.call(candidates, normalizedMode)
    ? normalizedMode
    : 'selected_or_visible'
  const bounded = boundTerminalOutputText(candidates[sourceMode], maxChars)
  return {
    ...bounded,
    sourceMode,
  }
}

// Where the output came from, at the head of the terminal chip. Internal session and thread ids stay
// out: no tool reads them, and they buried the user's request in a chip of their own.
function buildTerminalMetadataLines(session = null, output = null) {
  return [
    session?.shell ? `Shell: ${asTrimmedString(session.shell)}` : '',
    session?.cwd ? `Folder: ${asTrimmedString(session.cwd)}` : '',
    output?.truncated ? `Output was trimmed to the last ${output.maxChars} characters.` : '',
  ].filter(Boolean)
}

export function buildTerminalChatDraftInjection({
  action = 'send',
  session = null,
  output = null,
} = {}) {
  const normalizedAction = asTrimmedString(action).toLowerCase() || 'send'
  const outputText = asTrimmedString(output?.text)
  if (!outputText) return null

  // Sending output leaves the request to the user; the other actions write theirs into the input,
  // where it can be read and edited before sending.
  const instruction = normalizedAction === 'explain_error'
    ? 'Explain the last terminal error using this terminal output and the project.'
    : normalizedAction === 'summarize_session'
      ? 'Summarize this terminal session: commands run, important output, errors, and useful next steps.'
      : ''
  const metadata = buildTerminalMetadataLines(session, output).join('\n')

  return {
    mode: 'append',
    source: 'terminal_output',
    ...(instruction ? { draftText: instruction } : {}),
    composerBlocks: [
      { type: 'code', language: 'terminal', code: metadata ? `${metadata}\n\n${outputText}` : outputText },
    ],
    focusComposer: true,
  }
}
