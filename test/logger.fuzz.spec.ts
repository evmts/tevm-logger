import { hostname } from 'node:os'
import * as fc from 'fast-check'
import { expect, it, vi } from 'vitest'
import { createLogger, type Level, type Logger } from '../src/index.js'

const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const satisfies readonly Level[]
const level = fc.constantFrom(...levels)
// Uniform Unicode draws almost never contain JSON escapes or format specifiers, and default sizing keeps them short.
const text = fc.oneof(
	{ withCrossShrink: true },
	fc.string({ unit: 'binary', maxLength: 64 }),
	fc.string({ unit: fc.constantFrom('"', '\\', '%', 's', '\n', '\0', 'é'), maxLength: 16 }),
	fc.string({ unit: 'binary', minLength: 95, maxLength: 300, size: 'max' }),
)

it('emits one parseable record per enabled level and preserves structured data', async () => {
	// Pino uses the stdout stream directly when its write method is overridden.
	const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
	try {
		await fc.assert(
			fc.property(level, text, text, fc.jsonValue(), (threshold, name, message, payload) => {
				write.mockClear()
				const logger = createLogger({ name, level: threshold })
				for (const severity of levels) {
					logger[severity]({ payload }, 'message: %s', message)
				}

				const enabled = levels.slice(levels.indexOf(threshold))
				expect(write).toHaveBeenCalledTimes(enabled.length)
				for (const [index, [line]] of write.mock.calls.entries()) {
					const record = String(line)
					expect(record.split('\n')).toHaveLength(2)
					expect(record.endsWith('\n')).toBe(true)
					expect(JSON.parse(record)).toMatchObject({
						level: (levels.indexOf(threshold) + index + 1) * 10,
						msg: `message: ${message}`,
						payload: JSON.parse(JSON.stringify(payload)),
						name,
					})
				}
			}),
			{ numRuns: 300, examples: [['trace', '', '', -0]] },
		)
	} finally {
		write.mockRestore()
	}
})

it('rejects unknown level strings at construction', async () => {
	await fc.assert(
		fc.property(text, (suffix) => {
			expect(() => createLogger({ name: 'invalid', level: `unknown-${suffix}` as Level })).toThrow()
		}),
	)
})

it('attaches child bindings to child records without leaking them onto parent records', async () => {
	const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
	try {
		await fc.assert(
			fc.property(level, text, text, (threshold, name, requestId) => {
				write.mockClear()
				const parent = createLogger({ name, level: threshold })
				const child = parent.child({ requestId })

				child[threshold]('from-child')
				parent[threshold]('from-parent')

				expect(write).toHaveBeenCalledTimes(2)
				const childRecord = JSON.parse(String(write.mock.calls[0]?.[0]))
				const parentRecord = JSON.parse(String(write.mock.calls[1]?.[0]))
				expect(childRecord).toMatchObject({ name, requestId, msg: 'from-child' })
				expect(parentRecord).toMatchObject({ name, msg: 'from-parent' })
				expect(parentRecord).not.toHaveProperty('requestId')
			}),
			{ numRuns: 200 },
		)
	} finally {
		write.mockRestore()
	}
})

// Each parent threshold gets a separate replay seed and timeout, for 2,100 cases across the six levels.
it.each(levels)('keeps nested redaction local as the child threshold changes with parent level %s', (initial) => {
	const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
	try {
		fc.assert(
			fc.property(level, level, text, fc.jsonValue(), (changed, severity, secret, context) => {
				write.mockClear()
				const parent = createLogger({ name: 'rpc', level: initial })
				const child = parent.child({ transport: 'http' }, { redact: ['auth.token'] })
				child.level = changed
				const auth = { token: secret, context }
				child[severity]({ auth })
				parent[severity]({ auth })
				const records = write.mock.calls.map(([line]) => JSON.parse(String(line)))
				const visibleContext = JSON.parse(JSON.stringify(context))
				if (levels.indexOf(severity) >= levels.indexOf(changed)) {
					expect(records.shift()).toMatchObject({
						transport: 'http',
						auth: { token: '[Redacted]', context: visibleContext },
					})
				}
				if (levels.indexOf(severity) >= levels.indexOf(initial)) {
					const record = records.shift()
					expect(record.auth).toEqual({ token: secret, context: visibleContext })
					expect(record).not.toHaveProperty('transport')
				}
				expect(records).toHaveLength(0)
				expect(auth.token).toBe(secret)
			}),
			{ numRuns: 350 },
		)
	} finally {
		write.mockRestore()
	}
})

it('matches a model of logger trees across creation, child bindings, level changes and logging', async () => {
	type Node = { logger: Logger; bindings: Record<string, unknown>; level?: Level; parent?: Node }
	// Shared names and keys make instance reuse and binding overrides likely.
	const name = fc.oneof(fc.constant('rpc'), text)
	const fields = fc.dictionary(fc.constantFrom('requestId', 'component'), fc.oneof(text, fc.jsonValue()), {
		noNullPrototype: true,
	})
	const target = fc.nat()
	const operation = fc.oneof(
		fc.record({ type: fc.constant('create' as const), name, level }),
		fc.record({ type: fc.constant('child' as const), target, bindings: fields }),
		fc.record({ type: fc.constant('setLevel' as const), target, level }),
		fc.record({
			type: fc.constant('log' as const),
			target,
			severity: level,
			fields,
			message: text,
			format: fc.boolean(),
		}),
	)
	// A child follows its parent's level until its own level is set.
	const levelOf = (node: Node): Level => node.level ?? levelOf(node.parent as Node)
	const create = (name: string, level: Level): Node => ({
		logger: createLogger({ name, level }),
		bindings: { name },
		level,
	})
	const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
	try {
		await fc.assert(
			fc.property(name, level, fc.array(operation, { maxLength: 20 }), (rootName, rootLevel, operations) => {
				const nodes = [create(rootName, rootLevel)]
				for (const op of operations) {
					write.mockClear()
					const expected: unknown[] = []
					if (op.type === 'create') {
						nodes.push(create(op.name, op.level))
					} else {
						const node = nodes[op.target % nodes.length] as Node
						if (op.type === 'child') {
							nodes.push({
								logger: node.logger.child(op.bindings),
								bindings: { ...node.bindings, ...op.bindings },
								parent: node,
							})
						} else if (op.type === 'setLevel') {
							node.logger.level = op.level
							node.level = op.level
						} else {
							if (op.format) node.logger[op.severity](op.fields, '%s', op.message)
							else node.logger[op.severity](op.fields, op.message)
							if (levels.indexOf(op.severity) >= levels.indexOf(levelOf(node))) {
								expected.push({
									level: (levels.indexOf(op.severity) + 1) * 10,
									time: expect.any(Number),
									pid: process.pid,
									hostname: hostname(),
									...JSON.parse(JSON.stringify({ ...node.bindings, ...op.fields })),
									msg: op.message,
								})
							}
						}
					}
					expect(write.mock.calls.map(([line]) => JSON.parse(String(line)))).toStrictEqual(expected)
					expect(nodes.map(({ logger }) => logger.level)).toEqual(nodes.map(levelOf))
				}
			}),
			{ numRuns: 500 },
		)
	} finally {
		write.mockRestore()
	}
})

const captureRecords = (emit: () => void) => {
	const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
	try {
		emit()
		return write.mock.calls.map(([line]) => JSON.parse(String(line)))
	} finally {
		write.mockRestore()
	}
}

it('leaves the threshold and enabled methods intact after rejected runtime changes', async () => {
	await fc.assert(
		fc.property(level, text, (initial, suffix) => {
			const records = captureRecords(() => {
				const logger = createLogger({ name: 'rpc', level: initial })
				expect(() => {
					logger.level = `unknown-${suffix}`
				}).toThrow()
				for (const severity of levels) logger[severity](severity)
			})
			expect(records.map(({ msg }) => msg)).toEqual(levels.slice(levels.indexOf(initial)))
		}),
	)
})

it('serializes arbitrary signed 256-bit quantities as lossless decimal strings', async () => {
	const quantity = fc.bigInt({ min: -(2n ** 255n), max: 2n ** 255n - 1n })
	await fc.assert(
		fc.property(quantity, text, (balance, id) => {
			const records = captureRecords(() => {
				const root = createLogger({ name: 'vm', level: 'info' })
				root
					.child({}, { serializers: { balance: String } })
					.child({ id })
					.info({ balance })
			})
			expect(records).toMatchObject([{ id, balance: balance.toString() }])
		}),
	)
})

it('substitutes multiple arguments without interpreting percent signs inside their values', async () => {
	await fc.assert(
		fc.property(text, text, fc.integer(), (method, peer, count) => {
			const records = captureRecords(() => {
				createLogger({ name: 'rpc', level: 'info' }).info('call %s at %s x%d', method, peer, count)
			})
			expect(records).toMatchObject([{ msg: `call ${method} at ${peer} x${count}` }])
		}),
	)
})

it('redacts each member of a batch while preserving its order and the input array', async () => {
	await fc.assert(
		fc.property(fc.array(text, { maxLength: 12 }), (tokens) => {
			const batch = tokens.map((token, id) => ({ token, id }))
			const records = captureRecords(() => {
				const root = createLogger({ name: 'rpc', level: 'info' })
				root.child({}, { redact: ['batch[*].token'] }).info({ batch })
			})
			expect(records).toMatchObject([{ batch: tokens.map((_, id) => ({ token: '[Redacted]', id })) }])
			expect(batch.map(({ token }) => token)).toEqual(tokens)
		}),
	)
})

it('invokes child serializers only for the enabled subsequence of a call stream', async () => {
	await fc.assert(
		fc.property(level, fc.array(level, { maxLength: 30 }), (threshold, severities) => {
			const seen: number[] = []
			const serialize = (id: number) => {
				seen.push(id)
				return `request-${id}`
			}
			const records = captureRecords(() => {
				const root = createLogger({ name: 'rpc', level: threshold })
				const child = root.child({}, { serializers: { id: serialize } })
				for (const [id, severity] of severities.entries()) child[severity]({ id })
			})
			const enabled = severities.flatMap((s, i) => (levels.indexOf(s) >= levels.indexOf(threshold) ? [i] : []))
			expect(seen).toEqual(enabled)
			expect(records.map(({ id }) => id)).toEqual(enabled.map((i) => `request-${i}`))
		}),
	)
})

it('round trips arbitrary error messages independently of the explicit log message', async () => {
	await fc.assert(
		fc.property(text, text, (reason, message) => {
			const records = captureRecords(() => {
				createLogger({ name: 'rpc', level: 'error' }).error({ err: new TypeError(reason) }, 'failed: %s', message)
			})
			expect(records).toMatchObject([{ err: { type: 'TypeError', message: reason }, msg: `failed: ${message}` }])
		}),
	)
})
