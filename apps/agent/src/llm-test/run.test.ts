import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const script = fileURLToPath(new URL('./run.ts', import.meta.url))

// Run the real CLI without loading an install's .env, database or paid model keys.
function cli(...args: string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
    timeout: 10000,
  })
}

describe('LLM test runner CLI', () => {
  it.each(['--runs=2.5', '--runs=0', '--runs=typo', '--concurrency=0', '--concurrency=1.5'])(
    'rejects %s before looking up model configuration',
    flag => {
      const result = cli(flag)
      expect(result.error).toBeUndefined()
      expect(result.status).toBe(2)
      expect(result.stderr).toContain(`${flag.split('=')[0]} must be a positive integer`)
      expect(result.stderr).not.toContain('DATABASE_URL')
    },
    15000,
  )

  it('supports help and list without a model', () => {
    for (const [flag, expected] of [
      ['--help', 'runs per case'],
      ['--list', 'cases'],
    ]) {
      const result = cli(flag!)
      expect(result.error).toBeUndefined()
      expect(result.status).toBe(0)
      expect(result.stdout).toContain(expected!)
    }
  }, 30000)
})
