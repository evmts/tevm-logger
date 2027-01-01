// Usage: TEVM_ENV=/path node compare.js [rounds]. Runs every arm in fresh processes, interleaved, and checks the output.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { availableParallelism, loadavg } from 'node:os'
import { fileURLToPath } from 'node:url'

const file = (/** @type {string} */ name) => fileURLToPath(new URL(name, import.meta.url))
const arms = ['original-warn', 'original-debug', 'pino-ring', 'pino-ring-exact', 'candidate']

const run = (/** @type {string} */ arm, /** @type {Record<string, string | number>} */ options) => {
	const { status, stdout, stderr } = spawnSync(
		process.execPath,
		['--expose-gc', '--import', file('./tevm-hook.js'), file('./tevm-workload.js')],
		{
			encoding: 'utf8',
			maxBuffer: 2 ** 30,
			env: { ...process.env, ARM: arm, ...Object.fromEntries(Object.entries(options).map(([k, v]) => [k, String(v)])) },
		},
	)
	assert.equal(status, 0, stderr)
	return {
		report: JSON.parse(stderr.trim().split('\n').at(-1) ?? ''),
		bytes: Buffer.byteLength(stdout),
		lines: stdout.split('\n').filter(Boolean),
	}
}
const median = (/** @type {number[]} */ values) => values.toSorted((a, b) => a - b)[values.length >> 1]
const step = (/** @type {any} */ { name, msg }) => `${name}: ${msg}`

console.log(`node ${process.version}, ${availableParallelism()} CPUs, load ${loadavg()[0].toFixed(2)}`)

const inversions = (/** @type {any[]} */ records) =>
	records.filter(({ time }, i) => i > 0 && time < records[i - 1].time).length
/** Counts records per step. Block hashes depend on the clock, so they are masked. */
const count = (/** @type {any[]} */ records, /** @type {Map<string, number>} */ into = new Map(), sign = 1) => {
	for (const record of records) {
		const key = step(record).replace(/0x[0-9a-f]+/g, '0x')
		into.set(key, (into.get(key) ?? 0) + sign)
		if (into.get(key) === 0) into.delete(key)
	}
	return into
}

console.log('\n1. Completeness: replayed histories against the original at debug (serial, all calls fail)')
const all = { CALLS: 10, WARMUP: 0, FAIL_EVERY: 1 }
const reference = run('original-debug', all).lines.map((line) => JSON.parse(line))
const setup = run('original-debug', { ...all, CALLS: 0 }).lines.map((line) => JSON.parse(line))
// What the calls themselves logged is everything minus what setup alone logs.
const expected = count(setup, count(reference), -1)
console.log(`   original-debug: ${reference.length} records, ${inversions(reference)} time inversions in the output`)
/** @type {string[][]} */
const orders = []
for (const arm of ['pino-ring', 'candidate']) {
	const replayed = run(arm, all).lines.map((line) => JSON.parse(line))
	assert.deepEqual([...count(replayed)].toSorted(), [...expected].toSorted())
	orders.push(replayed.map((record) => step(record).replace(/0x[0-9a-f]+/g, '0x')))
	console.log(
		`   ${arm}: ${replayed.length} records in ${new Set(replayed.map(({ scope }) => scope)).size} histories, same steps as the original, ${inversions(replayed)} time inversions`,
	)
}
assert.deepEqual(orders[0], orders[1])

console.log('\n2. Isolation: 8 concurrent calls, 1 of every 20 fails, each call carries a unique marker')
const mixed = { CALLS: 200, WARMUP: 0, FAIL_EVERY: 20, CONCURRENCY: 8 }
for (const arm of arms) {
	const records = run(arm, mixed).lines.map((line) => ({ line, record: JSON.parse(line) }))
	const marked = records.filter(({ line }) => /0abc[0-9a-f]{5}/.test(line))
	const scoped = records.filter(({ record }) => record.scope !== undefined)
	const foreign = scoped.filter(({ line, record }) => {
		const expected = (0xabc00000 + Number(record.scope.slice(5))).toString(16)
		return [...line.matchAll(/0(abc[0-9a-f]{5})/g)].some(([, marker]) => marker !== expected)
	})
	const own = scoped.filter(({ line }) => /0abc[0-9a-f]{5}/.test(line))
	const histories = new Set(scoped.map(({ record }) => record.scope))
	console.log(
		`   ${arm.padEnd(16)} lines ${String(records.length).padStart(6)}, attributable to a request ${scoped.length || marked.length}, failing calls with a complete history ${histories.size}/10, marker lines ${own.length}, foreign ${foreign.length}`,
	)
}

console.log('\n3. Exact integers: balances that a JSON consumer reads back unchanged')
for (const arm of ['original-debug', 'pino-ring', 'pino-ring-exact', 'candidate']) {
	const balances = run(arm, all).lines.flatMap((line) => {
		const raw = /"balance":"?(\d+)/.exec(line)?.[1]
		return raw === undefined || BigInt(raw) <= 2n ** 53n ? [] : [BigInt(JSON.parse(line).balance) === BigInt(raw)]
	})
	console.log(`   ${arm.padEnd(16)} ${balances.filter(Boolean).length}/${balances.length} balances above 2^53 exact`)
}

const rounds = Number(process.argv[2] ?? 7)
if (rounds === 0) process.exit(0)
for (const [title, options] of /** @type {[string, Record<string, number>][]} */ ([
	['4. Cost: serial calls, 1 of every 20 fails', { CALLS: 200, FAIL_EVERY: 20 }],
	['5. Adverse: every call fails', { CALLS: 100, FAIL_EVERY: 1 }],
])) {
	console.log(`\n${title} (${rounds} interleaved fresh processes per arm)`)
	/** @type {Record<string, ReturnType<typeof run>[]>} */
	const results = Object.fromEntries(arms.map((arm) => [arm, []]))
	for (let round = 0; round < rounds; round++) {
		const order = arms.map((_, i) => arms[(i + round) % arms.length])
		for (const arm of round % 2 ? order.toReversed() : order) results[arm].push(run(arm, options))
	}
	for (const arm of arms) {
		const of = (/** @type {'p50' | 'p95' | 'msPerCall' | 'heapGrowthKiB'} */ key) =>
			results[arm].map(({ report }) => report[key])
		const paired = results[arm].map(({ report }, i) => (report.p50 / results['original-warn'][i].report.p50 - 1) * 100)
		console.log(
			`   ${arm.padEnd(16)} p50 ${median(of('p50')).toFixed(2)} ms  p95 ${median(of('p95')).toFixed(2)} ms  p50 vs warn ${median(paired).toFixed(1)}% [${Math.min(...paired).toFixed(1)}, ${Math.max(...paired).toFixed(1)}]  heap ${median(of('heapGrowthKiB')).toFixed(0)} KiB  output ${results[arm][0].bytes} B`,
		)
	}
}
