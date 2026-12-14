import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, FolderOpen, Loader2, LogIn, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import {
  AGY_QUICKSTART_URL,
  DEFAULT_PROFILE_ID,
  type AccountProfile,
  type GoogleAuthStatus,
  type VsCodeConfigDir
} from '../../../shared/types'
import { profileEnv, removalConfirmText } from '../../../shared/profiles'
import { loginWorkspace, useProfilesStore } from '../../state/profilesStore'
import { openShell } from '../../state/sessionNavigation'
import { useAccounts } from '../../state/useAccounts'
import { useWorkspacesStore } from '../../state/workspacesStore'
import { Button } from '../ui/Button'
import { DrawerList } from '../ui/Drawer'
import { ListItem, ListRowMeta, ListRowText } from '../ui/ListRow'
import { NoticeLine } from '../ui/NoticeLine'
import { Page, PageBody, PageGroup, PageHeader, PageNote } from '../ui/Page'
import { TextField } from '../ui/TextField'
import { VsCodeAccountsBanner } from '../VsCodeAccountsBanner'
import { AccountColorPicker } from './AccountColorPicker'

export function AccountsSettings() {
  const profiles = useProfilesStore((s) => s.profiles)
  const load = useProfilesStore((s) => s.load)
  const create = useProfilesStore((s) => s.create)
  const chooseFolder = useProfilesStore((s) => s.chooseFolder)
  const suggestions = useProfilesStore((s) => s.suggestions)
  const adoptError = useProfilesStore((s) => s.adoptError)
  const noWorkspaces = useWorkspacesStore((s) => s.workspaces.length === 0)

  useEffect(() => {
    void load()
  }, [load])

  return (
    <Page label="Accounts">
      <PageHeader title="Accounts" description="The Claude logins that workspaces can use." />
      <PageBody>
        <VsCodeAccountsBanner />
        <PageGroup title="Account profiles">
          <DrawerList>
            {profiles.map((p) => (
              <ProfileItem key={p.id} profile={p} />
            ))}
          </DrawerList>
          <PageNote>
            {noWorkspaces
              ? 'Add a workspace first: logging in opens a shell in one.'
              : 'Log in opens a shell as that profile; run claude and then /login in it.'}
          </PageNote>
        </PageGroup>
        <PageGroup
          title="New profile"
          actions={
            <Button variant="secondary" onClick={() => void chooseFolder()} tooltip="Add an account from a Claude config folder that already exists">
              <FolderOpen size={12} />
              Use existing folder…
            </Button>
          }
        >
          <TextField label="new profile name" placeholder="Profile name, then Enter" onSubmit={(name) => void create(name)} />
          {adoptError && <NoticeLine>{adoptError}</NoticeLine>}
        </PageGroup>
        {suggestions.length > 0 && (
          <PageGroup title="Existing folders">
            <DrawerList>
              {suggestions.map((s) => (
                <SuggestionItem key={s.configDir} suggestion={s} />
              ))}
            </DrawerList>
          </PageGroup>
        )}
        <GoogleAccountGroup />
      </PageBody>
    </Page>
  )
}

function GoogleAccountGroup() {
  const [status, setStatus] = useState<GoogleAuthStatus | null>(null)
  const [signingIn, setSigningIn] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setStatus(await window.api.googleAuth.status())
    } catch {
      setStatus({ state: 'not-installed' })
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const handleSignIn = async (): Promise<void> => {
    setSigningIn(true)
    setError(null)
    try {
      const result = await window.api.googleAuth.signIn()
      setStatus(result.status)
      if (!result.ok) setError(result.error)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.')
      await refresh()
    } finally {
      setSigningIn(false)
    }
  }

  const secondary =
    status === null
      ? 'Checking…'
      : status.state === 'not-installed'
        ? 'Not installed — install the Antigravity CLI (agy) to run Google sessions.'
        : status.state === 'signed-out'
          ? signingIn
            ? 'Opening browser sign-in…'
            : 'Signed out'
          : (status.detail ?? 'Signed in')

  return (
    <PageGroup title="Google">
      <DrawerList>
        <ListItem>
          <ListRowText primary="Google (agy)" secondary={secondary} />
          {status?.state === 'not-installed' && (
            <>
              <a
                href={AGY_QUICKSTART_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border border-edge bg-surface px-2 text-xs text-ink transition-colors hover:bg-raised"
              >
                <ExternalLink size={12} />
                Quickstart
              </a>
              <Button variant="ghost" onClick={() => void refresh()} tooltip="Check again if agy is installed">
                <RefreshCw size={12} />
                Check
              </Button>
            </>
          )}
          {status?.state === 'signed-out' && (
            <Button
              variant="primary"
              disabled={signingIn}
              onClick={() => void handleSignIn()}
              tooltip="Sign in to Google with agy in your browser"
            >
              {signingIn ? <Loader2 size={12} className="animate-spin" /> : <LogIn size={12} />}
              {signingIn ? 'Signing in…' : 'Sign in'}
            </Button>
          )}
        </ListItem>
      </DrawerList>
      {error && <NoticeLine>{error}</NoticeLine>}
      <PageNote>Uses your Antigravity CLI (agy) login; Command Center stores no Google credentials.</PageNote>
    </PageGroup>
  )
}

function SuggestionItem({ suggestion }: { suggestion: VsCodeConfigDir }) {
  const adopt = useProfilesStore((s) => s.adopt)
  return (
    <ListItem tooltip={suggestion.configDir}>
      <ListRowText primary={suggestion.configDir} secondary={`Found in VS Code profile ${suggestion.profileName}`} />
      <Button variant="secondary" onClick={() => void adopt(suggestion.configDir)} tooltip={`Add ${suggestion.configDir} as an account`}>
        <Plus size={12} />
        Add
      </Button>
    </ListItem>
  )
}

function ProfileItem({ profile }: { profile: AccountProfile }) {
  const rename = useProfilesStore((s) => s.rename)
  const remove = useProfilesStore((s) => s.remove)
  const workspaces = useWorkspacesStore((s) => s.workspaces)
  const email = useAccounts().find((a) => a.profileId === profile.id)?.email ?? null
  const [renaming, setRenaming] = useState(false)
  const target = loginWorkspace(workspaces, profile)
  const used = workspaces.filter((w) => w.profileId === profile.id).length

  if (renaming) {
    return (
      <ListItem>
        <TextField
          label={`new name for ${profile.name}`}
          initialValue={profile.name}
          autoFocus
          onSubmit={(name) => {
            void rename(profile.id, name)
            setRenaming(false)
          }}
          onCancel={() => setRenaming(false)}
        />
      </ListItem>
    )
  }

  return (
    <ListItem tooltip={email ? `${email}\n${profile.configDir}` : profile.configDir}>
      <ListRowText
        primary={profile.name}
        secondary={[profile.loggedIn ? 'logged in' : 'not logged in', profile.adopted && 'existing folder', email].filter(Boolean).join(' · ')}
      />
      <ListRowMeta>
        {used} {used === 1 ? 'workspace' : 'workspaces'}
      </ListRowMeta>
      <AccountColorPicker profileId={profile.id} name={profile.name} />
      {target && (
        <Button
          variant={profile.loggedIn ? 'ghost' : 'primary'}
          onClick={() => openShell(target, { env: profileEnv(profile) })}
          tooltip={`Open a shell as ${profile.name} in ${target.name}`}
        >
          <LogIn size={12} />
          Log in
        </Button>
      )}
      <Button variant="ghost" onClick={() => setRenaming(true)} tooltip="The short name shown in the Work list, chat headers and usage pills">
        <Pencil size={12} />
        Rename
      </Button>
      {profile.id !== DEFAULT_PROFILE_ID && (
        <Button
          variant="ghost"
          onClick={() => {
            if (confirm(removalConfirmText(profile))) void remove(profile.id)
          }}
          tooltip={`Forget ${profile.name}; its folder stays on disk`}
        >
          <Trash2 size={12} />
          Remove
        </Button>
      )}
    </ListItem>
  )
}
