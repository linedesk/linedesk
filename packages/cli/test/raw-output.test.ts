import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it('writes recording bytes to stdout before the server finishes', async () => {
  const first = Buffer.from([0, 255])
  const last = Buffer.from([128, 10])
  const server = createServer((_req, res) => {
    res.write(first)
    finish = () => res.end(last)
  })
  let finish: () => void
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('expected a local TCP port')
  const cli = fileURLToPath(new URL('../bin/linedesk.ts', import.meta.url))
  const child = spawn(process.execPath, [cli, 'get', '/v1/calls/demo/recording', '--raw'], {
    env: { ...process.env, LINEDESK_URL: `http://127.0.0.1:${address.port}`, LINEDESK_API_KEY: 'ldp_test' },
  })
  const closed = once(child, 'close')
  const chunks: Buffer[] = []
  child.stdout.on('data', (chunk: Buffer) => {
    chunks.push(chunk)
    if (Buffer.concat(chunks).equals(first)) finish()
  })
  const timeout = setTimeout(() => child.kill(), 4000)
  try {
    expect((await closed)[0]).toBe(0)
    expect(Buffer.concat(chunks)).toEqual(Buffer.concat([first, last]))
  } finally {
    clearTimeout(timeout)
    server.closeAllConnections()
    server.close()
  }
})
