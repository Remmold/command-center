import type { SessionProvider } from '../../../shared/types'

export interface ProviderControlVisibility {
  contextView: boolean
  subagents: boolean
  slashMenu: boolean
  accountSwitching: boolean
  remoteControl: boolean
  teleport: boolean
  thinkingToggle: boolean
}

/** Which Claude-only controls a session offers; Google sessions hide everything agy does not support. */
export function providerControls(provider: SessionProvider = 'claude'): ProviderControlVisibility {
  const isClaude = provider !== 'google'
  return {
    contextView: isClaude,
    subagents: isClaude,
    slashMenu: isClaude,
    accountSwitching: isClaude,
    remoteControl: isClaude,
    teleport: isClaude,
    thinkingToggle: isClaude
  }
}
