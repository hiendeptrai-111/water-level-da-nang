import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ago, clock, menuBadges, personName, waitText } from './adminFormat.js'

const NOW = new Date('2026-10-30T10:00:00+07:00').getTime()

test('ago', () => {
  assert.equal(ago('2026-10-30T09:59:40+07:00', NOW), 'vừa xong')
  assert.equal(ago('2026-10-30T09:55:00+07:00', NOW), '5 phút trước')
  assert.equal(ago('2026-10-30T07:30:00+07:00', NOW), '2 giờ trước')
  assert.equal(ago('2026-10-27T10:00:00+07:00', NOW), '3 ngày trước')
  assert.equal(ago(null, NOW), '')
})

test('clock: time today, date otherwise (Vietnam time)', () => {
  assert.equal(clock('2026-10-30T06:05:00+07:00', NOW), '06:05')
  assert.equal(clock('2026-10-29T23:10:00+07:00', NOW), '29/10')
  assert.equal(clock('2026-10-29T17:30:00Z', NOW), '00:30')      // 00:30 on the 30th in Vietnam
})

test('waitText', () => {
  assert.equal(waitText(12), '12 phút')
  assert.equal(waitText(65), '1 giờ 5 phút')
  assert.equal(waitText(120), '2 giờ')
  assert.equal(waitText(20651), '14 ngày 8 giờ')
  assert.equal(waitText(null), '—')
})

test('menuBadges: SOS = pending + overdue, red only when some SOS is overdue', () => {
  const s = (pending, overdue, flood, jobs) => ({ sos_pending: { count: pending }, sos_overdue: { count: overdue },
    flood_pending: { count: flood }, jobs_overdue: jobs })
  assert.deepEqual(menuBadges(s(3, 1, 2, 1)), { sos: { count: 4, tone: 'bad' }, flood: { count: 2, tone: 'warn' }, jobs: { count: 1, tone: 'warn' } })
  assert.deepEqual(menuBadges(s(2, 0, 0, 0)), { sos: { count: 2, tone: 'warn' }, flood: null, jobs: null })
  assert.deepEqual(menuBadges(null), {})
})

test('personName drops the e-mail', () => {
  assert.equal(personName('[DEMO] Quản trị viên <admin@demo.example.com>'), '[DEMO] Quản trị viên')
  assert.equal(personName('Hệ thống'), 'Hệ thống')
  assert.equal(personName(''), '—')
})
