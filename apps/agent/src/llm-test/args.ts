// Validate run counts before resolving model or database configuration.
function positiveInteger(flag: string, value: string): number {
  const number = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1)
    throw new Error(`--${flag} must be a positive integer`)
  return number
}

export function runCounts(values: { runs?: string; concurrency?: string }, caseCount: number) {
  const runs = positiveInteger('runs', values.runs ?? '3')
  const concurrency = positiveInteger('concurrency', values.concurrency ?? '6')
  // The runner builds one job per case and run in a single JavaScript array.
  if (caseCount * runs > 0xffffffff) throw new Error('--runs is too large for the number of selected cases')
  return { runs, concurrency }
}
