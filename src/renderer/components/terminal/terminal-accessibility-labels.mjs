// xterm's strings cover new instances; its existing textarea also needs the new locale.
export function localizeTerminalAccessibility(TerminalClass, terminal, labels) {
  if (!labels?.inputLabel || !labels?.tooMuchOutput) return
  const strings = TerminalClass.strings
  if (strings.promptLabel !== labels.inputLabel) strings.promptLabel = labels.inputLabel
  if (strings.tooMuchOutput !== labels.tooMuchOutput) strings.tooMuchOutput = labels.tooMuchOutput
  const textarea = terminal.textarea
  if (textarea?.getAttribute?.('aria-label') !== labels.inputLabel) {
    textarea?.setAttribute?.('aria-label', labels.inputLabel)
  }
}
