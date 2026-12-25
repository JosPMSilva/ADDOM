// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
import assert from 'node:assert/strict'
import test from 'node:test'
import { reportProblemUrl } from '../../src/renderer/components/settings/feedback-links.mjs'
import { validateExternalHttpUrl } from '../../src/main/utils/shell-open-guards.mjs'

test('a problem report opens a new issue with the versions and nothing else about the computer', () => {
  const url = new URL(reportProblemUrl({ version: '1.2.3', windowsVersion: '10.0.22631', storeApp: true }))
  assert.equal(url.origin + url.pathname, 'https://github.com/JosPMSilva/ADDOM/issues/new')
  assert.deepEqual([...url.searchParams.keys()], ['body'])
  assert.equal(url.searchParams.get('body').split('---\n')[1], 'ADDOM 1.2.3 · Windows 10.0.22631 · Microsoft Store')
  assert.equal(validateExternalHttpUrl(url.href).ok, true)
})

test('a report still opens when the Windows version is unknown', () => {
  const body = new URL(reportProblemUrl()).searchParams.get('body')
  assert.equal(body.split('---\n')[1], 'ADDOM version unknown · Not from the Microsoft Store')
})
