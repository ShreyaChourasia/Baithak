import type { Weights } from '../api'

export type ScoreKey = 'fairness' | 'quiet' | 'groups' | 'side_mix'
export type Status = 'ok' | 'near' | 'off'

/** The target each slider in "What matters most" sets. 0 = 50%, 10 = 100%; side mix: -10 = 25%, 0 = 50%, +10 = 75%. */
export function targetFor(key: ScoreKey, w: Weights): number {
  if (key === 'side_mix') return 50 + 2.5 * w.side_mix
  const slider = { fairness: w.warmth, quiet: w.quiet, groups: w.groups }[key]
  return 50 + 5 * slider
}

/** How a score compares with its target. Side mix can miss in either direction; the others only by falling short. */
export function judge(key: ScoreKey, value: number, target: number): { status: Status; words: string } {
  const gap = value - target
  if (key === 'side_mix') {
    const d = Math.abs(gap), dir = gap < 0 ? 'low' : 'high'
    return d <= 8 ? { status: 'ok', words: 'on target' } : d <= 18 ? { status: 'near', words: `a bit ${dir}` } : { status: 'off', words: `too ${dir}` }
  }
  return gap >= -5 ? { status: 'ok', words: 'on target' } : gap >= -15 ? { status: 'near', words: 'a bit low' } : { status: 'off', words: 'low' }
}
