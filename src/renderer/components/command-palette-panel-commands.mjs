import useAppStore from '../store/useAppStore.js'
import { CHAT_COMPANION_GIT } from './chat/chat-companion-state.mjs'
import { openLauncherBrowserPage } from './chat/use-panel-launcher.mjs'

/** The side panel's views, opened from the palette exactly as from the panel's own menu. */
export function createPanelCommands({ threadId = '', getState = () => ({ enabled: true, reason: '' }), t } = {}) {
  const inChat = (open) => () => {
    const app = useAppStore.getState()
    app.setActivePanel('chat')
    open(app)
  }
  return [
    {
      id: 'chat.openGit',
      title: 'Open Git',
      category: 'Chat',
      aliases: ['git', 'commit', 'branch', 'stage', 'push', 'source control'],
      getState,
      run: inChat((app) => app.setActiveChatCompanion(CHAT_COMPANION_GIT)),
    },
    {
      id: 'chat.openChanges',
      title: 'Open Changes',
      category: 'Chat',
      aliases: ['changes', 'diff', 'edited files', 'review'],
      getState,
      run: inChat((app) => app.openChatCompanionChanges({ scope: 'all' })),
    },
    {
      id: 'chat.openBrowser',
      title: 'Open Browser',
      category: 'Chat',
      aliases: ['browser', 'web', 'page', 'preview', 'localhost'],
      getState,
      run: inChat((app) => { void openLauncherBrowserPage({ threadId, t, app }) }),
    },
  ]
}
