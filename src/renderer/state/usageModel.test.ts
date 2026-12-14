import { describe, expect, it } from 'vitest'
import { GOOGLE_USAGE_PROFILE_ID, type AccountProfile, type ProfileUsage } from '../../shared/types'
import { googleUsageEntry, headerUsage, resetAt, resetIn, updatedText, usageEntries } from './usageModel'

const NOW = Date.parse('2026-11-21T20:00:00Z')
const MIN = 60_000
const UTC = 'UTC'

const profile = (id: string, name: string, loggedIn = true): AccountProfile => ({ id, name, configDir: `C:/p/${id}`, loggedIn, adopted: false })

const usage = (over: Partial<ProfileUsage> = {}): ProfileUsage => ({
  profileId: 'default',
  loggedIn: true,
  account: { email: 'me@example.com', organization: 'Org', subscriptionType: 'Claude Ultra' },
  updatedAt: NOW - 2 * MIN,
  refreshing: false,
  ...over
})

describe('reset formatting', () => {
  it('counts down to a reset in hours and minutes', () => {
    expect(resetIn(NOW + 130 * MIN, NOW)).toBe('2h 10m')
    expect(resetIn(NOW + 45 * MIN, NOW)).toBe('45m')
    expect(resetIn(NOW + 3 * 24 * 60 * MIN, NOW)).toBe('3d')
    expect(resetIn(NOW - MIN, NOW)).toBe('now')
  })

  it("words a reset the extension's way: a time today, a day and time for weekly windows", () => {
    expect(resetAt(NOW + 30_000, NOW, false, UTC)).toBe('soon')
    expect(resetAt(NOW + 3 * 60 * MIN, NOW, false, UTC)).toBe('at 11:00 PM')
    expect(resetAt(Date.parse('2026-11-23T22:59:59.860Z'), NOW, true, UTC)).toBe('Mon, Nov 23 at 10:59 PM')
    expect(resetAt(Date.parse('2027-01-04T09:00:00Z'), NOW, true, UTC)).toBe('Mon, Jan 4, 2027 at 9:00 AM')
  })

  it('says how long ago the numbers were read', () => {
    expect(updatedText(NOW - 10_000, NOW)).toBe('Updated just now')
    expect(updatedText(NOW - 2 * MIN, NOW)).toBe('Updated 2 min ago')
    expect(updatedText(null, NOW)).toBe('Not updated yet')
  })
})

describe('usageEntries', () => {
  it('labels each profile with its short name, keeps email and plan, and shows only the windows that came back', () => {
    const [entry] = usageEntries({
      profiles: [profile('default', 'Personal')],
      usage: { default: usage({ sevenDay: { utilization: 69, resetsAt: Date.parse('2026-11-23T23:00:00Z') } }) },
      activeProfileId: null,
      now: NOW,
      timeZone: UTC
    })
    expect(entry.label).toBe('Personal')
    expect(entry.email).toBe('me@example.com')
    expect(entry.plan).toBe('Claude Ultra')
    expect(entry.state).toBe('ready')
    expect(entry.bars).toEqual([
      {
        key: 'sevenDay',
        label: 'Weekly (7 day)',
        percent: 69,
        tone: 'ok',
        resetText: 'Mon, Nov 23 at 11:00 PM',
        elapsed: 69,
        pace: { ahead: false, by: 0, text: 'on track' },
        paceNote: '69% of the week passed · on track',
        line: { head: 'Week 69%', verdict: 'on track', reset: 'resets Mon 23:00' },
        tooltip: 'Weekly (7 day): 69% used · 69% of the week passed · on track · resets Mon 23:00'
      }
    ])
  })

  it('words the 5-hour tooltip as a countdown and warns from 80%', () => {
    const [entry] = usageEntries({
      profiles: [profile('default', 'Default')],
      usage: { default: usage({ fiveHour: { utilization: 83.6, resetsAt: NOW + 130 * MIN } }) },
      activeProfileId: null,
      now: NOW,
      timeZone: UTC
    })
    expect(entry.bars[0]).toMatchObject({
      label: 'Session (5hr)',
      percent: 83,
      tone: 'warn',
      resetText: 'at 10:10 PM',
      elapsed: 56,
      pace: { ahead: true, by: 27, text: 'ahead of pace by 27%' },
      tooltip: 'Session (5hr): 83% used · 56% of the 5 hours passed · ahead of pace by 27% · resets in 2h 10m',
      line: { head: '5h 83%', verdict: 'ahead of pace by 27%', reset: 'resets 22:10' }
    })
  })

  it('has no time-passed line for a window without a reset time', () => {
    const [entry] = usageEntries({
      profiles: [profile('default', 'Default')],
      usage: { default: usage({ sevenDay: { utilization: 10, resetsAt: null } }) },
      activeProfileId: null,
      now: NOW,
      timeZone: UTC
    })
    expect(entry.bars[0]).toMatchObject({ elapsed: null, pace: null, tooltip: 'Weekly (7 day): 10% used', line: { head: 'Week 10%', verdict: null, reset: null } })
  })

  it('falls back to the profile name, marks a profile without credentials, and highlights the one on screen', () => {
    const entries = usageEntries({
      profiles: [profile('default', 'Default'), profile('work', 'Work', false), profile('new', 'New')],
      usage: { default: usage({ account: null, updatedAt: null, error: 'boom' }) },
      activeProfileId: 'new',
      now: NOW,
      timeZone: UTC
    })
    expect(entries.map((e) => [e.label, e.plan, e.state, e.highlighted])).toEqual([
      ['Default', null, 'error', false],
      ['Work', null, 'not-logged-in', false],
      ['New', null, 'loading', true]
    ])
  })

  it('treats a profile the CLI reports as logged out as not logged in', () => {
    const [entry] = usageEntries({
      profiles: [profile('default', 'Default')],
      usage: { default: usage({ loggedIn: false, account: null }) },
      activeProfileId: null,
      now: NOW,
      timeZone: UTC
    })
    expect(entry.state).toBe('not-logged-in')
  })

  it("trusts the usage service's newer read over a stale profile list after a login", () => {
    const [entry] = usageEntries({
      profiles: [profile('work', 'Work', false)],
      usage: { work: usage({ profileId: 'work' }) },
      activeProfileId: null,
      now: NOW,
      timeZone: UTC
    })
    expect(entry.state).toBe('ready')
  })
})

describe('googleUsageEntry', () => {
  it('returns null when Google usage is absent or logged out', () => {
    expect(googleUsageEntry(undefined, NOW, false, UTC)).toBeNull()
    expect(googleUsageEntry(usage({ profileId: GOOGLE_USAGE_PROFILE_ID, loggedIn: false }), NOW, false, UTC)).toBeNull()
  })

  it('builds group bars with percent used and optional reset times, and preserves stale error marks', () => {
    const entry = googleUsageEntry(
      {
        profileId: GOOGLE_USAGE_PROFILE_ID,
        provider: 'google',
        loggedIn: true,
        account: null,
        groups: [
          {
            name: 'Gemini Models',
            fiveHour: { utilization: 25, resetsAt: NOW + 120 * MIN },
            sevenDay: { utilization: 60, resetsAt: Date.parse('2026-11-23T23:00:00Z') }
          },
          {
            name: 'Claude and GPT models',
            fiveHour: { utilization: 10, resetsAt: null },
            sevenDay: { utilization: 40, resetsAt: null }
          }
        ],
        updatedAt: NOW - 2 * MIN,
        refreshing: false,
        error: 'malformed agy usage reply'
      },
      NOW,
      false,
      UTC
    )
    expect(entry).not.toBeNull()
    expect(entry!.label).toBe('Google')
    expect(entry!.state).toBe('ready')
    expect(entry!.error).toBe('malformed agy usage reply')
    expect(entry!.groups?.map((g) => g.name)).toEqual(['Gemini Models', 'Claude and GPT models'])
    expect(entry!.groups?.[0].bars.map((b) => [b.key, b.percent, b.resetText !== null])).toEqual([
      ['fiveHour', 25, true],
      ['sevenDay', 60, true]
    ])
    expect(entry!.groups?.[1].bars.map((b) => [b.key, b.percent, b.resetText])).toEqual([
      ['fiveHour', 10, null],
      ['sevenDay', 40, null]
    ])
    // Summary bars for the compact strip reflect the highest utilization per window across groups.
    expect(entry!.bars.map((b) => [b.key, b.percent])).toEqual([
      ['fiveHour', 25],
      ['sevenDay', 60]
    ])
  })
})

describe('headerUsage', () => {
  const HOUR = 60 * MIN
  const DAY = 24 * HOUR
  const header = (fiveHour: number | null, sevenDay: number | null, fiveHourResetIn = 4 * HOUR, weekResetIn = 5 * DAY) => {
    const [entry] = usageEntries({
      profiles: [profile('default', 'Personal')],
      usage: {
        default: usage({
          ...(fiveHour === null ? {} : { fiveHour: { utilization: fiveHour, resetsAt: NOW + fiveHourResetIn } }),
          ...(sevenDay === null ? {} : { sevenDay: { utilization: sevenDay, resetsAt: NOW + weekResetIn } })
        })
      },
      activeProfileId: null,
      now: NOW,
      timeZone: UTC
    })
    return headerUsage(entry)
  }

  it('shows the weekly figure in a neutral colour while both windows are on track', () => {
    expect(header(10, 23)).toMatchObject({ key: 'sevenDay', percent: 23, prefix: null, tone: 'neutral' })
  })

  it('shows the 5-hour figure with a 5h prefix when it is the binding window', () => {
    expect(header(40, 23)).toMatchObject({ key: 'fiveHour', percent: 40, prefix: '5h' })
    expect(header(23, 23)).toMatchObject({ key: 'sevenDay', percent: 23, prefix: null })
    expect(header(40, null)).toMatchObject({ key: 'fiveHour', prefix: '5h' })
  })

  it('turns amber when the shown window is ahead of pace, and red from 90% of the limit', () => {
    expect(header(40, 23)?.tone).toBe('ahead')
    expect(header(null, 50, 0, 6 * DAY)?.tone).toBe('ahead')
    expect(header(null, 89, 0, DAY / 2)?.tone).toBe('neutral')
    expect(header(null, 90, 0, DAY / 2)?.tone).toBe('limit')
    expect(header(10, 96)?.tone).toBe('limit')
  })

  it('lists both windows with their pace verdict and reset time, and the email, on hover', () => {
    expect(header(10, 23)?.tooltip).toBe(
      [
        'Personal · Claude Ultra',
        'me@example.com',
        'Session (5hr): 10% used · 19% of the 5 hours passed · on track · resets in 4h',
        'Weekly (7 day): 23% used · 28% of the week passed · on track · resets Thu 20:00'
      ].join('\n')
    )
  })

  it('is nothing without readings', () => {
    expect(header(null, null)).toBeNull()
  })
})
