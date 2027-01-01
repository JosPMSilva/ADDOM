import test from 'node:test'
import assert from 'node:assert/strict'

import { deriveThreadTitleFromPrompt } from '../../src/main/workspace/thread-auto-title.mjs'
import { executeSendMessage } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'

test('derives a concise thread title from the beginning of a meaningful first prompt', () => {
  assert.equal(
    deriveThreadTitleFromPrompt('Please inspect hardware_info.py and create a focused plan for reliability improvements.'),
    'Inspect hardware_info.py',
  )
})

test('keeps titles bounded at a word boundary instead of storing a full long prompt', () => {
  const title = deriveThreadTitleFromPrompt(
    'Investigate the renderer state synchronization issue that causes long document annotations and their inline comment threads to disappear after a quick back and forth navigation between two open files and propose the smallest safe fix without changing existing behavior.',
  )

  assert.equal(title.endsWith('…'), true)
  assert.equal(title.length <= 120, true)
  // Long enough for a wide header: the cut falls past the first 60 characters.
  assert.equal(title.length > 60, true)
  assert.match(title, /^Investigate the renderer state synchronization issue/)
})

test('a long title stops at its first clause, and a short one is kept whole', () => {
  assert.equal(deriveThreadTitleFromPrompt('Start two helper agents at the same time, both on provider openai, model gpt-6-luna, effort medium.'), 'Start two helper agents at the same time')
  assert.equal(deriveThreadTitleFromPrompt('Explain how this project is organized: the main folders, what each does, and where to start'), 'Explain how this project is organized')
  assert.equal(deriveThreadTitleFromPrompt('Fix the login button, it does nothing on Safari'), 'Fix the login button, it does nothing on Safari')
  // A break too near the start says too little, and a colon inside a URL or a hyphen inside a word is no break.
  assert.equal(deriveThreadTitleFromPrompt('In src, find every place where the read-only settings are loaded from http://localhost:3000 at startup, please'), 'In src, find every place where the read-only settings are loaded from http://localhost:3000 at startup')
})

test('titles use the first clause and omit leading agent selectors', () => {
  assert.equal(deriveThreadTitleFromPrompt('@reviewer @{QA Tester} Read src/math.js and tell me in two sentences what it does.'), 'Read src/math.js')
  assert.equal(deriveThreadTitleFromPrompt('Investigate the crash; then add a regression check.'), 'Investigate the crash')
  assert.equal(deriveThreadTitleFromPrompt('@reviewer'), '')
  assert.equal(deriveThreadTitleFromPrompt('Read README.md. Explain the setup.'), 'Read README.md')
  assert.equal(deriveThreadTitleFromPrompt('Read src/math.js, then read test/math.test.js, then run: npm test'), 'Read src/math.js')
  assert.equal(deriveThreadTitleFromPrompt('Review the parser then benchmark its output'), 'Review the parser')
  assert.equal(deriveThreadTitleFromPrompt('Compare input, output, and cache tokens'), 'Compare input, output, and cache tokens')
})

test('leaves generic greetings and slash commands as the default thread title', () => {
  assert.equal(deriveThreadTitleFromPrompt('hello!'), '')
  assert.equal(deriveThreadTitleFromPrompt('/compact'), '')
})

test('looks past greetings to the task, skipping fenced snippets', () => {
  assert.equal(deriveThreadTitleFromPrompt('Hi! @reviewer\nBuild a timer in the empty folder.'), 'Build a timer in the empty folder')
  assert.equal(deriveThreadTitleFromPrompt('Hello.\n~~~js\nconst secret = 42\n~~~\nCan you review the parser?'), 'Review the parser')
  assert.equal(deriveThreadTitleFromPrompt('~~~js\nconst secret = 42'), '')
  assert.equal(deriveThreadTitleFromPrompt('Hello. /compact\nIgnored'), '')
  assert.equal(deriveThreadTitleFromPrompt('No tools needed to explain this bug.'), 'No tools needed to explain this bug')
})

test('queues an auto-title update only for visible user prompts', async () => {
  let captured = null
  const sent = executeSendMessage({
    rawContent: 'Please inspect the renderer state.',
    selectedProvider: 'openai',
    activeThreadId: 'thread_1',
    activeProjectId: 'project_1',
    addUserMessage: () => 'turn_1',
    addAssistantPlaceholder: () => 'assistant_1',
    chatStream: () => {},
    autoTitleThread: async (payload) => { captured = payload },
  })

  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(sent, true)
  assert.deepEqual(captured, {
    projectId: 'project_1',
    threadId: 'thread_1',
    prompt: 'Please inspect the renderer state.',
  })
})

test('an opening line about the user gives way to the request that follows it', () => {
  assert.equal(
    deriveThreadTitleFromPrompt("I'm in Lisbon with 10x50 binoculars, mostly from a balcony. Which 40 objects over the year are really worth it with those: clusters, nebulae, galaxies?"),
    'Which 40 objects over the year are really worth it with those',
  )
  assert.equal(
    deriveThreadTitleFromPrompt('New project, empty folder. I want to build Harbor: a small tool that watches a folder for changes.'),
    'Build Harbor: a small tool that watches a folder for changes',
  )
  // Too short to stand alone, or nothing asked: the opening stays the title.
  assert.equal(deriveThreadTitleFromPrompt('I have a crash in the parser. Can you fix it?'), 'I have a crash in the parser')
  assert.equal(deriveThreadTitleFromPrompt('I have two failing tests in the parser.'), 'I have two failing tests in the parser')
  assert.equal(deriveThreadTitleFromPrompt('Fix the login button. Can you also check the tests for it?'), 'Fix the login button')
})

test('a name with a mark inside it stays whole, and opening words that only say where are not the title', () => {
  assert.equal(deriveThreadTitleFromPrompt("Plan a What's that light? page for the sky app. Keep it small."), "Plan a What's that light? page for the sky app")
  assert.equal(deriveThreadTitleFromPrompt('In the settings of the calendar, add a switch that hides past nights: off by default'),
    'In the settings of the calendar, add a switch that hides past nights')
  assert.equal(deriveThreadTitleFromPrompt('Why is the list empty? It was full yesterday.'), 'Why is the list empty')
})

test('a quoted name right after the colon stays in a shortened title', () => {
  assert.equal(deriveThreadTitleFromPrompt('Please build a new page for the site: "Around the Sun" (pt-PT "À volta do Sol"), a view of the Solar System.'),
    'Build a new page for the site: "Around the Sun"')
  assert.equal(deriveThreadTitleFromPrompt('Write the first chapter of the guide: “Getting started”, with pictures and a short list'), 'Write the first chapter of the guide: “Getting started”')
  // Anything else after a colon is still left out.
  assert.equal(deriveThreadTitleFromPrompt('Explain how this project is organized: the "main" folders, what each does, and where to start'), 'Explain how this project is organized')
})
