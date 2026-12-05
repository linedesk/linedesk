// Someone who signed up with an email code has no name yet: teammates would see their address twice
// and emails would say "A teammate". Ask once, right in the app; Later hides it for this session.
import { type FormEvent, useState } from 'react'
import { auth, type Me } from '../auth.ts'
import { changeName } from '../settings/account/account-api.ts'
import { Dialog, FormField, FormMessage, Input } from '../ui/form.tsx'
import { Button } from '../ui/kit.tsx'
import { useT } from '@linedesk/i18n/react'

const LATER_KEY = 'linedesk.askName.later'

function laterChosen() {
  try {
    return sessionStorage.getItem(LATER_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Whether a workspace asks for the name: not one the person is in through a white-label partner's team (a client
 * workspace they work in for the partner). The partner area asks them instead, their own place.
 */
export const asksNameIn = (me: Pick<Me, 'workspace'>) => !me.workspace?.viaPartner

/**
 * Shown while the signed-in user has no name. During an instance admin's support access too, as the person sees it, but
 * the name is theirs to give (the server refuses /update-user then): Save is disabled with the note.
 */
export function AskName({ impersonating }: { impersonating: boolean }) {
  const t = useT()
  const session = auth.useSession()
  const [later, setLater] = useState(laterChosen)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const user = session.data?.user
  if (!user || user.name?.trim() || later) return null

  function postpone() {
    try {
      sessionStorage.setItem(LATER_KEY, '1')
    } catch {
      // Private mode: it asks again on the next load.
    }
    setLater(true)
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (impersonating) return
    if (!trimmed) return setError(t('shell.askName.empty'))
    setBusy(true)
    setError(null)
    try {
      await changeName(trimmed)
      await session.refetch()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={t('shell.askName.title')}
      size="sm"
      onClose={busy ? () => {} : postpone}
      onSubmit={save}
      footer={
        <>
          <Button variant="ghost" onClick={postpone} disabled={busy}>
            {t('shell.askName.later')}
          </Button>
          <Button busy={busy} type="submit" variant="primary" disabled={busy || !name.trim() || impersonating}>
            {busy ? t('common.action.saving') : t('common.action.save')}
          </Button>
        </>
      }
    >
      <FormField id="ask-name" label={t('shell.askName.label')}>
        <Input
          id="ask-name"
          value={name}
          autoComplete="name"
          maxLength={80}
          disabled={impersonating}
          onChange={e => setName(e.target.value)}
        />
      </FormField>
      {impersonating && <p className="help">{t('settings.readOnly.supportAccess')}</p>}
      {error && <FormMessage>{error}</FormMessage>}
    </Dialog>
  )
}
