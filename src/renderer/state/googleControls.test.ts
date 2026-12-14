import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GOOGLE_USAGE_PROFILE_ID, type CliModel, type SessionInit } from '../../shared/types'
import { providerControls } from '../components/chat/providerControls'
import { useModelStore } from './modelStore'
import { availableModesForProvider } from './permissionModes'

const CLAUDE_MODELS: CliModel[] = [
  {
    value: 'default',
    resolvedModel: 'claude-opus-5-5',
    displayName: 'Default',
    description: '',
    supportsEffort: true,
    supportedEffortLevels: ['low', 'medium', 'high'],
    supportsAutoMode: true
  }
]

const GOOGLE_MODELS: CliModel[] = [
  {
    value: 'gemini-4-neon',
    resolvedModel: 'gemini-4-neon-high',
    displayName: 'Gemini 4 Neon',
    description: '',
    supportsEffort: true,
    supportedEffortLevels: ['low', 'medium', 'high', 'xhigh'],
    supportsAutoMode: true
  },
  {
    value: 'claude-opus-5-5',
    resolvedModel: 'claude-opus-5-5-high',
    displayName: 'Claude Opus 5.5',
    description: '',
    supportsEffort: true,
    supportedEffortLevels: ['low', 'medium', 'high'],
    supportsAutoMode: true
  }
]

describe('Google pickers and hidden Claude-only controls', () => {
  beforeEach(() => {
    useModelStore.setState({
      settingsByProfile: {},
      cachedModels: CLAUDE_MODELS,
      googleModels: [],
      defaultByProfile: { default: 'claude-opus-5-5' },
      modelsByProfile: { default: CLAUDE_MODELS },
      applied: {},
      initialized: false
    })
  })

  it('offers Default, Accept edits, Auto, Plan for Google and never offers Bypass', () => {
    expect(availableModesForProvider('google', { current: 'default', autoAvailable: false, bypassAvailable: true })).toEqual([
      'default',
      'acceptEdits',
      'auto',
      'plan'
    ])
    expect(availableModesForProvider('claude', { current: 'default', autoAvailable: true, bypassAvailable: true })).toContain(
      'bypassPermissions'
    )
  })

  it('keeps Google model init separate and never calls Claude readDefaults or saveDefaults', async () => {
    const readDefaults = vi.fn().mockResolvedValue({ effortByModel: {} })
    const saveDefaults = vi.fn().mockResolvedValue({ ok: true })
    let initCb: ((env: { paneId: string; profileId: string; init: SessionInit }) => void) | undefined
    vi.stubGlobal('window', {
      api: {
        claude: {
          readDefaults,
          saveDefaults,
          control: vi.fn().mockResolvedValue({ ok: true, response: { applied: { model: 'gemini-4-neon', effort: 'high' } } }),
          onInit: (cb: typeof initCb) => {
            initCb = cb
            return () => {}
          },
          onExit: () => () => {}
        }
      }
    })

    useModelStore.getState().init()
    readDefaults.mockClear()

    initCb?.({
      paneId: 'g1',
      profileId: GOOGLE_USAGE_PROFILE_ID,
      init: {
        models: GOOGLE_MODELS,
        account: null,
        commands: [],
        permissionMode: 'default',
        remoteControl: { available: false, autoStart: false }
      }
    })

    await Promise.resolve()
    const state = useModelStore.getState()
    expect(state.googleModels.map((m) => m.value)).toEqual(['gemini-4-neon', 'claude-opus-5-5'])
    // Claude's cached model list and settings.json defaults are completely untouched.
    expect(state.cachedModels).toEqual(CLAUDE_MODELS)
    expect(readDefaults).not.toHaveBeenCalled()
    expect(saveDefaults).not.toHaveBeenCalled()
  })

  it('hides context view, subagent view, slash menu, account switching, remote control, and teleport only in Google sessions', () => {
    expect(providerControls('google')).toEqual({
      contextView: false,
      subagents: false,
      slashMenu: false,
      accountSwitching: false,
      remoteControl: false,
      teleport: false,
      thinkingToggle: false
    })
    expect(providerControls('claude')).toEqual({
      contextView: true,
      subagents: true,
      slashMenu: true,
      accountSwitching: true,
      remoteControl: true,
      teleport: true,
      thinkingToggle: true
    })
  })
})
