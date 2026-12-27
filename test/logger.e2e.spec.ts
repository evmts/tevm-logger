import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { build } from 'tsup'
import { describe, expect, it } from 'vitest'
import type { createLogger as CreateLogger, Level } from '../src/index.js'

it.each([
	['module', "import { createLogger } from '@tevm/logger'"],
	['commonjs', "const { createLogger } = require('@tevm/logger')"],
])('writes structured stdout through the built %s export', (format, load) => {
	const stdout = execFileSync(
		process.execPath,
		[
			`--input-type=${format}`,
			'--eval',
			`${load}
			const logger = createLogger({ name: 'rpc', level: 'info' })
			const child = logger.child({ requestId: 'abc' })
			child.debug('filtered')
			child.info({ method: 'eth_call' }, 'handling %s', 'request')
			child.error({ err: new TypeError('invalid request') }, 'request failed')
			logger.info('ready')`,
		],
		{ encoding: 'utf8' },
	)
	expect(stdout.endsWith('\n')).toBe(true)
	const records = stdout
		.trimEnd()
		.split('\n')
		.map((line) => JSON.parse(line))
	expect(records).toMatchObject([
		{ level: 30, name: 'rpc', requestId: 'abc', method: 'eth_call', msg: 'handling request' },
		{
			level: 50,
			name: 'rpc',
			requestId: 'abc',
			err: {
				type: 'TypeError',
				message: 'invalid request',
				stack: expect.stringContaining('TypeError: invalid request'),
			},
			msg: 'request failed',
		},
		{ level: 30, name: 'rpc', msg: 'ready' },
	])
	expect(records[2]).not.toHaveProperty('requestId')
})

describe.each(['dist/index.js', 'dist/index.cjs'])('browser bundle of %s', (entry) => {
	/** Bundles the built entry the way a browser app would and evaluates it with `console` as the only host API. */
	const loadInBrowser = async () => {
		const outDir = mkdtempSync(join(tmpdir(), 'tevm-logger-browser-'))
		let code: string
		try {
			await build({
				config: false,
				entry: { bundle: entry },
				outDir,
				format: 'iife',
				globalName: 'bundle',
				platform: 'browser',
				noExternal: [/.*/],
				outExtension: () => ({ js: '.js' }),
				silent: true,
			})
			code = readFileSync(join(outDir, 'bundle.js'), 'utf8')
		} finally {
			rmSync(outDir, { recursive: true, force: true })
		}

		const calls: { method: string; fields: Record<string, unknown>; message: unknown }[] = []
		const record =
			(method: string) =>
			(...args: unknown[]) => {
				// Pino may pass bindings, call fields and the message separately or as one record, so accept either shape.
				const { msg, ...fields } = Object.assign({}, ...args.filter((arg) => typeof arg === 'object'))
				calls.push({ method, fields, message: msg ?? args.find((arg) => typeof arg === 'string') })
			}
		const methods = ['log', 'error', 'warn', 'info', 'debug', 'trace']
		const console = Object.fromEntries(methods.map((method) => [method, record(method)]))
		const createLogger = runInNewContext(`${code}\nbundle.createLogger`, { console }) as typeof CreateLogger
		return { createLogger, calls }
	}

	it('routes enabled records to the matching console method and drops the rest', async () => {
		const { createLogger, calls } = await loadInBrowser()
		const emit = (level: Level) => {
			calls.length = 0
			const logger = createLogger({ name: 'tevm-web', level })
			logger.trace('trace')
			logger.debug('debug')
			logger.info('info')
			logger.warn('warn')
			logger.error('error')
			logger.fatal('fatal')
			return calls.map(({ method, message }) => [method, message])
		}

		// The console has no `fatal` method, so fatal records must still surface as errors.
		const severe = [
			['warn', 'warn'],
			['error', 'error'],
			['error', 'fatal'],
		]
		expect(emit('trace')).toEqual([['trace', 'trace'], ['debug', 'debug'], ['info', 'info'], ...severe])
		expect(emit('warn')).toEqual(severe)
		expect(emit('fatal')).toEqual([['error', 'fatal']])
		expect(() => createLogger({ name: 'tevm-web', level: 'verbose' as never })).toThrow('verbose')
	})

	it('rejects falsy levels instead of defaulting to info', async () => {
		const { createLogger } = await loadInBrowser()
		for (const level of [undefined, null, '', false, 0]) {
			expect(() => createLogger({ name: 'tevm-web', level: level as never })).toThrow(/level/)
		}
	})

	it('keeps child context and runtime level changes local to the child', async () => {
		const { createLogger, calls } = await loadInBrowser()
		const root = createLogger({ name: 'tevm-web', level: 'info' })
		const request = root.child({ requestId: 'abc' })
		const call = request.child({ callDepth: 1 })
		call.level = 'debug'

		call.debug({ method: 'eth_call' }, 'executing')
		request.debug('filtered')
		root.debug('filtered')
		request.info('served')
		root.info('ready')

		expect(calls).toMatchObject([
			{
				method: 'debug',
				fields: { name: 'tevm-web', requestId: 'abc', callDepth: 1, method: 'eth_call' },
				message: 'executing',
			},
			{ method: 'info', fields: { name: 'tevm-web', requestId: 'abc' }, message: 'served' },
			{ method: 'info', fields: { name: 'tevm-web' }, message: 'ready' },
		])
		expect(calls[1]?.fields).not.toHaveProperty('callDepth')
		expect(calls[2]?.fields).not.toHaveProperty('requestId')
	})
})

it('redacts the credential in the README redaction example', () => {
	const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
	const example = /### Redacting fields\n[\s\S]*?```ts\n([\s\S]*?)```/.exec(readme)?.[1]
	if (example === undefined) throw new Error('README.md has no "Redacting fields" example')

	const stdout = execFileSync(process.execPath, ['--input-type=module', '--eval', example], { encoding: 'utf8' })
	expect(stdout).not.toContain('example-token')
	expect(JSON.parse(stdout)).toMatchObject({
		level: 30,
		name: 'rpc-proxy',
		method: 'eth_call',
		headers: { authorization: '[Redacted]' },
		msg: 'request received',
	})
})
