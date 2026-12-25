// Local timing of four operations. stdout.write is stubbed, so no terminal or disk cost is included.
// Usage: node timing.mjs <path to tevm-logger checkout with pino installed>
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { createLogger } = await import(pathToFileURL(`${resolve(process.argv[2])}/src/createLogger.js`).href)
const realWrite = process.stdout.write
const N = 2000
const BATCHES = 105
const WARMUP = 5
let bytes = 0
process.stdout.write = (l) => {
	bytes += l.length
	return true
}
const parent = createLogger({ name: 'rpc', level: 'info' })
const child = parent.child({ requestId: 'abc' })
const ops = {
	'suppressed debug': () => child.debug({ method: 'eth_call' }, 'handling %s', 'request'),
	'emitted info': () => child.info({ method: 'eth_call' }, 'handling %s', 'request'),
	'create child': () => parent.child({ requestId: 'abc' }),
	'create logger': () => createLogger({ name: 'rpc', level: 'info' }),
}
const samples = Object.fromEntries(Object.keys(ops).map((k) => [k, []]))
for (let b = 0; b < BATCHES; b++) {
	for (const [k, f] of Object.entries(ops)) {
		const t = process.hrtime.bigint()
		for (let i = 0; i < N; i++) f()
		const e = Number(process.hrtime.bigint() - t) / N
		if (b >= WARMUP) samples[k].push(e)
	}
}
process.stdout.write = realWrite
if (bytes === 0) throw new Error('nothing was written')
const result = { node: process.version, callsPerBatch: N, batches: BATCHES - WARMUP, unit: 'ns/op', ops: {} }
for (const [k, v] of Object.entries(samples)) {
	v.sort((a, b) => a - b)
	const p = (q) => +v[Math.ceil(v.length * q) - 1].toFixed(1)
	result.ops[k] = { median: p(0.5), p25: p(0.25), p75: p(0.75), p95: p(0.95) }
}
console.log(JSON.stringify(result, null, 1))
