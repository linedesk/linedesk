// "No number is free in that area code" with the way out (LIN-313): one click searches the area code's overlays and the
// nearby codes at the carrier (phoneNumber.searchNearby, free, buys nothing) and lists those with a free number. Picking
// one puts it in the area code field; buying stays the screen's own button and confirmation. Used by onboarding's phone
// step and Settings › Phone numbers. useAreaCodeStock checks the code picked before anything is bought, so a code
// without a free number says so (and searches nearby at once) instead of failing the purchase.
import {
  type AreaCodeStockData,
  areaCodeLabel,
  buyableAreaCode,
  type NearbyNumbersData,
  nearbyAreaCodes,
} from '@linedesk/actions'
import { useFormat, useT } from '@linedesk/i18n/react'
import { useEffect, useRef, useState } from 'react'
import { Button, Note } from '../ui/kit.tsx'
import { readAction } from './settings-api.ts'

type Props = {
  /** The area code that had no free number. The note goes away when it changes (the error is cleared), so a new one searches anew. */
  areaCode: string
  /** The "no number free" sentence, shown as the note's text. */
  message: string
  /** A code with a free number was picked. */
  onPick: (code: string) => void
  /** Search at once, without the button (the code was found out of stock before buying). */
  autoSearch?: boolean
  /** The search's answer, once (the phone step picks the first free code for a code it prefilled). */
  onFound?: (data: NearbyNumbersData) => void
}

/** How long a stock answer is kept in the page (the API keeps the carrier's search as long). */
const STOCK_TTL_MS = 5 * 60_000
const stockSeen = new Map<string, { at: number; inStock: boolean }>()
/** The stock answer this page already has for a code, while it is fresh. */
const known = (code: string | null): boolean | null => {
  const hit = code ? stockSeen.get(code) : undefined
  return hit && Date.now() - hit.at < STOCK_TTL_MS ? hit.inStock : null
}

/**
 * Whether the carrier has a free number in `areaCode` (phoneNumber.areaCodeStock: a free search, buys nothing): null
 * while it is asked, for no code, or when the check did not work (the purchase then says it as before).
 */
export function useAreaCodeStock(areaCode: string | null): boolean | null {
  const [stock, setStock] = useState<{ code: string | null; inStock: boolean | null }>(() => ({
    code: areaCode,
    inStock: known(areaCode),
  }))
  useEffect(() => {
    if (!areaCode || !buyableAreaCode(areaCode)) return setStock({ code: areaCode, inStock: null })
    const cached = known(areaCode)
    setStock({ code: areaCode, inStock: cached })
    if (cached !== null) return
    let live = true
    readAction<AreaCodeStockData>('phoneNumber.areaCodeStock', { areaCode })
      .then(data => {
        stockSeen.set(areaCode, { at: Date.now(), inStock: data.inStock })
        if (live) setStock({ code: areaCode, inStock: data.inStock })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [areaCode])
  return stock.code === areaCode ? stock.inStock : null
}

type Search = { state: 'idle' } | { state: 'busy' } | { state: 'failed' } | { state: 'done'; data: NearbyNumbersData }

export function NearbyAreaCodes({ areaCode, message, onPick, autoSearch = false, onFound }: Props) {
  const t = useT()
  const format = useFormat()
  const [search, setSearch] = useState<Search>({ state: 'idle' })
  const candidates = nearbyAreaCodes(areaCode).map(a => a.code)
  const found = useRef(onFound)
  found.current = onFound

  async function run() {
    setSearch({ state: 'busy' })
    try {
      const data = await readAction<NearbyNumbersData>('phoneNumber.searchNearby', { areaCode })
      setSearch({ state: 'done', data })
      found.current?.(data)
    } catch {
      setSearch({ state: 'failed' })
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per area code; `run` reads only it
  useEffect(() => {
    if (autoSearch && candidates.length > 0) void run()
  }, [autoSearch, areaCode])

  const done = search.state === 'done' ? search.data : null
  // Nothing to search for a place without overlays or neighbours (Alaska, Hawaii): the message alone.
  const action = candidates.length > 0 && !done && (
    <Button
      size="sm"
      busy={search.state === 'busy'}
      onClick={() => void run()}
      title={t('settings.areaCode.nearby.searchTip', { codes: format.list(candidates) })}
    >
      {t('settings.areaCode.nearby.search')}
    </Button>
  )
  return (
    <>
      <Note tone="danger" action={action}>
        {message}
        {search.state === 'failed' && <> {t('settings.areaCode.nearby.failed')}</>}
      </Note>
      {done && (
        <div className="ac-nearby" role="group" aria-label={t('settings.areaCode.nearby.found')}>
          {done.free.length ? (
            <>
              <p className="ac-nearby-t">{t('settings.areaCode.nearby.found')}</p>
              <div className="ac-nearby-list">
                {done.free.map(f => {
                  const a = buyableAreaCode(f.code)
                  return (
                    <Button
                      key={f.code}
                      size="sm"
                      variant="ghost"
                      className="ac-nearby-opt"
                      onClick={() => onPick(f.code)}
                    >
                      {a ? areaCodeLabel(a) : f.code}
                      {f.sameArea && <span className="ac-nearby-tag">{t('settings.areaCode.nearby.sameArea')}</span>}
                    </Button>
                  )
                })}
              </div>
            </>
          ) : (
            <p className="ac-nearby-t">{t('settings.areaCode.nearby.none', { codes: format.list(done.searched) })}</p>
          )}
        </div>
      )}
    </>
  )
}
