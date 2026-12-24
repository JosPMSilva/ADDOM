// Replies a terminal sends on its own: cursor position and device status reports, device
// attributes, window and mode reports, OSC/DCS answers, and the focus in/out reports a shell
// asks for with ESC[?1004h (the Windows ConPTY does at startup). Keystrokes never look like
// this (SS3 keys are ESC O, not ESC [ O), and a payload that mixes a reply with anything else
// is not a reply.
// eslint-disable-next-line no-control-regex -- terminal replies are escape sequences
const TERMINAL_GENERATED_REPLY_PATTERN = /^(?:\u001b\[[?>]?[\d;]*(?:R|n|c|t|\$y)|\u001b\[[IO]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001bP[\s\S]*?\u001b\\)+$/

export function isTerminalGeneratedReply(data = '') {
  return TERMINAL_GENERATED_REPLY_PATTERN.test(String(data || ''))
}
