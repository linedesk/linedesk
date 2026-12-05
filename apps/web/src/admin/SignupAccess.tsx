// Server admin › Sign-up & access › Sign-up countries (packages/actions/src/signup-access.ts): per country the install can serve,
// who may sign up there: everyone, only invited email addresses, or nobody. Every country Linedesk Cloud sells in is
// listed (global rollout 2026-12-04), open by default, a few only for invited addresses (INVITE_COUNTRIES); the
// sanctioned ones are never listed. Searchable, with a filter; the countries an admin changed come first. A quiet
// second column says what a business there gets as its number. One invite list for every country set to "only
// invited". Each change saves at once and is audited.
import {
  type CoverageTier,
  FOREIGN_NUMBER_DEFAULT_COUNTRY,
  normalizeInviteEmail,
  phoneCountryName,
  type SignupAccessData,
  type SignupMode,
} from '@linedesk/actions'
import { type MessageKey, msg } from '@linedesk/i18n'
import { useFormat, useT } from '@linedesk/i18n/react'
import { useState } from 'react'
import { setQueryData, useQuery } from '../cachedQuery.ts'
import { i18n } from '../i18n/index.tsx'
import { Select } from '../ui/controls.tsx'
import { Card, Input } from '../ui/form.tsx'
import { Button } from '../ui/kit.tsx'
import { Loading, Skeleton } from '../ui/LoadStates.tsx'
import { runAdmin } from './api.ts'
import { isChanged, SIGNUP_COUNTRY_FILTERS, type SignupCountryFilter, signupCountryRows } from './signupAccessModel.ts'

export const SIGNUP_ACCESS = 'admin.signupAccess'
export const loadSignupAccess = async () => (await runAdmin('signupAccess.get', {})) as SignupAccessData
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MODE_NAMES: Record<SignupMode, MessageKey> = {
  open: msg('admin.system.signupAccess.mode.open'),
  invited: msg('admin.system.signupAccess.mode.invited'),
  off: msg('admin.system.signupAccess.mode.off'),
}
const FILTER_NAMES: Record<SignupCountryFilter, MessageKey> = {
  all: msg('admin.system.signupAccess.filter.all'),
  changed: msg('admin.system.signupAccess.filter.changed'),
  open: msg('admin.system.signupAccess.mode.open'),
  invited: msg('admin.system.signupAccess.mode.invited'),
  off: msg('admin.system.signupAccess.mode.off'),
}
const TIER_NAMES: Record<CoverageTier, MessageKey> = {
  instant: msg('admin.system.signupAccess.tier.instant'),
  documents: msg('admin.system.signupAccess.tier.documents'),
  held: msg('admin.system.signupAccess.tier.held'),
  foreign: msg('admin.system.signupAccess.tier.foreign'),
}

export function SignupAccess() {
  const t = useT()
  const query = useQuery(SIGNUP_ACCESS, loadSignupAccess)
  const data = query.data
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<SignupCountryFilter>('all')
  const format = useFormat()
  const filters = SIGNUP_COUNTRY_FILTERS.map(value => ({ value, label: t(FILTER_NAMES[value]) }))
  const nameOf = (country: string) => phoneCountryName(country, i18n())
  const rows = data ? signupCountryRows(data.countries, search, filter, nameOf, i18n().locale) : []
  const tierText = (c: SignupAccessData['countries'][number]) =>
    t(TIER_NAMES[c.tier], {
      price: c.monthlyCents === null ? '' : format.currency(c.monthlyCents / 100, 'USD'),
      country: nameOf(FOREIGN_NUMBER_DEFAULT_COUNTRY),
    })
  const modes = (Object.keys(MODE_NAMES) as SignupMode[]).map(value => ({ value, label: t(MODE_NAMES[value]) }))
  const inviting = !!data?.countries.some(c => c.mode === 'invited')

  async function save(change: { modes?: Record<string, SignupMode>; invites?: string[] }) {
    if (!data) return
    setProblem(null)
    const shown: SignupAccessData = {
      countries: data.countries.map(c => ({ ...c, mode: change.modes?.[c.country] ?? c.mode })),
      invites: change.invites ?? data.invites,
    }
    setQueryData<SignupAccessData | undefined>(SIGNUP_ACCESS, shown)
    try {
      setQueryData<SignupAccessData | undefined>(
        SIGNUP_ACCESS,
        (await runAdmin('signupAccess.set', change)) as SignupAccessData,
      )
    } catch (e) {
      setQueryData<SignupAccessData | undefined>(SIGNUP_ACCESS, data)
      setProblem(e instanceof Error ? e.message : t('admin.system.signupAccess.failed'))
    }
  }
  function invite() {
    if (!data) return
    const email = normalizeInviteEmail(typed)
    if (!EMAIL.test(email)) return setProblem(t('admin.system.signupAccess.badEmail'))
    setTyped('')
    if (data.invites.includes(email)) return
    void save({ invites: [...data.invites, email].sort() })
  }

  return (
    <Card
      title={t('admin.system.signupAccess.title')}
      description={t('admin.system.signupAccess.description')}
      help={t('admin.system.signupAccess.help')}
    >
      <Loading
        what={t('admin.system.signupAccess.title')}
        loading={!data}
        error={query.error}
        onRetry={() => void query.reload()}
        skeleton={<Skeleton shape="text" width={260} />}
      >
        {data && (
          <>
            <div className="adm-access-find">
              <Input
                type="search"
                value={search}
                aria-label={t('admin.system.signupAccess.search')}
                placeholder={t('admin.system.signupAccess.search')}
                onChange={e => setSearch(e.target.value)}
              />
              <Select
                size="sm"
                align="end"
                value={filter}
                options={filters}
                label={t('admin.system.signupAccess.filter.label')}
                onChange={setFilter}
              />
            </div>
            {rows.length ? (
              <ul className="adm-access-countries">
                {rows.map(c => {
                  const name = nameOf(c.country)
                  return (
                    <li key={c.country}>
                      <span className="adm-access-name">
                        {name}
                        {isChanged(c) && (
                          <span className="help">
                            {t('admin.system.signupAccess.defaultWas', { mode: t(MODE_NAMES[c.defaultMode]) })}
                          </span>
                        )}
                      </span>
                      <span className="adm-access-tier help">{tierText(c)}</span>
                      <Select
                        size="sm"
                        align="end"
                        value={c.mode}
                        options={modes}
                        label={t('admin.system.signupAccess.modeOf', { country: name })}
                        onChange={mode => void save({ modes: { [c.country]: mode } })}
                      />
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="help">{t('admin.system.signupAccess.noMatch')}</p>
            )}
            {inviting && (
              <div className="adm-access-invites">
                <b>{t('admin.system.signupAccess.invites')}</b>
                <span className="help">{t('admin.system.signupAccess.invitesHelp')}</span>
                <form
                  className="adm-access-add"
                  onSubmit={e => {
                    e.preventDefault()
                    invite()
                  }}
                >
                  <Input
                    type="email"
                    value={typed}
                    aria-label={t('admin.system.signupAccess.email')}
                    placeholder={t('admin.system.signupAccess.email')}
                    onChange={e => {
                      setTyped(e.target.value)
                      setProblem(null)
                    }}
                  />
                  <Button type="submit" disabled={!typed.trim()}>
                    {t('admin.system.signupAccess.add')}
                  </Button>
                </form>
                {data.invites.length ? (
                  <ul className="adm-access-list">
                    {data.invites.map(email => (
                      <li key={email}>
                        <span>{email}</span>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void save({ invites: data.invites.filter(e => e !== email) })}
                        >
                          {t('admin.system.signupAccess.remove')}
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="help">{t('admin.system.signupAccess.noInvites')}</p>
                )}
              </div>
            )}
            {problem && (
              <p className="k-field-msg" role="alert">
                {problem}
              </p>
            )}
          </>
        )}
      </Loading>
    </Card>
  )
}
