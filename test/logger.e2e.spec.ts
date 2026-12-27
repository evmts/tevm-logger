import { execFileSync, spawnSync } from 'node:child_process'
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
	it('keeps interleaved browser components and their fields independent', async () => {
		const { createLogger, calls } = await loadInBrowser()
		const rpc = createLogger({ name: 'rpc', level: 'info' })
		const vm = createLogger({ name: 'vm', level: 'error' })
		rpc.info({ chainId: 1 }, 'start')
		vm.info('hidden')
		vm.error({ code: 42 }, 'failed')
		rpc.info('done')
		expect(calls).toEqual([
			{ method: 'info', fields: { name: 'rpc', chainId: 1 }, message: 'start' },
			{ method: 'error', fields: { name: 'vm', code: 42 }, message: 'failed' },
			{ method: 'info', fields: { name: 'rpc' }, message: 'done' },
		])
	})

	it('exposes the documented browser limitation of child redaction', async () => {
		const { createLogger, calls } = await loadInBrowser()
		const rpc = createLogger({ name: 'rpc', level: 'info' })
		const child = rpc.child({}, { redact: ['headers.authorization'] })
		child.info({ headers: { authorization: 'synthetic' } }, 'request')
		expect(calls).toMatchObject([{ fields: { name: 'rpc', headers: { authorization: 'synthetic' } } }])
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

it('writes one safe fatal record to stderr before the production example exits', () => {
	const guide = readFileSync(new URL('../site/src/pages/guides/production.mdx', import.meta.url), 'utf8')
	const example = /```ts \[crash-handler\.ts\]\n([\s\S]*?)```/.exec(guide)?.[1]
	if (!example) throw new Error('Missing crash-handler.ts in the production guide')

	const child = spawnSync(
		process.execPath,
		[
			'--input-type=module-typescript',
			'--eval',
			`${example}
			throw Object.assign(new Error('synthetic-secret'), { privateKey: 'synthetic-key' })`,
		],
		{ encoding: 'utf8', timeout: 5000 },
	)
	expect(child.error).toBeUndefined()
	expect(child.status).toBe(1)
	expect(child.stdout).toBe('')
	expect(child.stderr).toMatch(/^[^\n]+\n$/)
	expect(child.stderr).not.toContain('synthetic-')
	expect(JSON.parse(child.stderr)).toEqual({
		level: 60,
		time: expect.any(Number),
		pid: child.pid,
		hostname: expect.any(String),
		name: 'tevm-node',
		reason: 'uncaughtException',
		msg: 'process terminating',
	})
})

it('bounds method names and omits request data in the Tevm 2.x guide', () => {
	const guide = readFileSync(new URL('../site/src/pages/guides/tevm-node.mdx', import.meta.url), 'utf8')
	const example = /```ts \[observe-requests\.ts\]\n([\s\S]*?)```/.exec(guide)?.[1]
	if (!example) throw new Error('Missing observe-requests.ts in the Tevm Node guide')

	const stdout = execFileSync(
		process.execPath,
		[
			'--input-type=module-typescript',
			'--eval',
			`${example}
			import { EventEmitter } from 'node:events'
			const events = new EventEmitter()
			observeRequests({ events })
			for (const method of ['eth_chainId', 'synthetic-method']) {
				events.emit('request', { method, params: ['synthetic-param'] })
			}`,
		],
		{ encoding: 'utf8' },
	)
	expect(stdout).not.toContain('synthetic-')
	expect(
		stdout
			.trimEnd()
			.split('\n')
			.map((line) => JSON.parse(line)),
	).toMatchObject([
		{ level: 20, name: 'tevm-rpc', method: 'eth_chainId' },
		{ level: 20, name: 'tevm-rpc', method: 'other' },
	])
})

const runConsumer = (program: string) => {
	const stdout = execFileSync(
		process.execPath,
		['--input-type=module', '--eval', `import { createLogger } from '@tevm/logger'\n${program}`],
		{ encoding: 'utf8' },
	)
	expect(stdout.endsWith('\n')).toBe(true)
	return stdout
		.slice(0, -1)
		.split('\n')
		.map((line) => JSON.parse(line))
}

it('keeps mixed CommonJS and ESM consumers independent within one process', () => {
	const records = runConsumer(`
		import { createRequire } from 'node:module'
		const legacy = createRequire(import.meta.url)('@tevm/logger')
		const rpc = createLogger({ name: 'rpc', level: 'warn' })
		const worker = legacy.createLogger({ name: 'worker', level: 'info' })
		rpc.info('hidden')
		worker.info('queued')
		worker.level = 'fatal'
		rpc.warn('busy')
		worker.error('also hidden')
	`)
	expect(records).toMatchObject([
		{ name: 'worker', level: 30, msg: 'queued' },
		{ name: 'rpc', level: 40, msg: 'busy' },
	])
})

it('round trips multiline component names and messages across a real stdout pipe', () => {
	const name = 'node\r\n"λ"'
	const message = 'line one\nline two\0\\'
	const records = runConsumer(`
		const logger = createLogger({ name: ${JSON.stringify(name)}, level: 'info' })
		logger.info(${JSON.stringify(message)})
		logger.warn('next')
	`)
	expect(records).toMatchObject([
		{ name, msg: message },
		{ name, msg: 'next' },
	])
})

it('inherits a child BigInt serializer through a request logger', () => {
	const records = runConsumer(`
		const root = createLogger({ name: 'vm', level: 'info' })
		const blocks = root.child({}, { serializers: { height: String } })
		blocks.child({ id: 42 }).info({ height: 9007199254740993n })
		root.info({ height: 1 })
	`)
	expect(records).toMatchObject([
		{ name: 'vm', id: 42, height: '9007199254740993' },
		{ name: 'vm', height: 1 },
	])
})

it('limits inherited Node redaction to configured paths and preserves message text', () => {
	const records = runConsumer(`
		const root = createLogger({ name: 'rpc', level: 'info' })
		const child = root.child({}, { redact: ['headers.authorization'] })
		const fields = { headers: { authorization: 'example', method: 'GET' }, authorization: 'other' }
		child.child({ id: 42 }).info(fields, 'example')
		root.info(fields)
	`)
	expect(records).toMatchObject([
		{ id: 42, headers: { authorization: '[Redacted]', method: 'GET' }, authorization: 'other', msg: 'example' },
		{ headers: { authorization: 'example' } },
	])
})

it('preserves a burst of ordered records larger than the stdout pipe on natural exit', () => {
	const records = runConsumer(`
		const logger = createLogger({ name: 'sync', level: 'info' })
		const payload = 'x'.repeat(1024)
		for (let index = 0; index < 256; index++) logger.info({ index, payload })
	`)
	expect(records.map(({ index }) => index)).toEqual(Array.from({ length: 256 }, (_, i) => i))
	expect(records.every(({ payload }) => payload === 'x'.repeat(1024))).toBe(true)
})
