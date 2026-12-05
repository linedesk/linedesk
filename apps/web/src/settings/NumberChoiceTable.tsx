// The number choice as a table (LIN-958): every number type of the business's country and the number of another
// country, each with what it costs a month and on top a minute, and when it is ready. The phone step's "Get a new
// number" and Settings › Add number use it. Under each name, small: the country and its calling code.

import type { NumberChoice } from '@linedesk/actions'
import { useT } from '@linedesk/i18n/react'
import { useId } from 'react'
import {
  breakEvenText,
  choiceMinute,
  choiceMonth,
  choiceName,
  choiceReady,
  choiceWhere,
} from '../onboarding/numberChoiceText.ts'
import { flagOf } from '../ui/phoneInputModel.ts'
import { cx } from '../ui/kit.tsx'

export function NumberChoiceTable({
  rows,
  picked,
  onPick,
  prices = true,
}: {
  rows: readonly NumberChoice[]
  picked: number
  onPick: (index: number) => void
  /** Off for a workspace that pays nothing for its numbers, and for a partner's client (it sees no prices). */
  prices?: boolean
}) {
  const t = useT()
  const name = useId()
  const sentence = prices ? breakEvenText(rows) : null
  return (
    <>
      <table className="nc-table">
        <thead>
          <tr>
            <th>{t('onboarding.flow.choice.head.number')}</th>
            {prices && <th className="nc-num">{t('onboarding.flow.choice.head.month')}</th>}
            {prices && <th className="nc-num">{t('onboarding.flow.choice.head.minute')}</th>}
            <th>{t('onboarding.flow.choice.head.ready')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={`${r.country}-${r.numberType}`}
              className={cx('nc-row', i === picked && 'on')}
              onClick={() => onPick(i)}
            >
              <td>
                <label className="nc-name">
                  <input
                    type="radio"
                    className="k-radio-input"
                    name={name}
                    checked={i === picked}
                    onChange={() => onPick(i)}
                  />
                  <span className="k-radio-dot" aria-hidden="true" />
                  <span className="nc-label">
                    {choiceName(r)}
                    <span className="nc-where">
                      <span aria-hidden="true">{flagOf(r.country)}</span> {choiceWhere(r)}
                    </span>
                  </span>
                </label>
              </td>
              {prices && <td className="nc-num">{choiceMonth(r)}</td>}
              {prices && <td className="nc-num">{choiceMinute(r)}</td>}
              <td className="nc-ready">{choiceReady(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {sentence && <p className="help nc-break-even">{sentence}</p>}
    </>
  )
}
