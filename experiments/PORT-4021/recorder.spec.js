import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as fc from 'fast-check'
import { pino } from 'pino'
import { describe, expect, it } from 'vitest'
import { createRecorder } from './candidate.js'
import { createPinoRing } from './pino-ring.js'
import { limits } from './snapshot.js'

const sink = () => {
	/** @type {string[]} */
	const lines = []
	return { lines, write: (/** @type {string} */ line) => void lines.push(line) }
}
const parse = (/** @type {string[]} */ lines) => lines.map((line) => JSON.parse(line))
const wei = 1000000000000000000001n
const boom = () => {
	throw new Error('boom')
}
/** @type {[string, () => any][]} */
const recorders = [
	['candidate', () => createRecorder()],
	['pino-ring-exact', () => createPinoRing({ exactValues: true })],
]

describe.each(recorders)('%s', (_name, create) => {
	it('prints nothing for a request that succeeds and everything for one that fails', async () => {
		const out = sink()
		const recorder = create()
		const logger = recorder.createLogger({ name: 'rpc', level: 'warn' }, out)
		await recorder.scope('ok', () => logger.debug('fine'))
		expect(out.lines).toEqual([])
		await expect(
			recorder.scope('bad', async () => {
				logger.debug({ step: 1 }, 'first %s', 'step')
				await null
				logger.child({ component: 'evm' }).info({ step: 2 }, 'second')
				boom()
			}),
		).rejects.toThrow('boom')
		expect(parse(out.lines)).toMatchObject([
			{ level: 20, name: 'rpc', step: 1, msg: 'first step', scope: 'bad', replayed: true },
			{ level: 30, name: 'rpc', component: 'evm', step: 2, msg: 'second', scope: 'bad', replayed: true },
		])
	})

	it('puts the history before the error that caused it and narrates live afterwards', async () => {
		const out = sink()
		const recorder = create()
		const logger = recorder.createLogger({ name: 'rpc', level: 'warn' }, out)
		await recorder.scope('r', () => {
			logger.debug('before')
			logger.error('failed')
			logger.debug('after')
		})
		expect(parse(out.lines).map(({ msg }) => msg)).toEqual(['before', 'failed', 'after'])
	})

	it('never mixes histories of concurrent requests', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.array(fc.tuple(fc.boolean(), fc.integer({ min: 1, max: 6 })), { minLength: 2, maxLength: 12 }),
				async (plan) => {
					const out = sink()
					const recorder = create()
					const logger = recorder.createLogger({ name: 'rpc', level: 'warn' }, out)
					await Promise.allSettled(
						plan.map(([fails, steps], request) =>
							recorder.scope(`r${request}`, async () => {
								for (let step = 0; step < steps; step++) {
									logger.debug({ request, step }, 'step')
									await (step % 2 ? null : new Promise((resolve) => setImmediate(resolve)))
								}
								if (fails) boom()
							}),
						),
					)
					const records = parse(out.lines)
					for (const [request, [fails, steps]] of plan.entries()) {
						const own = records.filter(({ scope }) => scope === `r${request}`)
						expect(own.map((r) => [r.request, r.step])).toEqual(
							fails ? Array.from({ length: steps }, (_, step) => [request, step]) : [],
						)
					}
				},
			),
			{ numRuns: 60 },
		)
	})

	it('keeps values as they were when logged, with exact integers and bytes', async () => {
		const out = sink()
		const recorder = create()
		const logger = recorder.createLogger({ name: 'state', level: 'warn' }, out)
		const account = { balance: wei, code: Uint8Array.of(0x60, 0xff), slots: [1] }
		await recorder.scope(
			'r',
			() => {
				logger.debug({ account }, 'account')
				account.balance = 0n
				account.code[0] = 0
				account.slots.push(2)
			},
			() => true,
		)
		expect(parse(out.lines)[0].account).toEqual({ balance: String(wei), code: '0x60ff', slots: [1] })
	})

	it('keeps the message when the only field is a byte array', async () => {
		const out = sink()
		const recorder = create()
		const logger = recorder.createLogger({ name: 'chain', level: 'warn' }, out)
		await recorder.scope(
			'r',
			() => logger.debug(Uint8Array.of(0x1d, 0x23), 'Saved new block'),
			() => true,
		)
		expect(parse(out.lines)).toMatchObject([{ value: '0x1d23', msg: 'Saved new block' }])
	})

	it('writes records at or above the level exactly as the original does', async () => {
		await fc.assert(
			fc.property(fc.constantFrom('warn', 'error', 'fatal'), fc.jsonValue(), fc.string(), (level, payload, text) => {
				// `formatters.log` changes integers and bytes only, so JSON values must match byte for byte.
				const [mine, theirs] = [sink(), sink()]
				const strip = (/** @type {string[]} */ lines) => lines.map((line) => line.replace(/"time":\d+/, ''))
				create().createLogger({ name: 'n', level: 'warn' }, mine)[level]({ payload }, 'm %s', text)
				pino({ name: 'n', level: 'warn' }, theirs)[level]({ payload }, 'm %s', text)
				expect(strip(mine.lines)).toEqual(strip(theirs.lines))
			}),
		)
	})

	it('bounds memory and reports what was dropped', async () => {
		const out = sink()
		const recorder =
			_name === 'candidate' ? createRecorder({ maxRecords: 10 }) : createPinoRing({ exactValues: true, maxRecords: 10 })
		const logger = recorder.createLogger({ name: 'n', level: 'warn' }, out)
		await recorder.scope(
			'r',
			() => {
				for (let i = 0; i < 5000; i++) logger.debug({ i }, 'x')
			},
			() => true,
		)
		const records = parse(out.lines)
		expect(records.map(({ i }) => i)).toEqual(Array.from({ length: 10 }, (_, i) => 4990 + i))
		expect(records[0].dropped).toBe(4990)
	})
})

describe('candidate only', () => {
	it('replays arbitrary JSON as the original debug level would print it', async () => {
		await fc.assert(
			fc.asyncProperty(fc.dictionary(fc.string(), fc.jsonValue()), fc.string(), async (fields, message) => {
				// These names are written by the recorder or by pino itself.
				for (const key of ['scope', 'replayed', 'dropped', 'time', 'level', 'name', 'msg', '__proto__'])
					delete fields[key]
				const [mine, theirs] = [sink(), sink()]
				const recorder = createRecorder()
				const logger = recorder.createLogger({ name: 'n', level: 'warn' }, mine)
				await recorder.scope(
					's',
					() => logger.debug(fields, message),
					() => true,
				)
				pino({ name: 'n', level: 'debug' }, theirs).debug(fields, message)
				const [{ time: _a, scope, replayed, ...actual }] = parse(mine.lines)
				const [{ time: _b, ...expected }] = parse(theirs.lines)
				expect([scope, replayed]).toEqual(['s', true])
				expect(actual).toEqual(expected)
			}),
			{ numRuns: 500 },
		)
	})

	it('keeps the configured level visible to callers and children', () => {
		const logger = createRecorder().createLogger({ name: 'n', level: 'warn' }, sink())
		expect([logger.level, logger.isLevelEnabled('debug'), logger.child({ a: 1 }).level]).toEqual([
			'warn',
			false,
			'warn',
		])
	})

	it('follows the documented runtime level change, on the logger and on a child', async () => {
		const out = sink()
		const recorder = createRecorder()
		const logger = recorder.createLogger({ name: 'n', level: 'warn' }, out)
		const child = logger.child({ component: 'evm' })
		child.level = 'debug'
		await recorder.scope('r', () => {
			child.debug('child visible')
			logger.debug('parent still quiet')
		})
		logger.level = 'debug'
		logger.debug('visible')
		logger.level = 'error'
		logger.debug('quiet again')
		expect(parse(out.lines).map(({ msg }) => msg)).toEqual(['child visible', 'visible'])
	})

	it('survives cycles, throwing getters and huge payloads with visible markers', async () => {
		const out = sink()
		const recorder = createRecorder()
		const logger = recorder.createLogger({ name: 'n', level: 'warn' }, out)
		/** @type {any} */
		const cycle = { a: 1 }
		cycle.self = cycle
		await recorder.scope(
			'r',
			() => {
				logger.debug({ cycle }, 'cycle')
				logger.debug(
					{
						get bad() {
							return boom()
						},
					},
					'getter',
				)
				logger.debug({ bytes: new Uint8Array(limits.bytes + 1) }, 'bytes')
				logger.debug({ list: Array.from({ length: 1e5 }, () => ({})) }, 'list')
			},
			() => true,
		)
		const [a, b, c, d] = parse(out.lines)
		expect(a.cycle.self).toBe('[Circular]')
		expect(b.captureFailed).toContain('boom')
		expect(c.bytes.truncatedFrom).toBe(limits.bytes + 1)
		expect(d.list.at(-1)).toBe('[truncated]')
	})
})

describe('negative controls', () => {
	it('the original loses the history at warn and rounds integers at debug', () => {
		const out = sink()
		pino({ name: 'n', level: 'warn' }, out).debug({ wei }, 'x')
		expect(out.lines).toEqual([])
		pino({ name: 'n', level: 'debug' }, out).debug({ wei }, 'x')
		expect(BigInt(parse(out.lines)[0].wei)).not.toBe(wei)
	})

	it('the pino-only ring reports the wrong level and ignores the documented runtime level change', () => {
		const out = sink()
		const logger = createPinoRing().createLogger({ name: 'n', level: 'warn' }, out)
		expect(logger.level).toBe('debug')
		logger.level = 'debug'
		logger.debug('should be visible')
		expect(out.lines).toEqual([])
	})

	it.each([
		['uncaught exception', "setTimeout(() => { throw new Error('late') })", true],
		['process.exit', 'process.exit(3)', true],
		['SIGKILL', "process.kill(process.pid, 'SIGKILL')", false],
	])('history of a request interrupted by %s', (_kind, end, survives) => {
		const url = new URL('./candidate.js', import.meta.url).href
		const script = `import { createRecorder } from ${JSON.stringify(url)}
			const recorder = createRecorder()
			process.on('exit', recorder.dumpOpen)
			const logger = recorder.createLogger({ name: 'n', level: 'warn' })
			recorder.scope('r', () => { logger.debug('last step'); ${end}; return new Promise(() => {}) })`
		const { stdout } = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
			encoding: 'utf8',
			cwd: fileURLToPath(new URL('.', import.meta.url)),
		})
		expect(stdout.includes('last step')).toBe(survives)
	})
})
