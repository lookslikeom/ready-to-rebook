import { randomBytes } from 'node:crypto'
import { chmod, stat, writeFile } from 'node:fs/promises'
import { Wallet } from 'ethers'

const file = new URL('../.env', import.meta.url)
try {
  await stat(file)
  console.error('An .env already exists. Keep it and configure any missing values from .env.example.')
  process.exitCode = 1
} catch (error) {
  if (error.code !== 'ENOENT') throw error
  const deployer = Wallet.createRandom()
  const inspector = Wallet.createRandom()
  const borrower = Wallet.createRandom()
  const values = {
    CHAIN_MODE: 'omni',
    DEPLOYER_PRIVATE_KEY: deployer.privateKey,
    INSPECTOR_PRIVATE_KEY: inspector.privateKey,
    BORROWER_PRIVATE_KEY: borrower.privateKey,
    OPERATOR_TOKEN: randomBytes(24).toString('hex'),
  }
  await writeFile(file, Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join(''), {
    mode: 0o600, flag: 'wx',
  })
  await chmod(file, 0o600)
  console.log(JSON.stringify({
    note: 'Generated three isolated testnet wallets. Only public addresses are displayed.',
    deployer: deployer.address, inspector: inspector.address, borrower: borrower.address,
  }, null, 2))
}
