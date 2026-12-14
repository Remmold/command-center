# 07: Connect Google in Settings

**Status:** ready-for-agent
**Blocked by:** 02

On the Settings window's Accounts page: a Google row. `agy login --status` exits 0 when signed in. `agy login` opens the browser. The app stores no credentials.

## Acceptance criteria

- [ ] Shows one of: not installed (with the quickstart link), signed out (Sign in button), signed in.
- [ ] Sign in starts `agy login` and the row updates when it finishes; failure is shown.
- [ ] Claude accounts on the page are unchanged.
