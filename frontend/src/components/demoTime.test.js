import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hourAt, hourIndex } from './demoTime.js'

const FROM = '2025-10-26T00:00:00+07:00'

test('hourIndex counts whole hours, local input read as Vietnam time', () => {
  assert.equal(hourIndex(FROM, '2025-10-27T14:00:00+07:00'), 38)
  assert.equal(hourIndex(FROM, '2025-10-27T14:00'), 38)
  assert.equal(hourIndex(FROM, '2025-10-27T07:00:00Z'), 38)
})

test('hourAt is the inverse of hourIndex', () => {
  assert.equal(hourAt(FROM, 38), '2025-10-27T07:00:00.000Z')
  assert.equal(hourIndex(FROM, hourAt(FROM, 5)), 5)
})
