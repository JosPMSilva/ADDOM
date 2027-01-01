import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let PlanDirectionCard = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/PlanDirectionCard.jsx')
  PlanDirectionCard = mod?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('Plan Direction Card renders the one-question surface with localized minimal navigation', () => {
  const html = renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    plan: {
      revision: 1,
      lifecycle: 'awaiting_decision',
      direction: {
        stage: 'collecting_answers',
        summary: 'Choose a production direction.',
        questions: [
          {
            id: 'scope', header: 'Scope', question: 'Which boundary should change?', answer: null,
            options: [
              { id: 'focused', label: 'Focused slice', description: 'Ship one bounded outcome.', recommended: true },
              { id: 'broad', label: 'Broad plan', description: 'Cover the whole system.', recommended: false },
            ],
          },
          { id: 'depth', header: 'Depth', question: 'How detailed should it be?', answer: null, options: [] },
        ],
      },
    },
  }))

  assert.match(html, /data-ui="chat-plan-direction-card"/)
  assert.match(html, />Scope</)
  assert.match(html, /Plan direction questions/)
  assert.match(html, /Focused slice/)
  assert.match(html, /Ship one bounded outcome/)
  assert.match(html, /Recommended/)
  assert.match(html, /<h2[^>]*>Which boundary should change\?<\/h2>/)
  assert.match(html, /aria-pressed="true"[^>]*>[\s\S]*Focused slice[\s\S]*data-icon="check"/)
  assert.match(html, /aria-expanded="false"[^>]*>[\s\S]*Write my own answer/)
  assert.doesNotMatch(html, /<textarea/)
  assert.match(html, /1 of 2/)
  assert.match(html, /Go to question 2/)
  assert.doesNotMatch(html, /Depth<\/h2>/)
  assert.doesNotMatch(html, /â|Ã/)
})

test('a single question shows no question marker', () => {
  const question = (id) => ({ id, header: id, question: `${id}?`, answer: null, options: [] })
  const render = (questions) => renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    plan: { revision: 1, lifecycle: 'awaiting_decision', direction: { stage: 'collecting_answers', summary: '', questions } },
  }))
  assert.match(render([question('a'), question('b')]), /Plan direction questions/)
  const single = render([question('a')])
  assert.doesNotMatch(single, /Plan direction questions|Write my own answer/)
  assert.match(single, /<textarea/)
})

test('a saved custom direction opens its editor even when an option is recommended', () => {
  const question = {
    id: 'scope', question: 'Where?', options: [{ id: 'a', label: 'Here', recommended: true }],
    answer: { kind: 'custom', text: 'Somewhere else' },
  }
  const html = renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    plan: { direction: { questions: [question] } },
  }))
  assert.match(html, /<textarea[^>]*>Somewhere else<\/textarea>/)
  assert.match(html, /aria-expanded="true"[^>]*>[\s\S]*Use a listed answer/)
  assert.doesNotMatch(html, /aria-pressed="true"/)
})

test('Plan Direction Card renders the profile decision state without legacy plan actions', () => {
  const html = renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    plan: {
      revision: 2,
      lifecycle: 'awaiting_decision',
      direction: {
        stage: 'review',
        summary: 'Use the managed plan lifecycle.',
        questions: [],
        recommendation: {
          profile: 'implementation',
          rationale: 'The work is repository-grounded.',
        },
      },
    },
  }))

  assert.match(html, /data-tone="decision"/)
  assert.doesNotMatch(html, /data-tone="warning"/)
  assert.match(html, /data-ui="plan-direction-recommendation-label"[^>]*>Recommended:<\/span>/)
  assert.match(html, /data-ui="plan-direction-recommendation-detail"[^>]*>Implementation plan - The work is repository-grounded\.<\/span>/)
  assert.match(html, /Change direction/)
  assert.match(html, /Create plan/)
  assert.doesNotMatch(html, /Continue Planning|Implement Plan/)
})

test('Plan Direction Card renders Markdown in an intrinsic-height bounded scroller above fixed actions', () => {
  const html = renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    plan: {
      revision: 3,
      lifecycle: 'awaiting_decision',
      direction: {
        stage: 'review',
        summary: '# Direction\n\nKeep the surface compact.\n\n## Phases\n\n1. Inspect\n2. Implement',
        questions: [],
      },
    },
  }))

  assert.match(html, /data-ui="plan-direction-scroll-region"/)
  assert.match(html, /max-h-\[min\(42vh,420px\)\]/)
  assert.match(html, /overflow-y-auto/)
  assert.doesNotMatch(html, /(?:^|\s)h-\[min\(42vh,420px\)\]/)
  assert.match(html, /<h1[^>]*>Direction<\/h1>/)
  assert.match(html, /<h2[^>]*>Phases<\/h2>/)
  assert.match(html, /<ol[^>]*>.*<li[^>]*>Inspect<\/li>.*<li[^>]*>Implement<\/li>.*<\/ol>/s)
  assert.match(html, /data-ui="plan-direction-actions"/)
  assert.ok(
    html.indexOf('data-ui="plan-direction-scroll-region"') < html.indexOf('data-ui="plan-direction-actions"'),
  )
})

test('Plan Direction Card preserves bounded Markdown while the managed plan is drafting', () => {
  const html = renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    // The draft turn is running, so the card is disabled.
    disabled: true,
    plan: {
      revision: 4,
      lifecycle: 'drafting',
      direction: {
        stage: 'review',
        summary: '# Direction\n\n## Phases\n\n- Inspect\n- Implement',
        questions: [],
      },
    },
  }))

  assert.match(html, /data-ui="plan-direction-scroll-region"/)
  assert.match(html, /max-h-\[min\(42vh,420px\)\]/)
  assert.match(html, /<h1[^>]*>Direction<\/h1>/)
  assert.match(html, /<h2[^>]*>Phases<\/h2>/)
  assert.match(html, /<ul[^>]*>.*<li[^>]*>Inspect<\/li>.*<li[^>]*>Implement<\/li>.*<\/ul>/s)
  assert.match(html, /Creating the managed Markdown plan/)
  assert.doesNotMatch(html, /Retry/, 'a running draft has nothing to retry')
  assert.ok(
    html.indexOf('data-ui="plan-direction-scroll-region"') < html.indexOf('Creating the managed Markdown plan'),
  )
})

test('Plan Direction Card lets a stopped draft retry, take another plan type or change direction', () => {
  const html = renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    plan: {
      revision: 5,
      lifecycle: 'drafting',
      profile: { selectedProfile: 'technical_design', directionRevision: 2 },
      direction: {
        stage: 'review',
        revision: 2,
        summary: 'Add CSV output.',
        recommendation: { profile: 'implementation', rationale: 'Small change.' },
        questions: [],
      },
    },
  }))

  assert.match(html, /data-ui="plan-direction-draft-status"/)
  assert.match(html, /Plan type: Technical design/)
  assert.match(html, /The draft stopped before the plan was written/)
  assert.doesNotMatch(html, /Creating the managed Markdown plan/)
  const actions = html.slice(html.indexOf('data-ui="plan-direction-actions"'))
  assert.ok(actions.indexOf('Retry plan draft') >= 0)
  assert.ok(actions.indexOf('Retry plan draft') < actions.indexOf('Change direction'))
  assert.doesNotMatch(actions, /Change plan type|aria-haspopup="menu"/)
})

test('a completed recommended plan keeps one change-direction action, not a profile gate', () => {
  const html = renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    plan: { lifecycle: 'ready_for_review', document: { kind: 'managed_plan' },
      profile: { selectedProfile: 'implementation', directionRevision: 1 },
      direction: { stage: 'review', revision: 1, summary: 'Recommended direction.', questions: [] } },
  }))
  assert.match(html, /data-ui="plan-direction-modifications"/)
  assert.match(html, /Change direction/)
  assert.doesNotMatch(html, /Create plan|Recommended direction|Change plan type/)
})

test('after Change direction the card offers the plan type again, since the old type was for the old direction', () => {
  const html = renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    plan: { revision: 7, lifecycle: 'awaiting_decision', document: { kind: 'managed_plan' },
      profile: { selectedProfile: 'implementation', directionRevision: 1 },
      direction: { stage: 'review', revision: 2, summary: 'Also reject SKUs with line breaks.', questions: [],
        recommendation: { profile: 'implementation', rationale: 'Still a focused change.' } } },
  }))
  const actions = html.slice(html.indexOf('data-ui="plan-direction-actions"'))
  assert.match(actions, /Change direction/)
  assert.match(actions, /aria-haspopup="menu"/)
})

test('Plan Direction Card renders synthesis progress and an explicit retry after failure', () => {
  const html = renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    plan: {
      revision: 4,
      lifecycle: 'awaiting_decision',
      direction: {
        stage: 'synthesizing',
        summary: 'Provisional direction.',
        questions: [],
        synthesis: { status: 'failed', error: 'Provider stopped.' },
      },
    },
  }))

  assert.match(html, /The direction could not be updated\./)
  assert.doesNotMatch(html, /Provider stopped|Keep current plan/)
  assert.match(html, /Retry/)
  assert.doesNotMatch(html, /Create plan/)
})

test('Plan Direction Card offers no retry while the synthesis turn runs', () => {
  const html = renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    disabled: true,
    plan: {
      revision: 4,
      lifecycle: 'awaiting_decision',
      direction: { stage: 'synthesizing', summary: '', questions: [], synthesis: { status: 'pending', error: '' } },
    },
  }))
  assert.match(html, /Updating the direction from your choices/)
  assert.doesNotMatch(html, /Retry/)
})

test('a written plan can be kept when its update failed, but not while the update runs', () => {
  const render = (disabled) => renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    disabled,
    plan: {
      revision: 7,
      lifecycle: 'awaiting_decision',
      document: { kind: 'managed_plan' },
      direction: { stage: 'synthesizing', summary: 'Kept.', questions: [], synthesis: { status: disabled ? 'pending' : 'failed', error: 'Internal.' } },
    },
  }))
  const failed = render(false)
  assert.match(failed, /Your current plan has not changed\./)
  assert.ok(failed.indexOf('Retry') < failed.indexOf('Keep current plan') && failed.includes('Retry'))
  assert.doesNotMatch(render(true), /Keep current plan|Retry/)
})

test('a written plan can be kept beside its new direction until the new plan is written', () => {
  const render = (plan) => renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    plan: { revision: 8, document: { kind: 'managed_plan' }, lifecycle: 'awaiting_decision', direction: { stage: 'review', revision: 3, summary: 'New.', questions: [] }, ...plan },
  }))
  const changed = render({})
  assert.ok(changed.includes('Create plan') && changed.includes('Keep current plan'))
  assert.match(render({ direction: { stage: 'collecting_answers', revision: 3, summary: 'New.', questions: [{ id: 'a', question: 'Which?', options: [] }] } }), /Keep current plan/)
  assert.match(render({ lifecycle: 'drafting' }), /Keep current plan/)
  assert.doesNotMatch(render({ document: null }), /Keep current plan/)
  assert.doesNotMatch(render({ lifecycle: 'ready_for_review' }), /Keep current plan/)
})

test('Plan Direction Card keeps a reload-recovery retry available for pending synthesis', () => {
  const html = renderToStaticMarkup(React.createElement(PlanDirectionCard, {
    plan: {
      revision: 4,
      lifecycle: 'awaiting_decision',
      direction: {
        stage: 'synthesizing',
        summary: 'Provisional direction.',
        questions: [],
        synthesis: { status: 'pending', error: '' },
      },
    },
  }))

  assert.match(html, /The direction could not be updated\./)
  assert.match(html, /Retry/)
  assert.doesNotMatch(html, /Create plan/)
})

test('a stopped plan draft explains the output limit and keeps Retry available', () => {
  const plan = { lifecycle: 'drafting', direction: { stage: 'review', summary: 'Saved direction', questions: [] } }
  const html = renderToStaticMarkup(React.createElement(PlanDirectionCard, { plan, draftStopReason: 'output_limit' }))
  assert.match(html, /output limit/)
  assert.match(html, /Retry/)
  const running = renderToStaticMarkup(React.createElement(PlanDirectionCard, { plan, draftStopReason: 'output_limit', disabled: true }))
  assert.doesNotMatch(running, /reached the model&#x27;s output limit/)
})
