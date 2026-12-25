// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
const REPOSITORY_URL = 'https://github.com/JosPMSilva/ADDOM'

export const FEEDBACK_URL = `${REPOSITORY_URL}/discussions`

// A new issue with the questions and versions already in it. GitHub shows the
// text for editing, and nothing is sent until the person submits it there.
export function reportProblemUrl({ version = '', windowsVersion = '', storeApp = false } = {}) {
  const facts = [
    `ADDOM ${version || 'version unknown'}`,
    windowsVersion ? `Windows ${windowsVersion}` : '',
    storeApp ? 'Microsoft Store' : 'Not from the Microsoft Store',
  ].filter(Boolean).join(' · ')
  const body = [
    '**What happened?**', '', '',
    '**How can I make it happen again?**', '', '',
    '**What did you expect?**', '', '',
    '**Model and provider, if it matters:**', '', '',
    '---', facts,
  ].join('\n')
  return `${REPOSITORY_URL}/issues/new?${new URLSearchParams({ body })}`
}
