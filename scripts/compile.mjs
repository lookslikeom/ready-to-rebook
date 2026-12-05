import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import solc from 'solc'

const chainDir = fileURLToPath(new URL('../chain/', import.meta.url))

export async function compileContracts() {
  const files = (await readdir(resolve(chainDir, 'contracts'))).filter((name) => name.endsWith('.sol'))
  const sources = Object.fromEntries(await Promise.all(files.map(async (name) => [
    name,
    { content: await readFile(resolve(chainDir, 'contracts', name), 'utf8') },
  ])))
  const result = JSON.parse(solc.compile(JSON.stringify({
    language: 'Solidity',
    sources,
    settings: {
      evmVersion: 'cancun',
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } },
    },
  })))
  const errors = (result.errors ?? []).filter((entry) => entry.severity === 'error')
  if (errors.length) throw new Error(errors.map((entry) => entry.formattedMessage).join('\n'))

  const artifacts = Object.entries(result.contracts).flatMap(([source, contracts]) =>
    Object.entries(contracts).map(([name, contract]) => [name, {
      contractName: name,
      sourceName: source,
      abi: contract.abi,
      bytecode: `0x${contract.evm.bytecode.object}`,
      deployedBytecode: `0x${contract.evm.deployedBytecode.object}`,
      compiler: solc.version(),
    }]))
  await Promise.all(artifacts.map(async ([name, artifact]) => {
    const target = resolve(chainDir, 'artifacts', `${name}.json`)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, JSON.stringify(artifact, null, 2) + '\n')
  }))
  return Object.fromEntries(artifacts)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const artifacts = await compileContracts()
  console.log(`Compiled ${Object.keys(artifacts).length} Solidity artifacts`)
}
