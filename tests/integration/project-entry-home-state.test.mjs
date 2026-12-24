import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  ADDOM_MARK_CENTERLINE,
  ADDOM_MARK_FADE_MS,
  ADDOM_MARK_PATH,
  ADDOM_MARK_SETTLE_MS,
  ADDOM_MARK_TRACE_MS,
  ADDOM_MARK_VIEWBOX,
  buildAddomDuskSvgMarkup,
} from '../../src/common/ui/addom-mark.mjs'
import {
  pickResumeThread,
  resolveSetupSteps,
  resolveMostRecentProject,
  resumeTimestamp,
  summarizeReadyProviders,
  filterProjectsByName,
  projectsByRecentWork,
} from '../../src/renderer/components/project-entry-home-state.mjs'

test('setup asks for a model first, then a folder, with one active step at a time', () => {
  assert.deepEqual(resolveSetupSteps({ usableProviderCount: 0, hasProjects: false }), { model: 'active', folder: 'upcoming', remaining: 2 })
  assert.deepEqual(resolveSetupSteps({ usableProviderCount: 1, hasProjects: false }), { model: 'done', folder: 'active', remaining: 1 })
  // Projects without a usable model: the folder step is done, the model step is the one left.
  assert.deepEqual(resolveSetupSteps({ usableProviderCount: 0, hasProjects: true }), { model: 'active', folder: 'done', remaining: 1 })
  assert.deepEqual(resolveSetupSteps({ usableProviderCount: 2, hasProjects: true }), { model: 'done', folder: 'done', remaining: 0 })
  assert.deepEqual(resolveSetupSteps(), { model: 'active', folder: 'upcoming', remaining: 2 })
})

test('the most recent project is the one worked on last', () => {
  const projects = [
    { id: 'a', lastWorkedAt: 10 },
    { id: 'b', lastWorkedAt: 30 },
    { id: '', lastWorkedAt: 99 },
    { id: 'c', lastWorkedAt: 20 },
  ]
  assert.equal(resolveMostRecentProject(projects)?.id, 'b')
  assert.equal(resolveMostRecentProject([]), null)
})

test('resume picks the open thread when it has messages, else the latest one that does', () => {
  const threads = [
    { id: 'empty', previewText: '', lastEventAt: 0, updatedAt: 500 },
    { id: 'old', previewText: 'fix the build', lastEventAt: 100 },
    { id: 'new', previewText: 'add tests', lastEventAt: 300 },
    { id: 'archived', previewText: 'gone', lastEventAt: 900, archived: true },
  ]
  assert.equal(pickResumeThread({ id: 'p', activeThreadId: 'old' }, threads)?.id, 'old')
  assert.equal(pickResumeThread({ id: 'p', activeThreadId: 'empty' }, threads)?.id, 'new')
  assert.equal(pickResumeThread({ id: 'p', activeThreadId: 'archived' }, threads)?.id, 'new')
  assert.equal(pickResumeThread({ id: 'p' }, [{ id: 'empty', previewText: '', lastEventAt: 0 }]), null)
  assert.equal(pickResumeThread(null, threads), null)
  assert.equal(resumeTimestamp({ lastEventAt: 0, updatedAt: 42 }), 42)
})

test('the launch screen, empty thread, and startup splash share the ADDOM mark', () => {
  assert.ok(ADDOM_MARK_PATH.startsWith('M '))
  assert.ok(ADDOM_MARK_CENTERLINE.startsWith('M '))
  assert.equal(ADDOM_MARK_VIEWBOX, '5.71 14 756.72 576')
  assert.equal(ADDOM_MARK_TRACE_MS, 815)
  assert.ok(ADDOM_MARK_SETTLE_MS > ADDOM_MARK_TRACE_MS)
  assert.ok(ADDOM_MARK_FADE_MS > ADDOM_MARK_SETTLE_MS)
  assert.match(buildAddomDuskSvgMarkup({ idPrefix: 'test' }), /clip-path="url\(#test-clip\)"/)

  const home = fs.readFileSync(path.join('src/renderer/components/ProjectEntryHomeSurface.jsx'), 'utf8')
  assert.match(home, /<EmptyStateLogo onSettled=\{showWelcome\} \/>/)
  const emptyThread = fs.readFileSync(path.join('src/renderer/components/chat/EmptyState.jsx'), 'utf8')
  assert.match(emptyThread, /<EmptyStateLogo key=\{activeThreadId \|\| 'empty'\} onSettled=\{showGreeting\} \/>/)
  const splash = fs.readFileSync(path.join('src/main/startup-splash-html.mjs'), 'utf8')
  assert.match(splash, /ADDOM_MARK_PATH/)
})

test('the home picker offers every project, newest first, and filters by name', () => {
  const projects = Array.from({ length: 12 }, (_, index) => ({ id: `p${index}`, name: `Project ${index}`, lastWorkedAt: index }))
  const ordered = projectsByRecentWork(projects)
  assert.equal(ordered.length, 12)
  assert.equal(ordered[0].id, 'p11')
  assert.deepEqual(filterProjectsByName(ordered, ' project 1 ').map((row) => row.id), ['p11', 'p10', 'p1'])
  assert.equal(filterProjectsByName(ordered, '').length, 12)
})

test('ready providers show two names, then a count', () => {
  assert.equal(summarizeReadyProviders([]), '')
  assert.equal(summarizeReadyProviders(['DeepSeek']), 'DeepSeek')
  assert.equal(summarizeReadyProviders(['DeepSeek', 'OpenAI', 'Anthropic', 'Ollama']), 'DeepSeek, OpenAI +2')
})

test('the mark traces on mount, settles into its colors, and skips motion under reduced motion', () => {
  const source = fs.readFileSync(path.join('src/renderer/components/chat/EmptyStateLogo.jsx'), 'utf8')
  assert.match(source, /const shouldAnimate = !reducedMotion/)
  assert.match(source, /pathLength="100"/)
  assert.match(source, /data-ui="chat-empty-state-logo-dusk"/)
  assert.match(source, /className=\{shouldAnimate \? 'addom-mark-settle' : undefined\}\s+data-ui="chat-empty-state-logo-dusk"/)
})

test('opening a folder is offered once: the setup step, or the folder menu once set up', () => {
  const tree = fs.readFileSync(path.join('src/renderer/components/workspace/WorkspaceProjectTree.jsx'), 'utf8')
  assert.doesNotMatch(tree, /workspace-rail-empty-open-folder/)
  assert.doesNotMatch(tree, /projectEntry\.empty\.description/)
  const home = fs.readFileSync(path.join('src/renderer/components/ProjectEntryHomeSurface.jsx'), 'utf8')
  // The composer, and its folder menu, wait until both setup steps are done.
  assert.match(home, /\{vaultLoaded && !inSetup && \(\s*<div className="shrink-0 px-4 pb-2">/)
  assert.match(home, /\{inSetup && \(\s*<div className="mt-6 flex w-full justify-center">\s*<ProjectEntrySetupSteps/)
  assert.doesNotMatch(home, /openFolderHint|openAnotherFolder|project-entry-home-set-up-model/)
  // Nothing on the screen shows until the vault has answered, so no step flashes the wrong state.
  assert.match(home, /welcomeShown && vaultLoaded \?/)
  const steps = fs.readFileSync(path.join('src/renderer/components/ProjectEntrySetupSteps.jsx'), 'utf8')
  assert.match(steps, /aria-current=\{state === 'active' \? 'step' : undefined\}/)
  assert.doesNotMatch(steps, /disabled=\{state/)
})
