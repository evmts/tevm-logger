// Reads app.mjs output on stdin and decides whether the tutorial worked.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const rows = readFileSync(0, 'utf8')
	.trimEnd()
	.split('\n')
	.map((l) => JSON.parse(l))
assert.equal(rows.length, 3) // debug was dropped
assert.deepEqual(
	rows.map((r) => r.level),
	[30, 50, 30],
)
assert.deepEqual(
	rows.map((r) => r.name),
	['rpc', 'rpc', 'rpc'],
)
assert.deepEqual(
	rows.map((r) => r.requestId),
	['abc', 'abc', undefined],
)
assert.equal(rows[0].method, 'eth_call')
assert.equal(rows[0].msg, 'handling request')
assert.equal(rows[1].err.type, 'TypeError')
console.log('OK: 3 records, requestId on child records only')
