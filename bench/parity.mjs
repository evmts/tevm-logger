import assert from 'node:assert/strict'
import { pino } from 'pino'
import { createLogger } from '../dist/index.js'

const options = { name: 'bench', level: 'info' }
const cases = ['fresh', 'reused']
const samples = Object.fromEntries(cases.map((key) => [key, []]))
const results = []
const write = process.stdout.write
try {
	process.stdout.write = (line) => {
		results.push(JSON.parse(line))
		return true
	}
	for (let batch = 0; batch < 105; batch++) {
		for (const mode of batch % 2 ? cases : cases.toReversed()) {
			const logger = createLogger(options)
			results.length = 0
			const start = process.hrtime.bigint()
			for (let i = 0; i < 100; i++) {
				const instance = mode === 'fresh' ? createLogger(options) : logger
				instance.debug('suppressed')
				instance.info({ i }, 'call %s', i)
			}
			const elapsed = Number(process.hrtime.bigint() - start) / 100
			assert.equal(results.length, 100)
			const reference = pino(options)
			for (let i = 0; i < 100; i++) reference.info({ i }, 'call %s', i)
			for (let i = 0; i < 100; i++) {
				const { time, ...actual } = results[i]
				const { time: referenceTime, ...expected } = results[100 + i]
				assert.equal(typeof time, typeof referenceTime)
				assert.deepEqual(actual, expected)
			}
			if (batch >= 5) samples[mode].push(elapsed)
		}
	}
} finally {
	process.stdout.write = write
}
for (const [mode, values] of Object.entries(samples)) {
	values.sort((a, b) => a - b)
	const percentile = (p) => values[Math.ceil(values.length * p) - 1]
	console.log(mode, 'ns/op including JSON capture', {
		median: percentile(0.5),
		p95: percentile(0.95),
		p99: percentile(0.99),
		iqr: percentile(0.75) - percentile(0.25),
	})
}
