import i18n from '../../i18n/init.mjs'

function translateComposerPlaceholder(key, defaultValue) {
  if (i18n?.isInitialized === true) {
    const translated = i18n.t(key, { defaultValue })
    if (typeof translated === 'string' && translated && translated !== key) {
      return translated
    }
  }
  return defaultValue
}

export function buildChatComposerPlaceholder({
  selectedProvider = '',
  activeThreadId = '',
  isStreaming = false,
  takesTurnMessages = true,
  waitingOnUser = false,
  chatMode = 'execute',
} = {}) {
  if (!selectedProvider) {
    return translateComposerPlaceholder(
      'core:chat.composer.placeholder.selectProvider',
      'Select a provider to start...',
    )
  }
  if (!activeThreadId) {
    return translateComposerPlaceholder(
      'core:chat.composer.placeholder.selectThread',
      'Select or create a thread to continue...',
    )
  }
  if (isStreaming && waitingOnUser) {
    return takesTurnMessages
      ? translateComposerPlaceholder(
        'core:chat.composer.placeholder.waitingSendIntoTurn',
        'Answer the request above, or type here to add to this turn (Tab queues)',
      )
      : translateComposerPlaceholder(
        'core:chat.composer.placeholder.waitingQueue',
        'Answer the request above, or type here to send after this turn',
      )
  }
  if (isStreaming) {
    return takesTurnMessages
      ? translateComposerPlaceholder(
        'core:chat.composer.placeholder.streamingSendIntoTurn',
        'Enter adds to this turn, Tab queues',
      )
      : translateComposerPlaceholder(
        'core:chat.composer.placeholder.streamingQueue',
        'Enter queues for after',
      )
  }
  if (chatMode === 'plan') {
    return translateComposerPlaceholder(
      'core:chat.composer.placeholder.plan',
      'Ask for a plan...',
    )
  }
  if (chatMode === 'thinking') {
    return translateComposerPlaceholder(
      'core:chat.composer.placeholder.thinking',
      'Brainstorm ideas, tradeoffs, and direction...',
    )
  }
  return translateComposerPlaceholder(
    'core:chat.composer.placeholder.execute',
    'Ask anything about your project...',
  )
}
