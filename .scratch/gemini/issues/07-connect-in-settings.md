# 07: Connect Google in Settings

**Status:** resolved
**Blocked by:** 02

On the Settings window's Accounts page: a Google row. `agy login --status` exits 0 when signed in. `agy login` opens the browser. The app stores no credentials.

## Acceptance criteria

- [x] Shows one of: not installed (with the quickstart link), signed out (Sign in button), signed in.
- [x] Sign in starts `agy login` and the row updates when it finishes; failure is shown.
- [x] Claude accounts on the page are unchanged.
