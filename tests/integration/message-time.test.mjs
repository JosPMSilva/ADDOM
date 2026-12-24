import test from 'node:test'
import assert from 'node:assert/strict'

import {
  formatMessageTime,
  getMessageTimestamp,
} from '../../src/renderer/components/chat/chat-message-actions.mjs'

test('message time: users show the send time, answers the time they finished', () => {
  assert.equal(getMessageTimestamp({ role: 'user', createdAt: 1000 }), 1000)
  assert.equal(getMessageTimestamp({ role: 'assistant', createdAt: 1000, streamMeta: { completedAt: 5000 } }), 5000)
  assert.equal(getMessageTimestamp({ role: 'assistant', createdAt: 1000, streamMeta: {} }), 1000)
  assert.equal(getMessageTimestamp({ role: 'user' }), 0)
})

test('message time: today shows the time, the past week the weekday, older the date', () => {
  const now = new Date(2026, 9, 20, 18, 0).getTime()
  const locale = 'en-US'
  assert.equal(formatMessageTime(new Date(2026, 9, 20, 9, 5).getTime(), { locale, now }), '9:05 AM')
  assert.equal(formatMessageTime(new Date(2026, 9, 19, 17, 14).getTime(), { locale, now }), 'Monday 5:14 PM')
  assert.equal(formatMessageTime(new Date(2026, 9, 14, 8, 0).getTime(), { locale, now }), 'Wednesday 8:00 AM')
  assert.equal(formatMessageTime(new Date(2026, 9, 13, 8, 0).getTime(), { locale, now }), 'Oct 13, 8:00 AM')
  assert.equal(formatMessageTime(new Date(2025, 11, 31, 23, 30).getTime(), { locale, now }), 'Dec 31, 2025, 11:30 PM')
})
