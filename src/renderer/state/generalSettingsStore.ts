import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { VideoFps, VideoTranscription } from '../../shared/video'
import { DEFAULT_QUICK_REPLIES } from './quickReplies'

interface GeneralSettingsState {
  /** The extension's `claudeCode.allowDangerouslySkipPermissions`; applies to sessions started from then on. */
  allowDangerouslySkipPermissions: boolean
  setAllowDangerouslySkipPermissions: (allow: boolean) => void
  /** The extension's `claudeCode.useCtrlEnterToSend`: Ctrl+Enter sends and Enter adds a line. */
  useCtrlEnterToSend: boolean
  setUseCtrlEnterToSend: (on: boolean) => void
  /** The extension's `claudeCode.promptSuggestions`; applies to chats started from then on. */
  promptSuggestions: boolean
  setPromptSuggestions: (on: boolean) => void
  /** Whether a video's speech is transcribed; asked on the first video with sound. */
  videoTranscription: VideoTranscription
  setVideoTranscription: (value: VideoTranscription) => void
  /** How densely the next attached video is sampled: the last rate picked on a video. */
  videoFps: VideoFps
  setVideoFps: (fps: VideoFps) => void
  /** The prompts shown as one-click buttons above every chat's input; empty hides the row. */
  quickReplies: readonly string[]
  setQuickReplies: (replies: readonly string[]) => void
}

export const useGeneralSettingsStore = create<GeneralSettingsState>()(
  persist(
    (set) => ({
      allowDangerouslySkipPermissions: false,
      setAllowDangerouslySkipPermissions: (allow) => set({ allowDangerouslySkipPermissions: allow }),
      useCtrlEnterToSend: false,
      setUseCtrlEnterToSend: (on) => set({ useCtrlEnterToSend: on }),
      promptSuggestions: true,
      setPromptSuggestions: (on) => set({ promptSuggestions: on }),
      videoTranscription: 'ask',
      setVideoTranscription: (value) => set({ videoTranscription: value }),
      videoFps: 'auto',
      setVideoFps: (fps) => set({ videoFps: fps }),
      quickReplies: DEFAULT_QUICK_REPLIES,
      setQuickReplies: (replies) => set({ quickReplies: replies })
    }),
    { name: 'command-center.general-settings', storage: createJSONStorage(() => localStorage) }
  )
)
