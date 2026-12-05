import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { resolve } from 'node:path'
import { deploy } from './deploy.mjs'
import { startAnvil } from './local-chain.mjs'

try { process.loadEnvFile('.env') } catch (error) { if (error.code !== 'ENOENT') throw error }
const local = process.argv.includes('--local')
const production = process.argv.includes('--production')
const children = []
let anvil
let stopping = false

function stop(code) {
  if (stopping) return
  stopping = true
  children.forEach((child) => child.kill('SIGTERM'))
  anvil?.close()
  process.exitCode = code
}

function run(path, args) {
  const child = spawn(process.execPath, [path, ...args], { env: process.env, stdio: 'inherit' })
  children.push(child)
  child.on('exit', (code) => stop(code ?? 1))
  return child
}

try {
  if (local) {
    anvil = await startAnvil()
    process.env.ANVIL_RPC_URL = anvil.rpc
    process.env.CHAIN_MODE = 'local'
    delete process.env.OPERATOR_TOKEN
    await mkdir('.runtime', { recursive: true })
    const runtime = await mkdtemp(resolve('.runtime/demo-'))
    process.env.DEPLOYMENT_FILE = resolve(runtime, 'deployment.json')
    process.env.SQLITE_PATH = resolve(runtime, 'station.sqlite')
    await deploy('local', { file: process.env.DEPLOYMENT_FILE })
  }
  const api = run('api/server.mjs', [])
  const port = process.env.PORT ?? '8787'
  for (let attempt = 0; attempt < 100; attempt++) {
    if (api.exitCode !== null) throw new Error('The API stopped during startup.')
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) break
    } catch {}
    if (attempt === 99) throw new Error('Timed out waiting for the API.')
    await delay(125)
  }
  if (!production) {
    run('node_modules/vite/bin/vite.js', ['--config', 'web/vite.config.mjs', '--strictPort'])
  }
  process.on('SIGINT', () => stop(0))
  process.on('SIGTERM', () => stop(0))
  await once(api, 'exit')
} catch (error) {
  console.error(error.shortMessage ?? error.message)
  stop(1)
}
