// Server admin's lists load apart from usage: a failing usage request must not take the workspaces and users with it.
import { afterEach, expect, test, vi } from 'vitest'
import { loadAdminLists, loadAdminUsage } from './api.ts'

const answers: Record<string, () => Response> = {
  '/v1/admin/workspaces': () => Response.json({ workspaces: [{ id: 'ws-1', name: 'Brightwater Plumbing & Heating' }] }),
  '/v1/admin/users': () => Response.json({ users: [{ id: 'u-1', name: 'Mike Brennan' }] }),
  '/v1/admin/usage': () => Response.json({ error: 'Usage took too long' }, { status: 504 }),
}

afterEach(() => vi.unstubAllGlobals())

test('a failing usage request still loads the workspaces and users', async () => {
  vi.stubGlobal('fetch', async (url: string) => answers[url]!())
  const lists = await loadAdminLists()
  expect(lists.workspaces.map(w => w.id)).toEqual(['ws-1'])
  expect(lists.users.map(u => u.id)).toEqual(['u-1'])
  await expect(loadAdminUsage()).rejects.toThrow('Usage took too long')
})

test('the lists never ask for usage, and usage asks only for itself', async () => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    return url === '/v1/admin/usage' ? Response.json({ months: 12, usage: [] }) : answers[url]!()
  })
  await loadAdminLists()
  expect(asked).toEqual(['/v1/admin/workspaces', '/v1/admin/users'])
  asked.length = 0
  expect(await loadAdminUsage()).toEqual({ usage: [], usageMonths: 12 })
  expect(asked).toEqual(['/v1/admin/usage'])
})
