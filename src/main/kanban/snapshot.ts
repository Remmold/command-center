/** At most this many cards per snapshot file, the most recently updated. */
export const MAX_CARDS = 300
/** A card's description is cut after this many characters. */
export const MAX_DESCRIPTION = 4000

export interface KanbanCard {
  title: string
  reference: string
  webUrl: string
  open: boolean
  updatedAt: string
  closedAt: string | null
  labels: string[]
  assignees: string[]
  milestone: string | null
  parent: { reference: string; title: string } | null
  mergeRequests: { reference: string; title: string; state: string }[]
  description: string
}

type Json = Record<string, unknown>

const obj = (v: unknown): Json => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const nodes = (v: unknown): Json[] => {
  const list = obj(v).nodes
  return Array.isArray(list) ? list.map(obj) : []
}
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** The cards of one page of `workItems` nodes; a node without a reference is skipped. */
export function cardsFrom(items: readonly unknown[]): KanbanCard[] {
  return items.flatMap((raw): KanbanCard[] => {
    const item = obj(raw)
    if (!str(item.reference)) return []
    const widgets = Array.isArray(item.widgets) ? item.widgets.map(obj) : []
    const widget = (key: string): Json | undefined => widgets.find((w) => key in w)
    const parent = obj(widget('parent')?.parent)
    const milestone = obj(widget('milestone')?.milestone)
    return [
      {
        title: oneLine(str(item.title)),
        reference: str(item.reference),
        webUrl: str(item.webUrl),
        open: str(item.state).toUpperCase() !== 'CLOSED',
        updatedAt: str(item.updatedAt),
        closedAt: str(item.closedAt) || null,
        labels: nodes(widget('labels')?.labels).map((l) => str(l.title)).filter(Boolean),
        assignees: nodes(widget('assignees')?.assignees).map((a) => str(a.username)).filter(Boolean),
        milestone: str(milestone.title) || null,
        parent: str(parent.reference) ? { reference: str(parent.reference), title: oneLine(str(parent.title)) } : null,
        mergeRequests: nodes(widget('relatedMergeRequests')?.relatedMergeRequests).map((m) => ({
          reference: str(m.reference),
          title: oneLine(str(m.title)),
          state: str(m.state)
        })),
        description: str(widget('description')?.description)
      }
    ]
  })
}

/** The label of each label list of the project's first board, in board order. */
export function columnsFrom(project: unknown): string[] {
  const board = nodes(obj(project).boards)[0]
  const lists = nodes(board?.lists)
    .map((l, i) => ({ label: str(obj(l.label).title), position: typeof l.position === 'number' ? l.position : null, i }))
    .filter((l) => l.label !== '' && l.position !== null)
  lists.sort((a, b) => (a.position as number) - (b.position as number) || a.i - b.i)
  return [...new Set(lists.map((l) => l.label))]
}

/** The first board list, in board order, whose label the card carries; else Open or Closed. */
function columnOf(card: KanbanCard, columns: readonly string[]): string {
  return columns.find((c) => card.labels.includes(c)) ?? (card.open ? 'Open' : 'Closed')
}

const time = (iso: string): number => {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : t
}

const listOr = (items: readonly string[]): string => (items.length === 0 ? 'none' : items.join(', '))

/** A fence longer than any backtick run inside the text, so a description can never close it. */
function fenced(text: string): string[] {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((r) => r.length))
  const fence = '`'.repeat(Math.max(4, longest + 1))
  return [`${fence}markdown`, text, fence]
}

function cardBlock(card: KanbanCard): string[] {
  const lines = [
    `### ${card.reference} ${card.title}`,
    `- State: ${card.open ? 'open' : 'closed'}`,
    `- URL: ${card.webUrl}`,
    `- Labels: ${listOr(card.labels)}`,
    `- Assignees: ${listOr(card.assignees)}`,
    `- Milestone: ${card.milestone ?? 'none'}`,
    `- Parent: ${card.parent ? `${card.parent.reference} ${card.parent.title}` : 'none'}`,
    `- Merge requests: ${listOr(card.mergeRequests.map((m) => `${m.reference} ${m.title} (${m.state})`))}`,
    `- Updated: ${card.updatedAt}`
  ]
  if (!card.open && card.closedAt) lines.push(`- Closed: ${card.closedAt}`)
  lines.push('')
  const description = card.description.trim()
  if (description === '') lines.push('No description.', '')
  else {
    const cut = description.length > MAX_DESCRIPTION
    lines.push(...fenced(cut ? description.slice(0, MAX_DESCRIPTION) : description), '')
    if (cut) lines.push(`(Description cut at 4,000 characters.)`, '')
  }
  return lines
}

export interface SnapshotFacts {
  url: string
  workspaceLabel: string | null
  /** ISO time of the last good fetch; null before the first. */
  fetchedAt: string | null
  /** The whole `Last refresh: ...` line. */
  lastRefresh: string
  /** Null when no good fetch has happened yet. */
  cards: readonly KanbanCard[] | null
  columns: readonly string[]
}

/** A kanban project's snapshot file: the header, then its cards by column in board order, then Open and Closed. */
export function renderSnapshot(facts: SnapshotFacts): string {
  const all = [...(facts.cards ?? [])].sort((a, b) => time(b.updatedAt) - time(a.updatedAt))
  const kept = all.slice(0, MAX_CARDS)
  const lines = [
    `# Kanban snapshot: ${facts.url}`,
    `Workspace: ${facts.workspaceLabel ?? 'workspace removed'}`,
    `Fetched: ${facts.fetchedAt ?? 'never'}`,
    facts.lastRefresh
  ]
  if (facts.cards !== null) lines.push(`Cards: ${kept.length}`)
  lines.push('')
  lines.push(
    'A read-only copy of this GitLab project, made by Command Center through glab: open cards and cards closed in the last 30 days. It is not the live board; name the Fetched time when you plan from it.',
    ''
  )
  if (facts.cards === null) {
    lines.push('No cards fetched yet.', '')
    return lines.join('\n')
  }
  if (all.length > kept.length) lines.push(`${all.length - kept.length} cards left out: only the ${MAX_CARDS} most recently updated are listed.`, '')
  if (kept.length === 0) lines.push('No cards.', '')
  const order = [...new Set([...facts.columns, 'Open', 'Closed'])]
  for (const column of order) {
    const cards = kept.filter((c) => columnOf(c, facts.columns) === column)
    if (cards.length === 0) continue
    lines.push(`## ${column}`, '')
    for (const card of cards) lines.push(...cardBlock(card))
  }
  return lines.join('\n')
}
