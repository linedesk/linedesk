// Server admin › Sign-up & access › Carrier prices: the proposal of the nightly read of the carrier's countries and
// prices (apps/api/src/country-coverage-refresh.ts). Nothing changes for businesses until an admin approves it here
// (Janik, 2026-12-04); the admins get an email when there is one. Every changed country with what a business pays
// for each number type whose price changed, before and after, biggest changes first (the server's order); Approve puts the prices into use,
// Discard keeps the ones in use and the same proposal is not made again.
import {
  changedChargeTypes,
  type CountryCoverageRow,
  type CountryPricesData,
  type CoverageNumberType,
  coverageCharges,
  phoneCountryName,
} from '@linedesk/actions'
import { useFormat, useT } from '@linedesk/i18n/react'
import { useState } from 'react'
import { setQueryData, useQuery } from '../cachedQuery.ts'
import { i18n } from '../i18n/index.tsx'
import { Card } from '../ui/form.tsx'
import { Button } from '../ui/kit.tsx'
import { Loading, Skeleton } from '../ui/LoadStates.tsx'
import { runAdmin } from './api.ts'

export const COUNTRY_PRICES = 'admin.countryPrices'
export const loadCountryPrices = async () => (await runAdmin('countryPrices.get', {})) as CountryPricesData

export function CountryPrices() {
  const t = useT()
  const format = useFormat()
  const query = useQuery(COUNTRY_PRICES, loadCountryPrices)
  const data = query.data
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  // Only the number types whose price changed (the server lists a country only then), one line each.
  const charge = (row: CountryCoverageRow | null, types: CoverageNumberType[]) => {
    const charges = coverageCharges(row, data?.includedMilliCents)
    return types.map(type => {
      const c = charges[type]
      return (
        <div key={type}>
          <span className="help">{t('admin.countryPrices.numberType', { type })}</span>{' '}
          {c
            ? t('admin.countryPrices.charge', {
                monthly: format.currency(c.monthlyCents / 100, 'USD'),
                surcharge: format.rate(c.surchargeMilliCents / 100_000, 'USD'),
                hasSurcharge: c.surchargeMilliCents > 0 ? 'yes' : 'no',
              })
            : t('admin.countryPrices.notSold')}
        </div>
      )
    })
  }

  async function decide(approve: boolean) {
    if (!data?.proposal) return
    setBusy(true)
    setProblem(null)
    try {
      const next = (await runAdmin('countryPrices.decide', {
        readAt: data.proposal.readAt,
        approve,
      })) as CountryPricesData
      setQueryData<CountryPricesData | undefined>(COUNTRY_PRICES, next)
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t('admin.countryPrices.failed'))
      void query.reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title={t('admin.countryPrices.title')} description={t('admin.countryPrices.description')}>
      <Loading
        what={t('admin.countryPrices.title')}
        loading={!data}
        error={query.error}
        onRetry={() => void query.reload()}
        skeleton={<Skeleton shape="text" width={260} />}
      >
        {data &&
          (data.proposal ? (
            <>
              <p className="help">
                {t('admin.countryPrices.proposal', {
                  count: data.proposal.changes.length,
                  at: format.dateTime(new Date(data.proposal.readAt), { dateStyle: 'medium', timeStyle: 'short' }),
                })}
              </p>
              <table className="adm-prices">
                <thead>
                  <tr>
                    <th>{t('admin.countryPrices.country')}</th>
                    <th>{t('admin.countryPrices.before')}</th>
                    <th>{t('admin.countryPrices.after')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.proposal.changes.map(c => {
                    const types = changedChargeTypes(c.before, c.after, data.includedMilliCents)
                    return (
                      <tr key={c.country}>
                        <td>{phoneCountryName(c.country, i18n())}</td>
                        <td className="help">{charge(c.before, types)}</td>
                        <td>{charge(c.after, types)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div className="adm-prices-actions">
                <Button variant="primary" disabled={busy} onClick={() => void decide(true)}>
                  {t('admin.countryPrices.approve')}
                </Button>
                <Button variant="secondary" disabled={busy} onClick={() => void decide(false)}>
                  {t('admin.countryPrices.discard')}
                </Button>
              </div>
            </>
          ) : (
            <p className="help">{t('admin.countryPrices.none', { at: format.date(new Date(data.inUseSince)) })}</p>
          ))}
        {problem && (
          <p className="k-field-msg" role="alert">
            {problem}
          </p>
        )}
      </Loading>
    </Card>
  )
}
