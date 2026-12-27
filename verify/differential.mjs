import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createLogger } from '../dist/index.js'

const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal']
const rows = readFileSync(0, 'utf8').trimEnd().split('\n')
const staticCases = 8192
const traces = 128
const steps = 16
assert.equal(rows.length, staticCases + traces * steps)
const write = process.stdout.write
let lines = []

function checkTrees(updates) {
	const firstSeed = JSON.parse(updates[0]).seed
	const seen = new Set()
	let nodes = []
	let grandchildSet = false
	let inherited = false
	let isolated = false
	let masked = false
	for (const [i, row] of updates.entries()) {
		const { seed, step, target, level, probes } = JSON.parse(row)
		const label = `seed=${seed} step=${step} target=${target} level=${levels[level]}`
		assert.equal(seed, firstSeed + Math.floor(i / steps), label)
		assert.equal(step, i % steps, label)
		if (step === 0) {
			assert.equal(target, 0, label)
			const root = createLogger({ name: 'tree', level: levels[level] })
			const child = root.child({})
			nodes = [root, child, root.child({}), child.child({})]
			grandchildSet = false
		} else {
			const before = nodes.map((node) => node.level)
			nodes[target].level = levels[level]
			const changed = (index) => nodes[index].level !== before[index]
			if (target === 3) grandchildSet = true
			if (target === 0 && changed(0)) {
				if (changed(1) && changed(3)) inherited = true
				if (!changed(1) && changed(2) && nodes[1].level !== nodes[0].level) isolated = true
			}
			if (target === 1 && grandchildSet && changed(1) && !changed(3) && nodes[3].level !== nodes[1].level) {
				masked = true
			}
		}
		assert.equal(probes.length, nodes.length, label)
		for (const [index, logger] of nodes.entries()) {
			const { level: threshold, emit } = probes[index]
			const context = `${label} node=${index}`
			assert.equal(logger.level, levels[threshold], context)
			assert.equal(emit.length, levels.length, context)
			seen.add(`${index}:${threshold}`)
			for (const [severity, method] of levels.entries()) {
				const msg = `${context} method=${method}`
				lines = []
				logger[method](msg)
				assert.equal(lines.length, Number(emit[severity]), msg)
				if (emit[severity]) {
					const record = JSON.parse(lines[0])
					assert.deepEqual([record.level, record.msg], [10 * (severity + 1), msg], msg)
				}
			}
		}
	}
	assert.ok(inherited, 'a root change must propagate to an inheriting child and grandchild')
	assert.ok(isolated, 'a child override must mask a root change while the sibling follows it')
	assert.ok(masked, 'a grandchild override must mask a change to its parent')
	assert.equal(seen.size, 4 * levels.length, 'every node must exercise all thresholds')
}

try {
	process.stdout.write = (line) => {
		lines.push(String(line))
		return true
	}
	for (const [i, row] of rows.slice(0, staticCases).entries()) {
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
	checkTrees(rows.slice(staticCases))
} finally {
	process.stdout.write = write
}
console.log(`${staticCases} static vectors and ${traces * steps * 4 * levels.length} tree probes passed`)
