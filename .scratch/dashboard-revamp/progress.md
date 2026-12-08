Base commit: afdc1ddc37aaed37cbfe4684091733273ee9650a (origin/main, release 0.1.42)
Branch: feat/dashboard-revamp
- 01 resolved: work-status block parser/writer, instructions appended to the session prompt, Status updated chip in the chat — 1360b32
- 02 resolved: work board store in main (src/main/workBoard, src/shared/workBoard.ts), work-board.json in userData, IPC workBoard:list/changed — 7e613aa
- 03 resolved: Dashboard Your turn replaces Needs you; board asks, approvals/questions/plans and guessed TL;DR steps grouped by kind, Done/Open chat/Open test flow, seen state per session — 3daf437
- 04 resolved: Dashboard Work streams table, waiting on you first, stale marked, localhost URLs open in the browser, row opens the last writer — f8ca616
- 05 resolved: Dashboard Today feed of stream changes and recent commits, git log in main over workBoard:commits — eea16f3
- 06 resolved: Dashboard UI scenario, a tell ask from a work-status block under Tell and in Work streams, Done sends it back (e2e/scripts/work-status.json) — 4fd326e
- ship gate: build green; quick 1921 passed, 2 skipped (200 files); e2e 18 of 18 passed in 2.3 min (~138 s), no reruns; count 18 of 20
