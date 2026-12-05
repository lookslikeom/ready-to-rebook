import { build } from 'vite'
import { compileContracts } from './compile.mjs'

await compileContracts()
process.env.REBOOK_BROWSER_DEMO = '1'
await build({ configFile: 'web/vite.config.mjs' })
