import { useEffect, useMemo, useState } from 'react'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import type { KanbanProjectStatus, KanbanState } from '../../../shared/kanban'
import { workspaceOptions } from '../../../shared/workspaceLabel'
import { useRepoIdentitiesStore } from '../../state/repoIdentitiesStore'
import { useWorkspacesStore } from '../../state/workspacesStore'
import { Button } from '../ui/Button'
import { DrawerList } from '../ui/Drawer'
import { ListItem, ListRowLabel, ListRowLines } from '../ui/ListRow'
import { NoticeLine } from '../ui/NoticeLine'
import { PageNote } from '../ui/Page'
import { Select } from '../ui/Select'
import { TextField } from '../ui/TextField'

const fetchTime = (iso: string): string => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function facts(p: KanbanProjectStatus): string {
  if (p.fetchedAt === null || p.cards === null) return p.lastRefreshAt ? 'never fetched' : 'not fetched yet'
  return `${p.cards} ${p.cards === 1 ? 'card' : 'cards'} · fetched ${fetchTime(p.fetchedAt)}`
}

function ProjectItem({ project, onRemove }: { project: KanbanProjectStatus; onRemove: () => void }) {
  return (
    <ListItem tooltip={project.file} detail={project.lastError && <PageNote tone="warning">{project.lastError}</PageNote>}>
      <ListRowLines
        primary={
          <>
            <ListRowLabel>{project.url}</ListRowLabel>
            <ListRowLabel tone="secondary">{project.workspaceLabel ?? 'workspace removed'}</ListRowLabel>
          </>
        }
        secondary={facts(project)}
      />
      <Button variant="ghost" onClick={onRemove} tooltip="Stop fetching this project and delete its snapshot file">
        <Trash2 size={12} />
        Remove
      </Button>
    </ListItem>
  )
}

/** The kanban projects the app snapshots through glab for the main chat (ADR 0012): add, remove, Refresh and each one's state. */
export function KanbanProjects() {
  const workspaces = useWorkspacesStore((s) => s.workspaces)
  const identities = useRepoIdentitiesStore((s) => s.identities)
  const options = useMemo(() => workspaceOptions(workspaces, identities).map(({ id, label }) => ({ value: id, label })), [workspaces, identities])
  const [state, setState] = useState<KanbanState | null>(null)
  const [url, setUrl] = useState('')
  const [chosen, setChosen] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pressed, setPressed] = useState(false)
  // Remounts the URL field to clear it after an add; a refused URL stays to be corrected.
  const [field, setField] = useState(0)
  const workspaceId = options.some((o) => o.value === chosen) ? chosen : (options[0]?.value ?? '')

  useEffect(() => window.api.kanban.onChanged(setState), [])
  // A workspace removed elsewhere turns its projects into "workspace removed".
  useEffect(() => {
    let live = true
    void window.api.kanban.state().then((s) => live && setState(s))
    return () => {
      live = false
    }
  }, [workspaces])

  const add = async (text: string) => {
    if (!text.trim() || !workspaceId) return
    const result = await window.api.kanban.add(text.trim(), workspaceId)
    if (!result.ok) return setError(result.error)
    setError(null)
    setState(result.state)
    setUrl('')
    setField((n) => n + 1)
  }
  const refresh = async () => {
    setPressed(true)
    try {
      setState(await window.api.kanban.refresh())
    } finally {
      setPressed(false)
    }
  }
  const refreshing = pressed || state?.refreshing === true
  const projects = state?.projects ?? []

  return (
    <>
      <DrawerList>
        {projects.map((p) => (
          <ProjectItem key={p.url} project={p} onRemove={() => void window.api.kanban.remove(p.url).then(setState)} />
        ))}
        <ListItem>
          <TextField key={field} keepOnSubmit label="kanban project URL" placeholder="GitLab project URL, e.g. https://gitlab.example.com/group/kanban-board" onChange={setUrl} onSubmit={(v) => void add(v)} />
          <Select label="kanban project workspace" options={options} value={workspaceId} onChange={setChosen} disabled={options.length === 0} />
          <Button variant="secondary" onClick={() => void add(url)} disabled={!url.trim() || !workspaceId} tooltip="List this GitLab project for the kanban snapshot">
            <Plus size={12} />
            Add
          </Button>
          <Button variant="secondary" onClick={() => void refresh()} disabled={projects.length === 0} tooltip="Fetch every listed project now; during a running refresh, waits for it">
            <RefreshCw size={12} />
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </Button>
        </ListItem>
      </DrawerList>
      {error && <NoticeLine tone="warning">{error}</NoticeLine>}
      <PageNote>
        Kanban projects: the app reads GitLab only through glab, read-only, and writes a snapshot the main chat may read. Log glab in once with{' '}
        <code>glab auth login --hostname &lt;host&gt;</code> and a personal access token that has only the read_api scope.
      </PageNote>
    </>
  )
}
