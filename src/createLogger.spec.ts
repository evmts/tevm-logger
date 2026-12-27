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

	it.each([undefined, null, '', false, 0])('rejects a falsy level (%j) instead of choosing a default', (level) => {
		expect(() => createLogger({ name: 'missing-level', level: level as never })).toThrow(/level/)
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
})
