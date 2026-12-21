import { useEffect, useMemo, useRef } from 'react'
import { GOOGLE_USAGE_PROFILE_ID } from '../../shared/types'
import { useMenu } from '../hooks/useMenu'
import { useMinuteClock } from '../hooks/useMinuteClock'
import { googleUsageEntry, type UsageEntry } from '../state/usageModel'
import { useUsageEntries } from '../state/useUsageEntries'
import { useUsageStore } from '../state/usageStore'
import { useProfilesStore } from '../state/profilesStore'
import { findSessionByPane, useProjectViewsStore } from '../state/projectViewsStore'
import { useViewStore } from '../state/viewStore'
import { useChatPairStore } from '../state/chatPairStore'
import { chatKey, useChatAccountStore } from '../state/chatAccountStore'
import { useAccountColor } from '../state/useAccountColor'
import { AccentDot } from './ui/AccentDot'
import { useUsagePopoverStore } from '../state/usagePopoverStore'
import { AccountUsagePanel, UsageMeters } from './AccountUsage'
import { Popover } from './ui/Popover'
import { TitleBarButton } from './ui/TitleBarButton'
import { TwoLineLabel } from './ui/TwoLineLabel'

/** The account the focused chat in Work runs on, as its header resolved it; null with no chat focused. */
function useFocusedChatAccount(): string | null {
  const view = useViewStore((s) => s.view)
  const focused = useChatPairStore((s) => s.pair.halves[s.pair.focused] ?? null)
  const focusedProvider = useProjectViewsStore((s) =>
    focused?.kind === 'hosted' ? findSessionByPane(s, focused.paneId)?.session.provider : undefined
  )
  const profileId = useChatAccountStore((s) => (focused ? (s.byChat[chatKey(focused)] ?? null) : null))
  if (view !== 'work') return null
  if (focusedProvider === 'google') return GOOGLE_USAGE_PROFILE_ID
  return profileId
}

/** The focused chat's entry shrinks last. The others go down to dot and bars, or in a narrow window to just the dot. */
const entryWidth = (entry: UsageEntry): string => (entry.highlighted ? 'min-w-24' : 'min-w-24 shrink-[50] max-[960px]:min-w-8')

/**
 * Every account profile with its plan-limit bars; the focused chat's account is ringed and the others dimmed.
 * The only part of the title bar that gives way in a narrow window, so Settings always stays in reach.
 */
export function UsageStrip() {
  const loadProfiles = useProfilesStore((s) => s.load)
  const now = useMinuteClock()
  const activeAccount = useFocusedChatAccount()
  const claudeEntries = useUsageEntries(activeAccount, now)
  const googleRaw = useUsageStore((s) => s.byProfile[GOOGLE_USAGE_PROFILE_ID])
  const googleEntry = useMemo(
    () => googleUsageEntry(googleRaw, now, activeAccount === GOOGLE_USAGE_PROFILE_ID),
    [googleRaw, now, activeAccount]
  )
  const entries = useMemo(() => (googleEntry ? [...claudeEntries, googleEntry] : claudeEntries), [claudeEntries, googleEntry])

  useEffect(() => {
    void loadProfiles()
  }, [loadProfiles])

  if (entries.length === 0) return null
  const target = (entries.find((e) => e.highlighted) ?? entries[0]).profileId
  return (
    <ul aria-label="usage per account profile" className="flex h-full min-w-0 items-stretch overflow-hidden border-l border-subtle">
      {entries.map((entry) => (
        <li key={entry.profileId} className={`flex ${entryWidth(entry)}`}>
          <UsageStripEntry entry={entry} now={now} opensOnRequest={entry.profileId === target} dimmed={!entry.highlighted && entries.some((e) => e.highlighted)} />
        </li>
      ))}
    </ul>
  )
}

function stripNote(entry: UsageEntry): string | null {
  if (entry.state === 'not-logged-in') return 'not logged in'
  return entry.plan
}

function UsageStripEntry({ entry, now, opensOnRequest, dimmed }: { entry: UsageEntry; now: number; opensOnRequest: boolean; dimmed: boolean }) {
  const menu = useMenu()
  const color = useAccountColor(entry.profileId)
  const loadProfiles = useProfilesStore((s) => s.load)
  const request = useUsagePopoverStore((s) => s.nonce)
  const seen = useRef(request)
  const { show } = menu

  useEffect(() => {
    if (request === seen.current) return
    seen.current = request
    if (!opensOnRequest) return
    void loadProfiles()
    show()
  }, [request, opensOnRequest, loadProfiles, show])

  const toggle = () => {
    if (!menu.open) void loadProfiles()
    menu.toggle()
  }

  const detailLines =
    entry.groups && entry.groups.length > 0
      ? entry.groups.flatMap((g) => [g.name, ...g.bars.map((b) => `  ${b.tooltip}`)])
      : entry.bars.map((b) => b.tooltip)
  const tooltip = [entry.email ? `${entry.label} · ${entry.email}` : entry.label, ...detailLines].join('\n')
  return (
    <>
      <TitleBarButton
        ref={menu.setAnchor}
        onClick={toggle}
        label={`Account & usage for ${entry.label}`}
        tooltip={tooltip}
        pressed={menu.open}
        current={entry.highlighted}
        dimmed={dimmed}
        accent={color}
        shrinks
      >
        <AccentDot color={color} />
        <TwoLineLabel primary={entry.label} secondary={stripNote(entry)} />
        <span className={entry.highlighted ? 'shrink-0' : 'shrink-0 max-[960px]:hidden'}>
          <UsageMeters entry={entry} />
        </span>
      </TitleBarButton>
      <Popover open={menu.open} onClose={menu.close} anchor={menu.anchor} align="end" width={320} label="Account & Usage">
        <AccountUsagePanel entry={entry} now={now} />
      </Popover>
    </>
  )
}
