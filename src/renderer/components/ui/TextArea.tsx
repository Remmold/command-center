import { useState, type KeyboardEvent } from 'react'

interface Props {
  label: string
  value: string
  placeholder?: string
  rows?: number
  /** Called with the text on leaving the box, only when it changed; returns the text as kept, which the box then shows. */
  onCommit?: (value: string) => string | void
  /** Called with the text on every keystroke, for a box whose text is used before it is left. */
  onChange?: (value: string) => void
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void
  autoFocus?: boolean
}

/** A few lines of plain text that take effect on leaving the box. */
export function TextArea({ label, value, placeholder, rows = 5, onCommit, onChange, onKeyDown, autoFocus }: Props) {
  const [draft, setDraft] = useState(value)
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    setDraft(value)
  }
  return (
    <textarea
      aria-label={label}
      placeholder={placeholder}
      rows={rows}
      spellCheck={false}
      value={draft}
      autoFocus={autoFocus}
      onKeyDown={onKeyDown}
      onChange={(e) => {
        setDraft(e.target.value)
        onChange?.(e.target.value)
      }}
      onBlur={() => {
        if (draft === value || !onCommit) return
        const kept = onCommit(draft)
        if (typeof kept === 'string') setDraft(kept)
      }}
      className="w-full min-w-0 resize-y rounded border border-strong bg-input px-2 py-1 text-xs text-fg focus:border-focus focus:outline-none"
    />
  )
}
