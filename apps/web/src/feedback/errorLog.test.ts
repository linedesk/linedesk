// The bug report's error log (errorLog.ts): what survives into a report, and what is cut.
// The module keeps its list in module-level state, so every test starts from a fresh import.
import { afterEach, describe, expect, test, vi } from 'vitest'

const originalError = console.error

/** A fresh copy of the module: an empty list, console.error unwrapped. */
async function fresh() {
  vi.resetModules()
  return import('./errorLog.ts')
}

afterEach(() => {
  console.error = originalError
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('logError', () => {
  test('keeps only the newest 20 entries', async () => {
    const { logError, recentErrors } = await fresh()
    for (let i = 1; i <= 25; i++) logError(`error ${i}`)
    const errors = recentErrors()
    expect(errors).toHaveLength(20)
    expect(errors[0]?.text).toBe('error 6')
    expect(errors[19]?.text).toBe('error 25')
  })

  test('cuts a line at 400 characters', async () => {
    const { logError, recentErrors } = await fresh()
    logError('a'.repeat(500))
    const errors = recentErrors()
    expect(errors).toHaveLength(1)
    expect(errors[0]?.text).toHaveLength(400)
  })

  test('an Error is shown as name, message and its first stack line', async () => {
    const { logError, recentErrors } = await fresh()
    const error = new Error('boom')
    error.stack = 'Error: boom\n    at doThing (src/thing.ts:10:5)\n    at other (src/other.ts:2:1)'
    logError(error)
    expect(recentErrors()[0]?.text).toBe('Error: boom (at doThing (src/thing.ts:10:5))')
  })

  test('an Error without a stack line is just name and message', async () => {
    const { logError, recentErrors } = await fresh()
    const error = new Error('boom')
    error.stack = 'Error: boom'
    logError(error)
    expect(recentErrors()[0]?.text).toBe('Error: boom')
  })

  test('an email address in the text is scrubbed', async () => {
    const { logError, recentErrors } = await fresh()
    logError('write to jane@example.com please')
    expect(recentErrors()[0]?.text).toBe('write to [email] please')
  })

  test('a phone number in the text is scrubbed', async () => {
    const { logError, recentErrors } = await fresh()
    logError('call 503-555-0142')
    expect(recentErrors()[0]?.text).toBe('call [phone …42]')
  })

  test('empty text is skipped', async () => {
    const { logError, recentErrors } = await fresh()
    logError('')
    logError('   ')
    logError()
    expect(recentErrors()).toHaveLength(0)
  })

  test('several arguments are joined with a space', async () => {
    const { logError, recentErrors } = await fresh()
    logError('call failed', { retry: 1 })
    expect(recentErrors()[0]?.text).toBe('call failed {"retry":1}')
  })
})

describe('errorsText', () => {
  test('joins time and text, one line per error', async () => {
    const { errorsText } = await fresh()
    expect(
      errorsText([
        { at: '2026-12-07T10:00:00.000Z', text: 'first' },
        { at: '2026-12-07T10:01:00.000Z', text: 'second' },
      ]),
    ).toBe('2026-12-07T10:00:00.000Z first\n2026-12-07T10:01:00.000Z second')
  })

  test('an empty list is an empty string', async () => {
    const { errorsText } = await fresh()
    expect(errorsText([])).toBe('')
  })
})

describe('startErrorLog', () => {
  test('wraps console.error only once', async () => {
    const addEventListener = vi.fn()
    vi.stubGlobal('window', { addEventListener })
    const { logError, recentErrors, startErrorLog } = await fresh()
    const seen: unknown[][] = []
    console.error = (...args: unknown[]) => {
      seen.push(args)
    }
    startErrorLog()
    startErrorLog()
    console.error('boom')
    expect(recentErrors()).toHaveLength(1)
    expect(recentErrors()[0]?.text).toBe('boom')
    expect(seen).toEqual([['boom']])
    expect(addEventListener).toHaveBeenCalledTimes(2)
    expect(addEventListener).toHaveBeenNthCalledWith(1, 'error', expect.any(Function))
    expect(addEventListener).toHaveBeenNthCalledWith(2, 'unhandledrejection', expect.any(Function))
    // The log still works after the wrapper: logError itself is untouched.
    logError('direct')
    expect(recentErrors()).toHaveLength(2)
  })

  test('without a window there is nothing to wrap', async () => {
    const { startErrorLog } = await fresh()
    expect(() => startErrorLog()).not.toThrow()
    expect(console.error).toBe(originalError)
  })
})
