import { useMemo, useState, type KeyboardEvent } from 'react'
import { STATUS_LABEL } from '../../../shared/needsYou'
import { broadcastResult, broadcastTargets } from '../../state/broadcast'
import { useGeneralSettingsStore } from '../../state/generalSettingsStore'
import { findSessionByPane, useProjectViewsStore } from '../../state/projectViewsStore'
import { sessionList } from '../../state/sessionList'
import { sendToChat } from '../../state/startRequests'
import { useToastStore } from '../../state/toastStore'
import { useSessionSources } from '../../state/workSessions'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Checkbox'
import { Chip, ChipRow } from '../ui/ChipRow'
import { Dialog, DialogActions } from '../ui/Dialog'
import { PageNote } from '../ui/Page'
import { TextArea } from '../ui/TextArea'

/** One prompt to several live sessions at once, e.g. "status?" to every job, or "pause at the next safe point" before an update. */
export function SendToSessionsDialog({ onClose }: { onClose: () => void }) {
  const sources = useSessionSources()
  const quickReplies = useGeneralSettingsStore((s) => s.quickReplies)
  // Taken once on open, so a session changing status does not untick or tick it under the cursor.
  const [targets] = useState(() => broadcastTargets(sessionList({ ...sources, search: '' })))
  const [ticked, setTicked] = useState(() => new Set(targets.filter((t) => t.ticked).map((t) => t.row.paneId)))
  const [text, setText] = useState('')
  const chosen = useMemo(() => targets.filter((t) => ticked.has(t.row.paneId)), [targets, ticked])

  const send = (prompt: string): void => {
    const trimmed = prompt.trim()
    // A session closed since the dialog opened would leave its send waiting for good.
    const views = useProjectViewsStore.getState()
    const open = chosen.filter((t) => findSessionByPane(views, t.row.paneId))
    if (!trimmed || open.length === 0) return
    onClose()
    void Promise.all(open.map(async (t) => ({ title: t.row.title, reached: await sendToChat(t.row.paneId, trimmed) }))).then((sent) =>
      useToastStore.getState().show(broadcastResult(sent))
    )
  }
  const toggle = (paneId: string, on: boolean): void =>
    setTicked((prev) => {
      const next = new Set(prev)
      if (on) next.add(paneId)
      else next.delete(paneId)
      return next
    })
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key !== 'Enter' || e.shiftKey) return
    e.preventDefault()
    send(text)
  }

  return (
    <Dialog title="Send to sessions" onClose={onClose} maxWidth={480}>
      {targets.length === 0 ? (
        <PageNote>No session has a running Claude to send to.</PageNote>
      ) : (
        <div className="flex flex-col gap-2">
          {quickReplies.length > 0 && (
            <ChipRow label="Quick replies">
              {quickReplies.map((reply) => (
                <Chip key={reply} tooltip={`Send “${reply}” to the ticked sessions`} onClick={() => send(reply)}>
                  {reply}
                </Chip>
              ))}
            </ChipRow>
          )}
          <TextArea label="Prompt" value={text} rows={3} autoFocus placeholder="Prompt for every ticked session" onChange={setText} onKeyDown={onKeyDown} />
          <ul aria-label="Sessions" className="flex flex-col gap-1">
            {targets.map((t) => (
              <li key={t.row.paneId}>
                <Checkbox checked={ticked.has(t.row.paneId)} onChange={(on) => toggle(t.row.paneId, on)}>
                  {t.row.title} · {t.row.workspace.repoName} · {STATUS_LABEL[t.row.status]}
                </Checkbox>
              </li>
            ))}
          </ul>
          <PageNote>Enter sends. A session mid-turn gets it after its turn, as a prompt typed there would.</PageNote>
        </div>
      )}
      <DialogActions>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!text.trim() || chosen.length === 0} onClick={() => send(text)}>
          {chosen.length === 1 ? 'Send to 1 session' : `Send to ${chosen.length} sessions`}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
