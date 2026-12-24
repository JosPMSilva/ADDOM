function cleanString(value) {
  return String(value ?? '').trim()
}

export function isCompactionCommandText(text) {
  return /^\/compact\b/i.test(cleanString(text))
}

export function parseCompactionCommand(rawText) {
  const text = cleanString(rawText)
  if (!text || !isCompactionCommandText(text)) return null

  const withPromptMatch = text.match(/^\/compact\s*::\s*([\s\S]+)$/i)
  if (withPromptMatch) {
    const prompt = cleanString(withPromptMatch[1])
    if (!prompt) {
      return {
        ok: false,
        error: 'missing_prompt',
        message: 'Compaction command is missing a prompt after `::`.',
      }
    }
    return {
      ok: true,
      commandLabel: '/compact',
      prompt,
      turnOptions: {
        openai: {
          forceManualCompaction: true,
        },
      },
    }
  }

  if (/^\/compact\s*$/i.test(text)) {
    return {
      ok: true,
      commandLabel: '/compact',
      prompt: '',
      turnOptions: {
        openai: {
          forceManualCompaction: true,
          commandOnly: true,
        },
      },
    }
  }

  return {
    ok: false,
    error: 'invalid_syntax',
    message: 'Invalid compaction command. Use `/compact` or `/compact :: <prompt>`.',
  }
}
