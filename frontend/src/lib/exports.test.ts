import { expect, test } from 'vitest'
import type { Guest, Plan, Venue } from '../api'
import { catererCsv, chart } from './exports'

const g = (id: string, name: string, dietary = 'veg'): Guest =>
  ({ id, name, household: 'H', side: 'bride', age: 40, relation: '', tags: [], dietary, language: '', rsvp: 'yes', party_size: 1 })
const guests = { a: g('a', 'Asha "Ashu" Rao'), b: g('b', 'Bela', ''), c: g('c', 'Chetan') }
const venue = { tables: [{ id: 'T1', label: '1', x: 0, y: 0, capacity: 10 }, { id: 'T2', label: '2', x: 0, y: 0, capacity: 10 },
  { id: 'T3', label: '3', x: 0, y: 0, capacity: 10 }], features: [] } as unknown as Venue
const plan = { tables: { T1: ['b', 'a'], T3: ['c'] } } as unknown as Plan

test('the chart lists used tables in order, guests in seat order', () => {
  expect(chart(plan, venue, guests).map(t => [t.label, t.people.map(p => p.id)])).toEqual([['1', ['b', 'a']], ['3', ['c']]])
})

test('caterer CSV quotes safely and says when dietary needs are missing', () => {
  const lines = catererCsv(plan, venue, guests).trim().split('\r\n')
  expect(lines[0]).toBe('"Table","Guest","Dietary","Side","Age"')
  expect(lines[1]).toBe('"1","Bela","not given","bride","40"')
  expect(lines[2]).toBe('"1","Asha ""Ashu"" Rao","veg","bride","40"')
  expect(lines).toHaveLength(4)
})
