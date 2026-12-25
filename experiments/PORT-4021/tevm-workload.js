// Usage: ARM=candidate TEVM_ENV=/path/with/node_modules node --import ./tevm-hook.js tevm-workload.js > out.ndjson
// Runs real eth_call requests against an in-memory Tevm node and reports timings on fd 2.
import { writeSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { recorder } from './arms.js'

const env = process.env['TEVM_ENV']
if (!env) throw new Error('Set TEVM_ENV to a directory in which `tevm` is installed')
const { createMemoryClient } = await import(
	pathToFileURL(
		createRequire(`${env}/`)
			.resolve('tevm')
			.replace(/index\.cjs$/, 'index.js'),
	).href
)
const calls = Number(process.env['CALLS'] ?? 200)
const failEvery = Number(process.env['FAIL_EVERY'] ?? 20)
const concurrency = Number(process.env['CONCURRENCY'] ?? 1)
const warmup = Number(process.env['WARMUP'] ?? 40)

const client = createMemoryClient({ loggingLevel: 'warn' })
await client.tevmReady()
// PUSH0 CALLDATALOAD PUSH1 7 JUMPI PUSH0 PUSH0 RETURN | JUMPDEST PUSH0 PUSH0 REVERT: reverts when word 0 is non-zero.
const to = `0x${'c0'.repeat(20)}`
await client.tevmSetAccount({ address: to, deployedBytecode: '0x5f356008575f5ff35b5f5ffd' })

const word = (/** @type {number} */ n) => n.toString(16).padStart(64, '0')
/** Word 0 selects revert, word 1 is a marker unique to the request. */
const run = async (/** @type {number} */ i, /** @type {string} */ prefix) => {
	const fails = failEvery > 0 && i % failEvery === failEvery - 1
	const data = `0x${word(fails ? 1 : 0)}${word(0xabc00000 + i)}`
	const start = performance.now()
	const result = await recorder.scope(
		`${prefix}${i}`,
		() => client.tevmCall({ to, data, value: 0n, gas: 100000n + BigInt(i), throwOnFail: false }),
		(/** @type {{ errors?: unknown[] }} */ r) => (r.errors?.length ?? 0) > 0,
	)
	if ((result.errors?.length ?? 0) > 0 !== fails) throw new Error(`call ${i}: expected fails=${fails}`)
	return performance.now() - start
}

for (let i = 0; i < warmup; i++) await run(i * failEvery, 'warmup-')
globalThis.gc?.()
const heapBefore = process.memoryUsage().heapUsed
const times = []
const start = performance.now()
for (let i = 0; i < calls; i += concurrency) {
	const batch = Array.from({ length: Math.min(concurrency, calls - i) }, (_, j) => run(i + j, 'call-'))
	times.push(...(await Promise.all(batch)))
}
const total = performance.now() - start
globalThis.gc?.()
times.sort((a, b) => a - b)
const at = (/** @type {number} */ p) => times[Math.min(times.length - 1, Math.floor(times.length * p))]
const report = {
	arm: process.env['ARM'],
	p50: at(0.5),
	p95: at(0.95),
	p99: at(0.99),
	msPerCall: total / calls,
	heapGrowthKiB: (process.memoryUsage().heapUsed - heapBefore) / 1024,
	stats: recorder.stats,
}
writeSync(2, `${JSON.stringify(report)}\n`)
