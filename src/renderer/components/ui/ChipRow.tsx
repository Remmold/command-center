import type { ReactNode } from 'react'

/** A single wrapping row of small one-click buttons, named for screen readers. */
export function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="toolbar" aria-label={label} className="flex flex-wrap gap-1">
      {children}
    </div>
  )
}

export function Chip({ children, tooltip, onClick }: { children: ReactNode; tooltip?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      title={tooltip}
      onClick={onClick}
      onMouseDown={(e) => e.preventDefault()}
      className="max-w-[16rem] truncate rounded-full border border-strong px-2 py-0.5 text-[11px] text-muted hover:bg-list-hover hover:text-fg focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
    >
      {children}
    </button>
  )
}
