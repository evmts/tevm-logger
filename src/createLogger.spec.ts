import { describe, expect, it } from 'vitest'
import { createLogger } from './createLogger.js'
import type { Level } from './LogOptions.js'

const levels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const satisfies readonly Level[]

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
