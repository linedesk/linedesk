import { describe, expect, it } from 'vitest'
import { runCounts } from './args.ts'

describe('LLM test run counts', () => {
  it('keeps defaults and allows positive integer overrides', () => {
    expect(runCounts({}, 85)).toEqual({ runs: 3, concurrency: 6 })
    expect(runCounts({ runs: '1', concurrency: '12' }, 85)).toEqual({ runs: 1, concurrency: 12 })
  })

  for (const flag of ['runs', 'concurrency'] as const) {
    it.each(['0', '-1', '2.5', 'Infinity', 'NaN', 'typo', '', ' ', '1e2', '0x10', '9007199254740992'])(
      `rejects invalid --${flag} value %j`,
      value => {
        expect(() => runCounts({ [flag]: value }, 85)).toThrow(`--${flag} must be a positive integer`)
      },
    )
  }

  it('rejects an impossible job array without allocating it', () => {
    expect(() => runCounts({ runs: '4294967296' }, 1)).toThrow(/--runs is too large/)
    expect(() => runCounts({ runs: '2147483648' }, 2)).toThrow(/--runs is too large/)
  })
})
