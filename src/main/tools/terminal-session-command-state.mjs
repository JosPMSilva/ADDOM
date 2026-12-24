import { asTrimmedString } from './terminal-session-manager-normalizers.mjs'
import { stripTerminalAnsi } from './terminal-session-output-text.mjs'
import { normalizeSurface } from './terminal-session-snapshots.mjs'
import { isTerminalGeneratedReply } from '../../common/terminal/terminal-reply.mjs'

export function resolveSubmitSuffix(session = {}, platform = process.platform) {
  const shellKind = asTrimmedString(session?.shellKind).toLowerCase()
  if (platform === 'win32' && shellKind !== 'bash' && shellKind !== 'sh') return '\r'
  return '\n'
}

// Writes the terminal view's answer to a query in the output (cursor position, device attributes)
// and reports whether the write was one. Such an answer is not typed text: it leaves the command
// the model is typing, the first command and the control state as they were, so approval still
// judges the whole command line. A repeat of the startup answer ADDOM already gave is dropped.
export function writeTerminalReply(session = {}, text = '', { actor = '', submit = false } = {}) {
  if (submit) return false
  if (session.startupQuery?.isDuplicateReply(text)) return true
  if (actor === 'model' || !isTerminalGeneratedReply(text)) return false
  session.terminal.write(text)
  return true
}

export function buildTerminalWritePayload(session = {}, text = '', { submit = false, platform = process.platform } = {}) {
  if (submit !== true || /[\r\n]\s*$/u.test(text)) return { payload: text, submitted: submit === true }
  return { payload: `${text}${resolveSubmitSuffix(session, platform)}`, submitted: true }
}

export function recordFirstSubmittedCommand(session, text, submitted) {
  if (session.firstCommand) return
  const command = `${session.pendingCommandLabel || ''}${text}`
  if (submitted || /[\r\n]/u.test(text)) {
    if (!session.pendingCommandLabelInvalid && !new RegExp(String.raw`[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]`, 'u').test(command)) {
      session.firstCommand = command.split(/[\r\n]/u)[0].trim().slice(0, 240)
    }
    session.pendingCommandLabel = ''
    session.pendingCommandLabelInvalid = false
  } else {
    session.pendingCommandLabelInvalid ||= new RegExp(String.raw`[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]`, 'u').test(command)
    session.pendingCommandLabel = command.slice(0, 240)
  }
}

function looksLikePromptLine(line = '', shellKind = '') {
  const normalizedLine = String(line || '').replace(/\r/g, '').trimEnd()
  if (!normalizedLine) return false
  const normalizedShellKind = asTrimmedString(shellKind).toLowerCase()

  if (normalizedShellKind === 'powershell' && /^PS [^\n]*>\s*$/u.test(normalizedLine)) return true
  if (normalizedShellKind === 'cmd' && /^(?:[A-Za-z]:)?[^<>\n]*>\s*$/u.test(normalizedLine)) return true
  if ((normalizedShellKind === 'bash' || normalizedShellKind === 'sh') && /^[^\n]{0,200}[#$%]\s*$/u.test(normalizedLine)) return true
  return /^(?:PS [^\n]*>|(?:[A-Za-z]:)?[^<>\n]*>|[^\n]{0,200}[#$%])\s*$/u.test(normalizedLine)
}

function terminalTextTailLooksIdle(text = '', shellKind = '') {
  const tailText = stripTerminalAnsi(text)
  if (!tailText) return false
  const lines = tailText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  return looksLikePromptLine(lines[lines.length - 1] || '', shellKind)
}

export function markSessionIdleFromOutputBuffer(session = {}) {
  if (session.commandState !== 'running') return false
  const outputText = (Array.isArray(session.outputBuffer) ? session.outputBuffer : [])
    .map((entry) => String(entry?.data || ''))
    .join('')
  if (!terminalTextTailLooksIdle(outputText, session?.shellKind)) return false
  session.commandState = 'idle'
  return true
}

export function markSessionIdleFromVisibleSnapshot(session = {}) {
  const snapshot = session.visibleSnapshot || {}
  if (
    session.commandState !== 'running'
    || snapshot.available !== true
    || !snapshot.surface
    || snapshot.surface !== normalizeSurface(session.focusedSurface)
    || !terminalTextTailLooksIdle(snapshot.text, session.shellKind)
  ) {
    return false
  }
  session.commandState = 'idle'
  return true
}
