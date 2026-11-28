Goal
The main chat plans and proposes features from the feature digest, the workspace folders, feature worktrees and the test-flows folder. That is too little. Asked to "go over my memory and GitLab kanban and propose sessions to finish my expansion", it had to refuse: it has no GitLab access, and its read of the Claude memory folders was denied. Give it enough read-only data to plan properly.

What it needs to read
1. Claude memory: the main chat's own memory folder (C:\Users\remmold\.claude\projects\C--Users-remmold-AppData-Roaming-command-center-main-chat\memory, currently empty) and the memory folders of the workspaces' projects. For example, the darkfall64 notes cite memories such as deadeye-mr-readiness and root-repo-is-hands-off, which the main chat cannot see today.
2. GitLab kanban: the issue boards of the user's workspaces (open, in-progress and done cards, labels, assignees, linked MRs), read-only.

Scope
- Add the read access to the main chat. Preferred design, to confirm in the session: the app writes a kanban snapshot and a memory index into the feature digest folder, so the main chat reads them as ordinary files and needs no network tool or token of its own.
- Alternative if the snapshot is not feasible: widen the main chat's read allow-list to the memory folders and give it a read-only GitLab query.
- Update the main chat's instructions so it knows the new sources and names them when it plans.
- Keep all of it strictly read-only and local to the user's machine.

Out of scope
- Any write to GitLab: no creating or editing issues, no comments, no moving cards. The user's rule is that nothing is published without explicit approval, and this feature must not weaken it.
- Letting the main chat edit files or run commands.
- Sending memory or board contents to any external service.

Constraints
- The token or credentials used for GitLab must be read-scoped and stored the way the app already stores secrets. Never put them in the digest or in a prompt.
- Memory files may hold private notes. Expose only the folders listed above, and say in the app's settings which ones are exposed.
- A denied permission prompt must still be respected: the main chat's allow-list is the user's decision, so the change should be an explicit, visible setting.

Open questions
- Snapshot in the digest or live read? Recommendation: snapshot, refreshed with the digest, because it needs no extra permissions at chat time.
- Which GitLab projects and boards count, and how are they mapped to workspace labels?
- Which memory folders: the main chat's own, every project's, or an opt-in list?
- How stale may the kanban snapshot be before the chat should say so?

First steps
1. Read how the feature digest is generated and how the main chat's read permissions are set.
2. Check how GitLab credentials are available to the app today (glab config or a token).
3. Propose the snapshot format and the allow-list change to the user before building.
4. Build, then verify with a real chat that the memory and kanban data appear and that writes stay impossible.