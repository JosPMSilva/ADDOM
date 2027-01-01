import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
after(closeViteSsrLoader)

const { MemoTimelineMessageTurn: Turn } = await ssrLoadRendererModule('/components/chat/TimelineTurnBlocks.jsx')
const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
await initializeRendererI18n({ uiLocale: 'en' })
const { LatestTurnIdContext } = await ssrLoadRendererModule('/components/chat/latest-turn-context.mjs')

const render = (message, { status = 'failed', latestTurnId = '', ...props } = {}) => renderToStaticMarkup(React.createElement(LatestTurnIdContext.Provider, { value: latestTurnId }, React.createElement(Turn, {
  turnId: 'turn', message: { id: 'reply', role: 'assistant', ...message },
  executionTurn: { turnId: 'turn', status, eventOrder: [], eventsById: {} }, onCompactThread() {}, ...props,
})))
const count = (html, text) => html.split(text).length - 1

test('a failure reads with the status row, once, with its details closed', () => {
  const html = render({ status: 'error', content: 'Error: model not found' })
  assert.match(html, /Failed/)
  assert.match(html, /<p class="chat-typo-exec-header-status [^"]*text-danger" data-ui="turn-failure-notice">The model could not finish this turn/)
  assert.equal(count(html, 'The model could not finish this turn'), 1)
  assert.match(html, /data-ui="turn-notice-details-toggle" aria-expanded="false"/)
  assert.match(html, /<pre [^>]*hidden=""[^>]*>Error: model not found</)
  assert.equal(html.includes('data-ui="chat-message"'), false, 'no second block below the row')
})

test('a failure keeps the part of the answer that arrived', () => {
  const html = render({ status: 'error', content: 'Error: terminated', partialAssistantText: 'Half an answer.' })
  assert.match(html, /Half an answer\./)
  assert.equal(count(html, 'data-ui="turn-failure-notice"'), 1)
})

test('a full context offers its compact action on the row', () => {
  const html = render({ status: 'error', content: 'Error', contextLimitError: { limitTokens: 4096 } })
  assert.match(html, /<button [^>]*>Compact thread<\/button>/i)
})

test('a plan limit offers another account on the newest turn only', () => {
  const limit = { status: 'error', content: 'Error', providerErrorCode: 'account_plan_limit' }
  const html = render(limit, { onContinueInterruptedTurn() {}, latestTurnId: 'turn' })
  assert.match(html, /Continue after it resets, or switch to another account or model\./)
  assert.match(html, /data-ui="turn-switch-account"[^>]*>Switch account</)
  assert.doesNotMatch(html, /interrupted-turn-continue/, 'no step was finished, so there is nothing to go on from')
  assert.doesNotMatch(render(limit, { latestTurnId: 'later' }), /turn-switch-account/)
  assert.doesNotMatch(render({ ...limit, providerErrorCode: 'key_rejected' }, { latestTurnId: 'turn' }), /turn-switch-account/)
})

test('a warning sits with the row of a finished turn', () => {
  const html = render({ status: 'done', content: 'It ran.', declinedActions: { declined: 0, blocked: 1 } }, { status: 'done' })
  assert.match(html, /<p class="chat-typo-exec-header-status [^"]*text-warning-soft" data-ui="turn-no-action-notice">/)
  assert.equal(count(html, 'data-ui="turn-no-action-notice"'), 1)
  assert.match(render({ status: 'done', content: 'It ran.', declinedActions: { declined: 1, blocked: 0 } }, { status: 'done' }), /text-text-secondary" data-ui="turn-no-action-notice">/, 'the user said no, so it is no warning')
})

test('a failed reply without a status row says why itself', () => {
  const html = render({ status: 'error', content: 'Error: gone' }, { executionTurn: null })
  assert.equal(count(html, 'data-ui="turn-failure-notice"'), 1)
})

test('the text reads under the status row, and what can be done follows it', () => {
  const html = render({ status: 'error', content: 'Error', contextLimitError: { limitTokens: 4096 } }, { onRetryTurn() {} })
  const order = ['Failed', 'data-ui="turn-failure-notice"', 'data-ui="turn-retry"', '>Compact thread<', 'data-ui="turn-notice-details-toggle"', 'data-ui="turn-error-details"']
    .map((part) => html.indexOf(part))
  assert.equal(order.includes(-1), false)
  assert.deepEqual(order, [...order].sort((a, b) => a - b))
})

test('a failure with a known cause says it and what to do next', () => {
  const says = (message, text) => assert.match(render({ status: 'error', content: 'Error: raw', ...message }), text)
  says({ providerErrorCode: 'model_unavailable' }, /This model isn’t available\. Choose another model/)
  says({ providerErrorCode: 'model_unavailable', failureReason: 'model_capability_probe_failed' }, /This model isn’t available/)
  says({ failureReason: 'model_capability_probe_failed' }, /could not check whether this model can use tools/)
  says({ failureReason: 'missing_api_key' }, /No API key is saved for this provider/)
  says({ failureReason: 'project_folder_missing' }, /This project’s folder is missing/)
  says({ failureReason: 'availability_unsupported' }, /This model isn’t available/)
  says({ failureReason: 'something else' }, /The model could not finish this turn/)
})

test('a failure with nothing under it keeps a turn\'s space before the next message', () => {
  const rootClass = (html) => html.match(/<section [^>]*data-live-execution-stream-root="true"[^>]*>/)?.[0] || ''
  assert.match(rootClass(render({ status: 'error', content: 'Error' })), /[" ]mb-5[" ]/)
  assert.match(rootClass(render({ status: 'error', content: 'Error', partialAssistantText: 'Half.' })), /-mb-1\.5/)
})

test('only the user\'s message is marked as the one its reply follows closely', () => {
  assert.match(render({ role: 'user', content: 'Hi' }, { executionTurn: null }), /data-turn-shell-lane="user"/)
  assert.doesNotMatch(render({ status: 'done', content: 'Hi' }, { status: 'done' }), /data-turn-shell-lane/)
})

test('a plan limit during compaction says so and offers another account', () => {
  const limit = { status: 'error', content: 'Error', compactionFailureReason: 'summary_provider_failed', providerErrorCode: 'account_plan_limit' }
  const html = render(limit, { latestTurnId: 'turn' })
  assert.match(html, /Continue after it resets, or switch to another account or model\./)
  assert.match(html, /data-ui="turn-switch-account"/)
  const unknown = render({ ...limit, providerErrorCode: undefined }, { latestTurnId: 'turn' })
  assert.doesNotMatch(unknown, /turn-switch-account/)
})
