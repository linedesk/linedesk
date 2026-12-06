import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { configDir, configPath, normalizeUrl, readConfig, removeConfig, writeConfig } from '../src/config.ts'

const onWindows = process.platform === 'win32'
const mode = async (path: string) => (await stat(path)).mode & 0o777

// Every test gets its own folder as XDG_CONFIG_HOME and an env without LINEDESK_URL or LINEDESK_API_KEY, so nothing
// reads or writes the real home folder.
let root: string
let env: NodeJS.ProcessEnv
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'linedesk-cli-config-'))
  env = { XDG_CONFIG_HOME: root }
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('configPath', () => {
  it('honours XDG_CONFIG_HOME', () => {
    expect(configDir(env)).toBe(join(root, 'linedesk'))
    expect(configPath(env)).toBe(join(root, 'linedesk', 'config.json'))
  })
  it('falls back to ~/.config/linedesk without XDG_CONFIG_HOME', () => {
    expect(configPath({})).toBe(join(homedir(), '.config', 'linedesk', 'config.json'))
    expect(configPath({ XDG_CONFIG_HOME: '' })).toBe(join(homedir(), '.config', 'linedesk', 'config.json'))
  })
})

describe('writeConfig and readConfig', () => {
  const config = { url: 'https://linedesk.example.com', key: 'ldp_test', workspace: 'w_1' }

  it('gives back what was written', async () => {
    await writeConfig(config, env)
    expect(await readConfig(env)).toEqual(config)
  })
  it.skipIf(onWindows)('makes the file readable by its owner only, and its folder 0700', async () => {
    await writeConfig(config, env)
    expect(await mode(configPath(env))).toBe(0o600)
    expect(await mode(configDir(env))).toBe(0o700)
  })
  it.skipIf(onWindows)('narrows a file that was there before with a wider mode', async () => {
    await mkdir(configDir(env), { recursive: true, mode: 0o700 })
    await writeFile(configPath(env), '{}\n', { mode: 0o644 })
    await chmod(configPath(env), 0o644)
    expect(await mode(configPath(env))).toBe(0o644)
    await writeConfig(config, env)
    expect(await mode(configPath(env))).toBe(0o600)
    expect(await readConfig(env)).toEqual(config)
  })
  it('creates the folders when XDG_CONFIG_HOME does not exist yet', async () => {
    const nested = { XDG_CONFIG_HOME: join(root, 'not', 'there', 'yet') }
    await writeConfig(config, nested)
    expect(await readConfig(nested)).toEqual(config)
  })
  it('returns {} when the file is missing', async () => {
    expect(await readConfig(env)).toEqual({})
  })
  it('returns {} when the file is not valid JSON', async () => {
    await mkdir(configDir(env), { recursive: true })
    await writeFile(configPath(env), 'not json {')
    expect(await readConfig(env)).toEqual({})
  })
  it('lets LINEDESK_URL and LINEDESK_API_KEY win over the file and keeps the stored workspace', async () => {
    await writeConfig(config, env)
    const fromEnv = { ...env, LINEDESK_URL: 'https://other.example.com', LINEDESK_API_KEY: 'ldp_env' }
    expect(await readConfig(fromEnv)).toEqual({
      url: 'https://other.example.com',
      key: 'ldp_env',
      workspace: 'w_1',
    })
  })
  it('lets each variable win on its own and ignores one that is empty', async () => {
    await writeConfig(config, env)
    expect(await readConfig({ ...env, LINEDESK_URL: 'https://other.example.com' })).toEqual({
      ...config,
      url: 'https://other.example.com',
    })
    expect(await readConfig({ ...env, LINEDESK_API_KEY: 'ldp_env', LINEDESK_URL: '' })).toEqual({
      ...config,
      key: 'ldp_env',
    })
  })
  it('replaces the whole file, so a field left out is gone', async () => {
    await writeConfig(config, env)
    await writeConfig({ url: 'https://other.example.com', key: 'ldp_new' }, env)
    expect(await readConfig(env)).toEqual({ url: 'https://other.example.com', key: 'ldp_new' })
  })
  it('uses LINEDESK_URL and LINEDESK_API_KEY without a file', async () => {
    const fromEnv = { ...env, LINEDESK_URL: 'https://other.example.com', LINEDESK_API_KEY: 'ldp_env' }
    expect(await readConfig(fromEnv)).toEqual({ url: 'https://other.example.com', key: 'ldp_env' })
  })
})

describe('removeConfig', () => {
  it('deletes the file', async () => {
    await writeConfig({ url: 'https://linedesk.example.com', key: 'ldp_test' }, env)
    await removeConfig(env)
    await expect(stat(configPath(env))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readConfig(env)).toEqual({})
  })
  it('leaves the folder and anything else in it', async () => {
    await writeConfig({ url: 'https://linedesk.example.com', key: 'ldp_test' }, env)
    const other = join(configDir(env), 'other.json')
    await writeFile(other, '{}')
    await removeConfig(env)
    expect((await stat(other)).isFile()).toBe(true)
  })
  it('does not fail when there is no file', async () => {
    await expect(removeConfig(env)).resolves.toBeUndefined()
  })
  it('does not fail when there is no folder either', async () => {
    await expect(removeConfig({ XDG_CONFIG_HOME: join(root, 'missing') })).resolves.toBeUndefined()
  })
})

describe('normalizeUrl', () => {
  it('drops trailing slashes', () => {
    expect(normalizeUrl('https://linedesk.example.com/')).toBe('https://linedesk.example.com')
    expect(normalizeUrl('https://linedesk.example.com///')).toBe('https://linedesk.example.com')
  })
  it('keeps a path', () => {
    expect(normalizeUrl('https://example.com/linedesk/')).toBe('https://example.com/linedesk')
    expect(normalizeUrl('https://example.com:8443/a/b')).toBe('https://example.com:8443/a/b')
  })
  it('keeps only the address: no query, #fragment or user:password@', () => {
    expect(normalizeUrl('https://example.com/linedesk/?x=1#top')).toBe('https://example.com/linedesk')
    expect(normalizeUrl('https://mike:pass-0123456789@example.com/')).toBe('https://example.com')
  })
  it('refuses text that is not an address', () => {
    expect(() => normalizeUrl('linedesk.example.com')).toThrow()
    expect(() => normalizeUrl('')).toThrow()
  })
  it('accepts http:// for localhost, 127.0.0.1 and [::1]', () => {
    expect(normalizeUrl('http://localhost:3100/')).toBe('http://localhost:3100')
    expect(normalizeUrl('http://127.0.0.1:3100')).toBe('http://127.0.0.1:3100')
    expect(normalizeUrl('http://[::1]:3100/')).toBe('http://[::1]:3100')
  })
  it('refuses http:// for any other host', () => {
    expect(() => normalizeUrl('http://linedesk.example.com')).toThrow(/https:\/\//)
    expect(() => normalizeUrl('http://192.168.1.10:3100')).toThrow(/https:\/\//)
    expect(() => normalizeUrl('http://localhost.example.com')).toThrow(/https:\/\//)
  })
  it('refuses other protocols', () => {
    expect(() => normalizeUrl('ftp://localhost')).toThrow(/https:\/\//)
  })
})
