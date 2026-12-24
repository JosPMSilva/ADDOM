import './renderer-locales-fixture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { after, before, test } from 'node:test'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let createPanelCommands = null
let useAppStore = null

before(async () => {
  createPanelCommands = (await ssrLoadRendererModule('/components/command-palette-panel-commands.mjs')).createPanelCommands
  useAppStore = (await ssrLoadRendererModule('/store/useAppStore.js')).default
})
after(closeViteSsrLoader)

test('the palette brings Git, Changes and the browser forward in the chat, from any panel', () => {
  for (const [id, type] of [['chat.openGit', 'git'], ['chat.openChanges', 'changes'], ['chat.openBrowser', 'preview']]) {
    useAppStore.setState({ activePanel: 'memory', activeThreadId: 'thread-1' })
    createPanelCommands({ threadId: 'thread-1' }).find((command) => command.id === id).run()
    const state = useAppStore.getState()
    assert.equal(state.activePanel, 'chat', id)
    assert.ok(state.chatCompanionViews.some((view) => view.type === type), `${id}: ${JSON.stringify(state.chatCompanionViews)}`)
  }
})

test('every panel command has a title in every language', () => {
  for (const locale of fs.readdirSync('src/renderer/i18n/locales')) {
    const { commandPalette } = JSON.parse(fs.readFileSync(`src/renderer/i18n/locales/${locale}/core.json`, 'utf8'))
    for (const { id } of createPanelCommands()) assert.ok(commandPalette.commands.chat[id.split('.')[1]]?.title, `${locale} ${id}`)
  }
})
