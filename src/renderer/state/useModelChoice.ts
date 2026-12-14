import { useEffect, useMemo } from 'react'
import { DEFAULT_PROVIDER, type ModelDefaults, type SessionProvider } from '../../shared/types'
import type { ClaudeChatSession } from './projectViewsStore'
import { defaultsOf, useModelStore } from './modelStore'
import { currentChoice, type ModelChoice } from './modelPicker'
import { useSessionInit, useSessionInitStore } from './sessionInitStore'

const EMPTY_DEFAULTS: ModelDefaults = { effortByModel: {} }

/** `workspaceProfileId` names the account a chat not yet started will run on. */
export function useModelChoice(
  paneId: string,
  session: Pick<ClaudeChatSession, 'model' | 'effort'>,
  workspaceProfileId: string | undefined,
  provider: SessionProvider = DEFAULT_PROVIDER
): ModelChoice {
  const isGoogle = provider === 'google'
  const init = useSessionInit(paneId)
  const cachedClaudeModels = useModelStore((s) => s.cachedModels)
  const cachedGoogleModels = useModelStore((s) => s.googleModels)
  const cachedModels = isGoogle ? cachedGoogleModels : cachedClaudeModels
  const applied = useModelStore((s) => s.applied[paneId])
  const profileId = useSessionInitStore((s) => s.processByPane[paneId]?.profileId) ?? workspaceProfileId
  const claudeDefaults = useModelStore((s) => defaultsOf(s.settingsByProfile, profileId))
  const loaded = useModelStore((s) => isGoogle || profileId === undefined || profileId in s.settingsByProfile)
  useEffect(() => {
    if (!loaded && profileId) void useModelStore.getState().loadDefaults(profileId)
  }, [loaded, profileId])
  const knownDefault = useModelStore((s) => (!isGoogle && profileId ? s.defaultByProfile[profileId] : undefined))
  const own = init?.models
  const { model, effort } = session
  const defaults = isGoogle ? EMPTY_DEFAULTS : claudeDefaults
  const effectiveModel = isGoogle ? (model ?? applied?.model ?? own?.[0]?.value ?? cachedGoogleModels[0]?.value) : model
  // One object while its inputs stay the same, so the chat's footer does not redraw on every render.
  return useMemo(
    () => currentChoice({ own, cachedModels, knownDefault, defaults, session: { model: effectiveModel, effort }, applied }),
    [own, cachedModels, knownDefault, defaults, effectiveModel, effort, applied]
  )
}
