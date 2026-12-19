import { expect, test } from 'vitest'
import { judge, targetFor } from './scores'

const w = { warmth: 6, quiet: 4, groups: 5, side_mix: 0, vip_stage: 5, keep_apart: 5, washroom: 1, elder_stage: 0, buffet_calm: 5 }

test('sliders set the targets', () => {
  expect(targetFor('fairness', w)).toBe(80)
  expect(targetFor('side_mix', w)).toBe(50)
  expect(targetFor('side_mix', { ...w, side_mix: 10 })).toBe(75)
})

test('scores are judged against their target', () => {
  expect(judge('fairness', 100, 80)).toEqual({ status: 'ok', words: 'on target' })
  expect(judge('quiet', 61, 70)).toEqual({ status: 'near', words: 'a bit low' })
  expect(judge('groups', 40, 75).status).toBe('off')
  expect(judge('side_mix', 42, 50)).toEqual({ status: 'ok', words: 'on target' })
  expect(judge('side_mix', 35, 50)).toEqual({ status: 'near', words: 'a bit low' })
  expect(judge('side_mix', 80, 50)).toEqual({ status: 'off', words: 'too high' })
})
