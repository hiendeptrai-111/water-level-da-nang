import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultTicked, fillTemplate, vnInputToIso } from './emergencyForm.js'

test('fillTemplate replaces every placeholder', () => {
  const t = 'Hồ {ho} xả lũ (hiệu lực đến {gio}). Hồ {ho}.'
  assert.equal(fillTemplate(t, { reservoirs: ['A Vương', 'Sông Tranh 2'], until: '18:00 28/10/2025' }),
    'Hồ A Vương, Sông Tranh 2 xả lũ (hiệu lực đến 18:00 28/10/2025). Hồ A Vương, Sông Tranh 2.')
  assert.equal(fillTemplate('{ho} {gio}'), '… …')
})

test('vnInputToIso keeps Vietnam time', () => {
  assert.equal(vnInputToIso('2025-10-28T18:00'), '2025-10-28T18:00:00+07:00')
  assert.equal(vnInputToIso(''), null)
})

test('defaultTicked leaves delta communes to the admin', () => {
  const w = [{ id: 1, zone: 'near_downstream' }, { id: 2, zone: 'dam_area' }, { id: 3, zone: 'delta_downstream' }]
  assert.deepEqual(defaultTicked(w), [1, 2])
})
