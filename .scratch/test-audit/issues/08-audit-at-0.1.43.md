# 08: Scheduled test audit at 0.1.43

**What to build:** the scheduled test audit (release.md step 5), run before releasing 0.1.43, after the Dashboard revamp (work streams, Your turn grouped by kind, Today).

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] **Inventory:** a "0.1.43" section in `.scratch/test-audit/inventory.md` with every scenario's runtime from a JSON run.
- [x] **Trim:** no merge or delete; the one new scenario (a tell ask reaching the Dashboard) is the only test of that path through the app.
- [x] **Unit tests (light pass):** no duplicates or tests of deleted code; one orphaned module noted (`pathParts`), left for the next change that touches it.
- [x] **Release doc:** "Audit due" line: ran at 0.1.43, next due at 0.1.48.
- [x] **Proof:** quick green; the full UI suite green in 161.9 s; a before/after table.

## Answer

18 UI scenarios before and after, 161.9 s of 200 s, green with no rerun. Unit tests 1,921 (+2 skipped) in 200 files, unchanged. Details: the 0.1.43 section of `.scratch/test-audit/inventory.md`.
