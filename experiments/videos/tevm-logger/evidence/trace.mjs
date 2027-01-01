// Engineering-video evidence, run against src/createLogger.js at the pinned SHA.
// Usage: node trace.mjs <path to tevm-logger checkout with pino installed>
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(process.argv[2])
const { createLogger } = await import(pathToFileURL(`${root}/src/createLogger.js`).href)
const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal']
const realWrite = process.stdout.write

const frames = () =>
	new Error().stack
		.split('\n')
		.slice(2)
		.filter((l) => l.includes('/pino/'))
		.map((l) =>
			l
				.trim()
				.replace(/^at /, '')
				.replace(/\(.*\/pino\//, '(pino/')
				.replace(/:\d+\)$/, ')'),
		)

let lines = []
let writeStack
process.stdout.write = (line) => {
	writeStack ??= frames()
	lines.push(String(line))
	return true
}
const out = {}
try {
	const logger = createLogger({ name: 'rpc', level: 'info' })
	const child = logger.child({ requestId: 'abc' })
	// toJSON runs while pino serializes the field, so its stack shows the serializer path.
	let serializeStack
	const toJSON = () => {
		serializeStack = frames()
		return 'eth_call'
	}
	child.info({ method: { toJSON } }, 'handling %s', 'request')
	out.record = JSON.parse(lines[0])
	out.serializeStack = serializeStack
	out.writeStack = writeStack
	out.childProto = Object.getPrototypeOf(child) === logger
	out.debugIsNoop = logger.debug.name
	out.infoFn = logger.info.name
	lines = []
	child.info({ method: 'eth_call' }, 'handling %s', 'request')
	const r = JSON.parse(lines[0])
	assert.equal(r.method, 'eth_call')
	assert.equal(r.msg, 'handling request')
	out.keyOrder = Object.keys(r)
	out.bytes = Buffer.byteLength(lines[0])
	lines = []
	logger.info('ready')
	assert.ok(!('requestId' in JSON.parse(lines[0])))
	// Threshold matrix: which of the 36 (threshold, severity) pairs write a record.
	out.matrix = levels.map((threshold) => {
		const l = createLogger({ name: 'm', level: threshold })
		return levels.map((severity) => {
			lines = []
			l[severity]('x')
			return lines.length
		})
	})
	assert.throws(() => createLogger({ name: 'x', level: 'verbose' }))
	try {
		createLogger({ name: 'x', level: 'verbose' })
	} catch (e) {
		out.invalidLevel = e.message
	}
} finally {
	process.stdout.write = realWrite
}
out.emitted = out.matrix.flat().reduce((a, b) => a + b)
out.node = process.version
console.log(JSON.stringify(out, null, 1))
