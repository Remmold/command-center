import { describe, expect, it } from 'vitest'
import { showOnlyFeature, timeAgo, toggleFeatureFilter } from './nowBuilding'

const HOUR = 60 * 60 * 1000
const NOW = 1_800_000_000_000

describe('now building: clicking a row', () => {
  const empty = { repoGroupKeys: [], featureKeys: [], search: 'x' }

  it('filters the board to that feature, and clears the filter when clicked again', () => {
    const on = toggleFeatureFilter(empty, 'git:fs', 'git:fs/combat')
    expect(on).toEqual({ repoGroupKeys: [], featureKeys: ['git:fs/combat'], search: 'x' })
    expect(toggleFeatureFilter(on, 'git:fs', 'git:fs/combat')).toEqual(empty)
  })

  it('replaces another feature filter, and drops a repo filter that would hide the feature', () => {
    const other = { repoGroupKeys: ['git:agon'], featureKeys: ['git:agon/x', 'git:agon/y'], search: '' }
    expect(toggleFeatureFilter(other, 'git:fs', 'git:fs/combat')).toEqual({
      repoGroupKeys: [],
      featureKeys: ['git:fs/combat'],
      search: ''
    })
    const sameRepo = { repoGroupKeys: ['git:fs'], featureKeys: [], search: '' }
    expect(toggleFeatureFilter(sameRepo, 'git:fs', 'git:fs/combat').repoGroupKeys).toEqual(['git:fs'])
  })

  it('from the Dashboard always shows that feature, clearing a search that could hide its tickets', () => {
    const on = { repoGroupKeys: ['git:agon'], featureKeys: ['git:fs/combat'], search: 'boss' }
    expect(showOnlyFeature(on, 'git:fs', 'git:fs/combat')).toEqual({ repoGroupKeys: [], featureKeys: ['git:fs/combat'], search: '' })
  })
})

describe('time ago', () => {
  it.each([
    [0, 'just now'],
    [59_000, 'just now'],
    [-5 * 60_000, 'just now'],
    [60_000, '1m ago'],
    [2 * 60_000 + 59_000, '2m ago'],
    [59 * 60_000, '59m ago'],
    [HOUR, '1h ago'],
    [3 * HOUR + 59 * 60_000, '3h ago'],
    [23 * HOUR, '23h ago'],
    [24 * HOUR, '1d ago'],
    [9 * 24 * HOUR, '9d ago']
  ])('%i ms ago reads %s', (age, label) => {
    expect(timeAgo(NOW - age, NOW)).toBe(label)
  })
})
