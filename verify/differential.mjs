import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createLogger } from '../dist/index.js'

const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal']
const rows = readFileSync(0, 'utf8').trimEnd().split('\n')
assert.equal(rows.length, 8192)
const write = process.stdout.write
let lines = []
try {
	process.stdout.write = (line) => {
		lines.push(String(line))
		return true
	}
	for (const [i, row] of rows.entries()) {
		const expected = JSON.parse(row)
		const parent = createLogger({ name: 'rpc', level: levels[Math.floor(i / 6) % 6] })
		const logger = Math.floor(i / 36) % 2 === 0 ? parent.child({}, { redact: ['payload.token'] }) : parent
		const payload = { token: `token-${i}`, requestId: i }
		lines = []
		logger[levels[i % 6]]({ payload }, 'rpc %s', `${i}\n"%s\\λ`)
		assert.equal(lines.length, Number(expected.emit))
		if (expected.emit) {
			const parts = lines[0].split('\n')
			assert.equal(parts.length, 2)
			const [record, end] = parts
			assert.equal(end, '')
			const { level, name, msg, payload: actual } = JSON.parse(record)
			assert.deepEqual(
				[level, name, msg, actual],
				[10 * (expected.severity + 1), 'rpc', expected.msg, { token: expected.token, requestId: i }],
			)
		}
		assert.equal(payload.token, `token-${i}`)
		lines = []
		parent.fatal({ payload })
		assert.deepEqual(JSON.parse(lines[0]).payload, payload)
	}
} finally {
	process.stdout.write = write
}
console.log(`${rows.length} Lean/runtime vectors passed`)
