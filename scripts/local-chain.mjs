import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'

export async function freePort() {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address()
  await new Promise((done) => probe.close(done))
  return port
}

export async function startAnvil() {
  const port = process.env.REBOOK_ANVIL_PORT ?? await freePort()
  const rpc = `http://127.0.0.1:${port}`
  const child = spawn(process.env.ANVIL_BIN ?? 'anvil', [
    '--host', '127.0.0.1', '--port', String(port), '--chain-id', '31337', '--silent',
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  let spawnError
  child.once('error', (error) => { spawnError = error })
  child.stderr.on('data', () => {})
  for (let attempt = 0; attempt < 80; attempt++) {
    if (spawnError) throw new Error('Install Foundry to use the local demo. The Anvil binary was not found.')
    if (child.exitCode !== null) throw new Error('Anvil stopped before accepting connections.')
    try {
      const res = await fetch(rpc, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'eth_chainId', params: [], id: 1 }),
        signal: AbortSignal.timeout(300),
      })
      if ((await res.json()).result === '0x7a69') {
        return { rpc, close: () => child.kill('SIGTERM') }
      }
    } catch {}
    await delay(75)
  }
  child.kill('SIGTERM')
  throw new Error('Timed out waiting for local Anvil.')
}
