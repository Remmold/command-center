# Dashboard revamp: work streams and everything that needs Andreas

**Status:** needs-triage

## Problem Statement

Andreas runs many sessions across several projects at once. The Dashboard tells him which chats are waiting, but only in the narrow sense the app can see: a tool approval, a question, or a turn that ended. What actually needs him is often less obvious: OK-ing a spec, telling a colleague a PR is ready to test, retesting steps 3-4 on a port, deciding between two approaches. Those live as prose at the end of a reply in one of a dozen chats.

There is also no picture of the work itself. He cannot see, across sessions, which pieces of work exist, what state each is in, what comes next, who each is waiting on, and which worktree he can test right now.

On Continuum he got this from a hand-kept status page (`C:\projects\work\reports\status.html`): one session maintained a `board.json` with a "Your turn" list and one row per work stream (where, state, now, next, waiting on), and a script rendered it every minute with live commits. It worked because Claude wrote the asks down on purpose. It covered one project, one session kept it, and it could not be clicked.

## Solution

Every hosted chat publishes its work the way that page did, and the Dashboard becomes the interactive, all-project version of it.

- The app tells every hosted chat (in the same appended instructions as the fresh-session card) to end a turn with a **work-status block** whenever a stream it works on changes or an ask for Andreas appears or clears.
- A **work stream** is keyed by its name. Any session can create or update any stream, so one orchestrating session can keep several streams, as on Continuum.
- Each stream carries its **asks**: things only Andreas can do, each with a **kind**.
- The Dashboard shows **Your turn** (asks grouped by kind), **Work streams** (a table merged across all sessions), and **Today** (stream changes plus recent commits from open worktrees).
- Sessions that never publish still show up: their TL;DR steps are sorted into kinds by keyword rules and marked as guessed.

### The block

Four backticks, like the fresh-session block. One block per stream; a reply may hold several. A block is the stream's **full current state**: asks missing from it are cleared.

````work-status
stream: #1331 incident card
where: PR #1331 · continuum-incidentdate · http://localhost:4175
state: fixing
now: Jozelle round 2: card date empty with Idag, thank-you page fix
next: Spinnrock cases, then your test on the test slot
waiting: me
ask: test | Retest the incident card on port 4175, steps 1-3
ask: tell | Tell Jozelle #1331 is ready for testing
````

- `state`: one of `building`, `fixing`, `measuring`, `reviewing`, `waiting for you`, `blocked`, `done`.
- `waiting`: free text (`me`, `a reviewer`, `Jozelle`) or empty.
- `ask` kinds: `test`, `tell` (tell or send something to a person), `approve` (a spec, plan, PR text or wording), `decide`, `run` (restart, start, install, deploy), `review` (a PR or merge), `reply` (anything else).
- In the chat the block shows as a compact "status updated: <stream>" chip, not the raw text.

## User Stories

### Your turn

1. As Andreas, I want every ask from every session in one place, grouped by kind (Approve · Answer · Test · Tell · Decide · Run · Review · Reply), so that I can batch similar work.
2. As Andreas, I want tool approvals, questions and plan approvals to keep appearing under Approve and Answer from the app's own status, so that nothing the app already knows is lost.
3. As Andreas, I want each ask to show its stream, session, repo/worktree and how long it has waited, so that I know what it is about without opening the chat.
4. As Andreas, I want a **Done** button on an ask that sends "Done: <ask>" to the session that wrote it, so that the session knows and can move on.
5. As Andreas, I want **Open chat** on an ask to open the session in the chat drawer, so that I can answer in place.
6. As Andreas, I want a Test ask to offer **Open test flow** when the session wrote one, and the feature cockpit's Test button when the stream is a feature with a preview config.
7. As Andreas, I want asks from a session I have opened since they appeared to be dimmed and sorted below unseen ones, so that the list shows what is new.
8. As Andreas, I want TL;DR steps from sessions that wrote no block to appear in the same groups, sorted by keyword rules and marked as guessed, so that older or forgetful sessions still show.

### Work streams

9. As Andreas, I want a table of all streams with where, state, now, next and waiting on, so that I see the whole picture like the Continuum page.
10. As Andreas, I want streams waiting on me sorted first, then active ones, then done, so that the table reads top-down by urgency.
11. As Andreas, I want a stream row to open the session that last updated it, so that I can follow up.
12. As Andreas, I want a URL or port in a stream's "where" to be clickable, so that I can test the worktree it names.
13. As Andreas, I want a stream not updated for 24 hours marked stale, and a done stream to drop off after a day, so that the table does not fill with dead rows.
14. As Andreas, I want streams to survive an app restart, so that the board does not start empty every morning.

### Today

15. As Andreas, I want a Today feed of stream changes (state moves and new "now" lines), so that I can see what got done across sessions.
16. As Andreas, I want commits from the last 6 hours in every open worktree in the same feed, so that real progress shows even when a session forgot to publish.

### Unchanged

17. As Andreas, I want the Approvals panel, Usage, Live sessions and the chat drawer to keep working as today.

## Implementation Decisions

- **Parsing** follows the fresh-session block: a shared pure parser over the final assistant text, unit-tested; the renderer turns blocks into a chip.
- **Board store** lives in main, persisted as JSON in userData, keyed by stream name (case-insensitive, trimmed). Each stream records the pane and Claude session that last wrote it, the time, and its asks with first-seen times. IPC follows the `sessionStatus:list/changed` pattern.
- **Seen**: the renderer records when each session was last opened; an ask is seen when it is older than that time.
- **Keyword fallback**: a pure classifier from step text to ask kind, falling back to `reply`; only for `your-turn` sessions that have no block since their last user message.
- **Done** sends the message through the normal send path. If the session is running, it is queued exactly like typed input.
- **Commits**: `git log --since=6.hours` per open worktree on a slow timer (about once a minute) and on focus, never on every render.
- **Instruction text** is short and appended with the fresh-session text: write a block only when something changed, keep "now" to one line, use the kinds above.
- Offline rule holds: every source is the chat stream, local files or local git.

## Out of Scope

- Sessions not hosted in the app (terminal, VS Code) publishing streams. A watched folder could be added later.
- Day/week history beyond Today.
- Classifying asks with a model.
- Removing Now building; whether Work streams replaces it is decided after use.
