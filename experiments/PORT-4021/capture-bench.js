// Cost of one debug call, isolated from Tevm. Usage: node --expose-gc capture-bench.js
import { createLogger as original } from '../../src/createLogger.js'
import { createRecorder } from './candidate.js'
import { createPinoRing } from './pino-ring.js'

const address = `0x${'ab'.repeat(20)}`
const root = `0x${'56'.repeat(32)}`
/** Shapes that Tevm logs at debug: a bare message, an account, and an account override that carries bytecode. */
const payloads = {
	message: ['checkpointed state!'],
	account: [{ address, nonce: 1n, balance: 10n ** 21n, storageRoot: root, codeHash: root }, 'dumping address'],
	bytecode: [{ address, deployedBytecode: `0x${'60'.repeat(24576)}` }, 'applying state override'],
}
const sink = { write() {} }
const arms = {
	'original-warn': () => ({ createLogger: original, scope: async (_id, fn) => fn() }),
	'pino-ring': () => createPinoRing(),
	'pino-ring-exact': () => createPinoRing({ exactValues: true }),
	candidate: () => createRecorder(),
}
const perScope = 100
const rounds = 41
for (const [shape, args] of Object.entries(payloads)) {
	/** @type {Record<string, number[]>} */
	const samples = {}
	const live = Object.entries(arms).map(([name, create]) => {
		const recorder = create()
		samples[name] = []
		return { name, recorder, logger: recorder.createLogger({ name: 'bench', level: 'warn' }, sink) }
	})
	for (let round = 0; round < rounds; round++) {
		for (const { name, recorder, logger } of round % 2 ? live : live.toReversed()) {
			const scopes = shape === 'bytecode' ? 20 : 200
			const start = performance.now()
			for (let s = 0; s < scopes; s++) {
				await recorder.scope('s', () => {
					for (let i = 0; i < perScope; i++) logger.debug(...args)
				})
			}
			if (round >= 10) samples[name].push(((performance.now() - start) * 1e6) / (scopes * perScope))
		}
	}
	for (const [name, values] of Object.entries(samples)) {
		values.sort((a, b) => a - b)
		console.log(
			`${shape.padEnd(9)} ${name.padEnd(16)} median ${values[values.length >> 1].toFixed(0).padStart(7)} ns  p95 ${values[Math.floor(values.length * 0.95)].toFixed(0).padStart(7)} ns`,
		)
	}
}
