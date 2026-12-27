import { hostname } from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import { createLogger } from './createLogger.js'
import type { Level } from './LogOptions.js'

const levels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const satisfies readonly Level[]

// Pino uses the stdout stream directly when its write method is overridden.
const captureStdout = (run: () => void): string[] => {
	const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
	try {
		run()
		return write.mock.calls.map(([line]) => String(line))
	} finally {
		write.mockRestore()
	}
}

describe(createLogger.name, () => {
	it.each(levels)('creates a logger at the %s level', (level) => {
		const logger = createLogger({
			name: 'testLogger',
			level,
		})

		expect(logger.level).toBe(level)
		expect(logger.bindings()).toMatchObject({ name: 'testLogger' })
	})

	it('filters records below the configured threshold', () => {
		const logger = createLogger({ name: 'threshold-test', level: 'info' })

		expect(logger.isLevelEnabled('debug')).toBe(false)
		expect(logger.isLevelEnabled('info')).toBe(true)
		expect(logger.isLevelEnabled('fatal')).toBe(true)
	})

	it('creates child loggers with inherited level and additional bindings', () => {
		const logger = createLogger({ name: 'rpc-server', level: 'debug' })
		const child = logger.child({ requestId: '01H8X' })

		expect(child.level).toBe('debug')
		expect(child.bindings()).toMatchObject({
			name: 'rpc-server',
			requestId: '01H8X',
		})
	})

	it('rejects an invalid runtime level', () => {
		expect(() => createLogger({ name: 'invalid-level', level: 'verbose' as never })).toThrow(Error)
	})

	it.each([undefined, null, '', false, 0])('rejects a falsy level (%j) without writing to stdout', (level) => {
		const lines = captureStdout(() => {
			expect(() => createLogger({ name: 'rpc', level: level as never })).toThrow('A log level is required')
		})
		expect(lines).toEqual([])
	})

	it('writes one JSON line to stdout with exactly the documented fields', () => {
		const before = Date.now()
		const lines = captureStdout(() => {
			createLogger({ name: 'tevm-node', level: 'info' }).info({ chainId: 1 }, 'node started')
		})
		const after = Date.now()

		expect(lines).toHaveLength(1)
		expect(lines[0]).toMatch(/^[^\n]+\n$/)
		const record = JSON.parse(String(lines[0]))
		expect(record).toEqual({
			level: 30,
			time: expect.any(Number),
			pid: process.pid,
			hostname: hostname(),
			name: 'tevm-node',
			chainId: 1,
			msg: 'node started',
		})
		expect(record.time).toBeGreaterThanOrEqual(before)
		expect(record.time).toBeLessThanOrEqual(after)
	})

	it('forwards only the name and level to pino', () => {
		const options = { name: 'tevm-node', level: 'info' as const, redact: ['token'], messageKey: 'message' }
		const [line] = captureStdout(() => createLogger(options).info({ token: 'visible' }, 'ready'))

		expect(JSON.parse(String(line))).toMatchObject({ token: 'visible', msg: 'ready' })
	})

	it('updates threshold dynamically when level is changed at runtime without affecting sibling loggers', () => {
		const logger = createLogger({ name: 'dynamic', level: 'warn' })
		const sibling = createLogger({ name: 'sibling', level: 'warn' })

		expect(logger.isLevelEnabled('debug')).toBe(false)
		logger.level = 'debug'

		expect(logger.isLevelEnabled('debug')).toBe(true)
		expect(logger.isLevelEnabled('trace')).toBe(false)
		expect(sibling.level).toBe('warn')
		expect(sibling.isLevelEnabled('debug')).toBe(false)
	})

	it('isolates grandchild binding overrides from parent loggers', () => {
		const root = createLogger({ name: 'tevm-node', level: 'info' })
		const request = root.child({ requestId: 'req-1', component: 'rpc' })
		const nested = request.child({ component: 'evm', callIndex: 2 })

		expect(root.bindings()).toEqual({ name: 'tevm-node' })
		expect(request.bindings()).toMatchObject({ name: 'tevm-node', requestId: 'req-1', component: 'rpc' })
		expect(nested.bindings()).toMatchObject({
			name: 'tevm-node',
			requestId: 'req-1',
			component: 'evm',
			callIndex: 2,
		})
	})
})

describe('configuration and binding lifetime', () => {
	it('isolates child level changes from its parent and sibling', () => {
		const root = createLogger({ name: 'child-threshold', level: 'warn' })
		const child = root.child({ requestId: 'req-1' })
		const sibling = root.child({ requestId: 'req-2' })

		child.level = 'trace'

		expect(child.level).toBe('trace')
		expect(child.isLevelEnabled('trace')).toBe(true)
		for (const logger of [root, sibling]) {
			expect(logger.level).toBe('warn')
			expect(logger.isLevelEnabled('info')).toBe(false)
			expect(logger.isLevelEnabled('warn')).toBe(true)
		}

		root.level = 'error'
		expect(sibling.level).toBe('error')
		expect(child.level).toBe('trace')
	})

	it('takes a snapshot of reusable options at construction', () => {
		const options: { level: Level; name: string } = { level: 'info', name: 'rpc' }
		const first = createLogger(options)
		options.name = 'worker'
		options.level = 'error'
		const second = createLogger(options)
		expect(first.bindings()).toEqual({ name: 'rpc' })
		expect(first.level).toBe('info')
		expect(second.bindings()).toEqual({ name: 'worker' })
		expect(second.level).toBe('error')
	})

	it('does not evaluate unrelated option getters', () => {
		const options = {
			name: 'rpc',
			level: 'info' as const,
			get transport() {
				throw new Error('unexpected transport lookup')
			},
		}
		expect(createLogger(options).bindings()).toEqual({ name: 'rpc' })
	})

	it('preserves the active threshold after a failed runtime update', () => {
		const logger = createLogger({ name: 'rpc', level: 'warn' })
		expect(() => {
			logger.level = 'unsupported'
		}).toThrow()
		expect(logger.level).toBe('warn')
		expect(logger.isLevelEnabled('info')).toBe(false)
		expect(logger.isLevelEnabled('warn')).toBe(true)
	})

	it('honors an explicit child threshold across parent changes', () => {
		const root = createLogger({ name: 'rpc', level: 'info' })
		const child = root.child({}, { level: 'error' })
		root.level = 'debug'
		expect(child.isLevelEnabled('warn')).toBe(false)
		expect(child.isLevelEnabled('error')).toBe(true)
		expect(root.isLevelEnabled('debug')).toBe(true)
	})

	it('snapshots nested child context before a request object is reused', () => {
		const context = { request: { id: 1 } }
		const child = createLogger({ name: 'rpc', level: 'info' }).child(context)
		context.request.id = 2
		expect(child.bindings()).toEqual({ name: 'rpc', request: { id: 1 } })
	})

	it('returns fresh bindings unaffected by mutation of an earlier result', () => {
		const logger = createLogger({ name: 'rpc', level: 'info' }).child({ chainId: 1, request: { id: 1 } })
		const returned = logger.bindings()
		const { request } = returned
		Object.assign(request, { id: 2 })
		Object.assign(returned, { name: 'changed', chainId: 10, extra: true })

		expect(returned).toEqual({ name: 'changed', chainId: 10, request: { id: 2 }, extra: true })
		expect(logger.bindings()).toEqual({ name: 'rpc', chainId: 1, request: { id: 1 } })
	})

	it('keeps the component name when adding bindings after construction', () => {
		const logger = createLogger({ name: 'rpc', level: 'info' })
		logger.setBindings({ chainId: 1 })
		logger.setBindings({ region: 'west' })
		expect(logger.child({}).bindings()).toEqual({ name: 'rpc', chainId: 1, region: 'west' })
	})
})

describe('record serialization', () => {
	it('skips serialization entirely for suppressed calls', () => {
		const serialize = vi.fn()
		const lines = captureStdout(() => {
			createLogger({ name: 'rpc', level: 'warn' })
				.child({}, { serializers: { tx: serialize } })
				.info({ tx: {} })
		})
		expect(serialize).not.toHaveBeenCalled()
		expect(lines).toEqual([])
	})

	it('uses the error message when a bare Error is logged', () => {
		const [line] = captureStdout(() => {
			createLogger({ name: 'rpc', level: 'error' }).error(new RangeError('out of gas'))
		})
		expect(JSON.parse(String(line))).toMatchObject({
			msg: 'out of gas',
			err: { type: 'RangeError', message: 'out of gas' },
		})
	})

	it('omits msg on a fields-only call and preserves false, zero and null', () => {
		const [line] = captureStdout(() => {
			createLogger({ name: 'rpc', level: 'info' }).info({ cached: false, count: 0, next: null })
		})
		const record = JSON.parse(String(line))
		expect(record).toMatchObject({ cached: false, count: 0, next: null })
		expect(record).not.toHaveProperty('msg')
	})

	it('retains surrounding fields when a nested object is circular', () => {
		const request: { id: number; self?: unknown } = { id: 1 }
		request.self = request
		const [line] = captureStdout(() => {
			createLogger({ name: 'rpc', level: 'info' }).info({ request }, 'received')
		})
		expect(JSON.parse(String(line))).toMatchObject({ request: { id: 1, self: '[Circular]' }, msg: 'received' })
	})

	it('propagates a serializer failure without a partial record and can log the next request', () => {
		const failure = new Error('invalid transaction')
		const serialize = vi
			.fn((tx: { id: number }) => tx.id)
			.mockImplementationOnce(() => {
				throw failure
			})
		const lines = captureStdout(() => {
			const logger = createLogger({ name: 'rpc', level: 'info' }).child({}, { serializers: { tx: serialize } })
			expect(() => logger.info({ tx: { id: 1 } }, 'first')).toThrow(failure)
			logger.info({ tx: { id: 2 } }, 'second')
		})

		expect(lines).toHaveLength(1)
		expect(JSON.parse(String(lines[0]))).toMatchObject({ name: 'rpc', tx: 2, msg: 'second' })
	})

	it('applies a child serializer exactly once without replacing the original field', () => {
		const serialize = vi.fn((tx: { id: number }) => tx.id)
		const fields = { tx: { id: 7 } }
		const [line] = captureStdout(() => {
			const logger = createLogger({ name: 'rpc', level: 'info' })
			logger.child({}, { serializers: { tx: serialize } }).info(fields)
		})
		expect(serialize).toHaveBeenCalledTimes(1)
		expect(JSON.parse(String(line))).toMatchObject({ tx: 7 })
		expect(fields).toEqual({ tx: { id: 7 } })
	})
})
