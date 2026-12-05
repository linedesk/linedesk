// What the instance admins hear about the nightly refresh of the carrier's countries and prices
// (country-coverage-refresh.ts): a proposal waiting for their approval, with every changed country (biggest moves
// first), or a refresh that failed. Every word comes from packages/i18n/locales/en/email.json.
import { type CountryCoverageRow, phoneCountryName } from '@linedesk/actions'
import { getT } from '@linedesk/i18n/server'
import type { CoverageChange } from '../country-coverage-refresh.ts'
import { emailOrigin } from '../email-brand.ts'
import type { AdminAlertText } from './alerts.ts'
import { emailDate } from './templates.ts'

/** The changes listed one by one; more are counted, and all are on the page. */
const LISTED = 60

export const countryPricesProposedAlert =
  (changes: CoverageChange[], readAt: string, includedMilliCents: number): AdminAlertText =>
  locale => {
    const { t, format } = getT(locale)
    const money = (cents: number) => format.currency(cents / 100, 'USD')
    const charge = (row: CountryCoverageRow | null) => {
      if (!row || row.tier === 'foreign' || row.monthlyCents === null || row.inboundMilliCentsPerMin === null)
        return t('email.adminAlert.countryPrices.notSold')
      const surcharge = Math.max(0, row.inboundMilliCentsPerMin - includedMilliCents)
      return t('email.adminAlert.countryPrices.charge', {
        type: row.numberType,
        monthly: money(row.monthlyCents),
        surcharge: format.rate(surcharge / 100_000, 'USD'),
        hasSurcharge: surcharge > 0 ? 'yes' : 'no',
      })
    }
    const items = changes.slice(0, LISTED).map(change =>
      t('email.adminAlert.countryPrices.item', {
        country: phoneCountryName(change.country),
        before: charge(change.before),
        after: charge(change.after),
      }),
    )
    const more = changes.length - items.length
    return {
      subject: t('email.adminAlert.countryPrices.subject', { count: changes.length }),
      blocks: [
        {
          kind: 'text',
          text: t('email.adminAlert.countryPrices.text', {
            count: changes.length,
            at: emailDate(readAt, null, locale, { dateStyle: 'medium' }),
          }),
        },
        { kind: 'list', title: t('email.adminAlert.countryPrices.listTitle'), items },
        ...(more > 0 ? [{ kind: 'text' as const, tone: 'muted' as const, text: t('email.adminAlert.countryPrices.more', { count: more }) }] : []),
        { kind: 'text', text: t('email.adminAlert.countryPrices.untilApproved') },
        {
          kind: 'button',
          label: t('email.adminAlert.countryPrices.review'),
          url: `${emailOrigin()}/#admin/access`,
        },
      ],
    }
  }

export const countryPricesFailedAlert =
  (reason: string, inUseSince: string): AdminAlertText =>
  locale => {
    const { t } = getT(locale)
    return {
      subject: t('email.adminAlert.countryPricesFailed.subject'),
      blocks: [
        {
          kind: 'text',
          text: t('email.adminAlert.countryPricesFailed.text', {
            at: emailDate(inUseSince, null, locale, { dateStyle: 'medium' }),
          }),
        },
        { kind: 'facts', rows: [[t('email.adminAlert.countryPricesFailed.error'), reason]] },
      ],
    }
  }
