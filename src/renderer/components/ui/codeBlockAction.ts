import { createContext } from 'react'
import type { LucideIcon } from 'lucide-react'

/** One more button a surface puts on its code blocks beside Copy code, given the block's text. */
export interface CodeBlockAction {
  label: string
  icon: LucideIcon
  run: (text: string) => void
}

export const CodeBlockActionContext = createContext<CodeBlockAction | null>(null)
