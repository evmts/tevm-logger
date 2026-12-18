import * as fc from 'fast-check'
import { expect, it, vi } from 'vitest'
import { createLogger, type Level } from '../src/index.js'

const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const satisfies readonly Level[]
const level = fc.constantFrom(...levels)
const text = fc.string({ unit: 'binary', maxLength: 64 })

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

it('keeps nested redaction local to the child across runtime threshold changes', async () => {
	const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
	try {
		await fc.assert(
			fc.property(level, level, level, text, fc.jsonValue(), (initial, changed, severity, secret, context) => {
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
			{ numRuns: 2000 },
		)
	} finally {
		write.mockRestore()
	}
})
