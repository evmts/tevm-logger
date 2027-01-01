import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
	canonicalDigest,
	findViolations,
	isServeReady,
	type LogRecord,
	parseOutput,
	type RpcRequest,
	type Run,
	serve,
	severities,
	sha256,
} from './tevmCli.harness.js'

// `@tevm/cli` never imports the logger itself. `tevm serve --logging-level` hands the level to a memory client, which
// calls `createLogger` in `@tevm/node`, `@tevm/common`, `@tevm/evm`, `@tevm/blockchain` and `@tevm/state`.
// TEVM_CLI_DIR is a built `packages/tevm-cli` from https://github.com/evmts/tevm-cli.
const cliDirectory = process.env['TEVM_CLI_DIR'] && resolve(process.env['TEVM_CLI_DIR'])
const thisPackage = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '')
const driftedPackage = fileURLToPath(new URL('./fixtures/drifted-logger', import.meta.url))
const thisVersion = JSON.parse(readFileSync(join(thisPackage, 'package.json'), 'utf8')).version as string

const account = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'
const requests: RpcRequest[] = [
	{ method: 'eth_chainId' },
	{ method: 'eth_getBalance', params: [account, 'latest'] },
	// The identity precompile returns its calldata, so this goes through the EVM without a fixture contract.
	{ method: 'eth_call', params: [{ to: '0x0000000000000000000000000000000000000004', data: '0xc0ffee' }, 'latest'] },
	{ method: 'tevm_notAMethod' },
]
const expectedResponses = [
	{ result: '0x384' },
	{ result: '0x3635c9adc5dea00000' },
	{ result: '0xc0ffee' },
	{ error: { code: -32601, message: expect.stringContaining('tevm_notAMethod') } },
]

const expectHealthy = (run: Run) => {
	expect(run.exitCode).toBe(0)
	expect(run.blockedHosts).toEqual([])
	expect(run.responses).toEqual(expectedResponses)
}

describe.skipIf(!cliDirectory)('@tevm/cli serve with @tevm/logger', { timeout: 120_000 }, () => {
	const cli = cliDirectory as string
	const loggers = [
		{ label: 'the version locked by the CLI', loggerDirectory: undefined },
		{ label: 'this checkout', loggerDirectory: thisPackage },
	]

	it('has both packages built', () => {
		expect(existsSync(join(cli, 'dist/cli.js'))).toBe(true)
		expect(existsSync(join(thisPackage, 'dist/index.js'))).toBe(true)
	})

	it.each(loggers)('keeps stdout a single JSON envelope at info with $label', async ({ loggerDirectory }) => {
		const run = await serve({ cliDirectory: cli, loggingLevel: 'info', loggerDirectory, requests })
		expectHealthy(run)
		expect(run.stderr).toBe('')
		expect(JSON.parse(run.stdout)).toMatchObject({ ok: true, command: 'serve', result: { chainId: '900', fork: null } })
	})

	it.each(loggers)('reports an unknown level as a JSON failure with $label', async ({ loggerDirectory }) => {
		const run = await serve({ cliDirectory: cli, loggingLevel: 'verbose', loggerDirectory })
		expect(run.exitCode).toBe(1)
		expect(JSON.parse(run.stdout)).toEqual({
			ok: false,
			command: 'serve',
			error: { message: 'default level:verbose must be included in custom levels' },
		})
	})

	it('emits the same debug records from every version on every run', async () => {
		const runs: Run[] = []
		for (const { loggerDirectory } of [...loggers, ...loggers, ...loggers]) {
			runs.push(await serve({ cliDirectory: cli, loggingLevel: 'debug', loggerDirectory, requests }))
		}
		const digests = runs.map((run) => {
			expectHealthy(run)
			const { records, envelope } = parseOutput(run.stdout, run.stderr)
			expect(findViolations(records, { pid: run.pid, loggingLevel: 'debug' })).toEqual([])
			expect(new Set(records.map((record) => (record as LogRecord).name))).toEqual(
				new Set(['TevmClient', '@tevm/common', '@tevm/blockchain', '@tevm/evm', '@tevm/state-manager']),
			)
			expect(envelope).toMatchObject({ ok: true, command: 'serve' })
			return { version: run.logger?.version, records: records.length, canonical: canonicalDigest(records) }
		})
		console.table(digests.map((digest, index) => ({ ...digest, raw: sha256(runs[index]?.stdout ?? '').slice(0, 16) })))

		// The two versions must differ, or this proves nothing about drift.
		expect(runs[1]?.logger).toEqual({ directory: thisPackage, version: thisVersion })
		expect(runs[0]?.logger?.directory).not.toBe(thisPackage)
		expect(new Set(digests.map(({ canonical }) => canonical)).size).toBe(1)
	})

	it('detects an incompatible logger that the CLI itself accepts', async () => {
		const run = await serve({ cliDirectory: cli, loggingLevel: 'debug', loggerDirectory: driftedPackage, requests })
		expectHealthy(run)
		expect(run.logger).toEqual({ directory: driftedPackage, version: '999.0.0' })
		const { records } = parseOutput(run.stdout, run.stderr)
		expect(records.length).toBeGreaterThan(0)
		const violations = findViolations(records, { pid: run.pid, loggingLevel: 'debug' })
		expect(violations).toContain('record 0: level undefined is not a known severity')
		expect(violations).toContain('record 0: name is missing')
	})
})

describe('wrong data', () => {
	const good = { level: 20, time: 1, pid: 7, hostname: 'h', name: '@tevm/evm', msg: 'ready' }
	const check = (record: object) => findViolations([record], { pid: 7, loggingLevel: 'debug' })

	it('accepts a valid record', () => {
		expect(check(good)).toEqual([])
	})

	it.each([
		['a text severity', { level: 'debug' }, 'level "debug" is not a known severity'],
		['a record below the threshold', { level: severities.trace }, 'level 10 is below debug'],
		['another process', { pid: 8 }, 'pid 8 is not the CLI process'],
		['a missing component', { name: undefined }, 'name is missing'],
		['a string timestamp', { time: '1' }, 'time is not an integer'],
	])('rejects %s', (_, change, violation) => {
		expect(check({ ...good, ...change })).toEqual([`record 0: ${violation}`])
	})

	it('changes the digest when a value changes but not when order or process fields do', () => {
		const other = { ...good, msg: 'done' }
		expect(canonicalDigest([other, { ...good, time: 2, pid: 9 }])).toBe(canonicalDigest([good, other]))
		expect(canonicalDigest([good, { ...other, msg: 'DONE' }])).not.toBe(canonicalDigest([good, other]))
	})

	it('accepts the JSON response on stdout with structured logs on stderr', () => {
		const envelope = { ok: true, command: 'serve' }
		expect(parseOutput(JSON.stringify(envelope), JSON.stringify(good))).toEqual({ records: [good], envelope })
	})

	it.each([true, false])('keeps an application ok field (%s) in its log record', (ok) => {
		const record = { ...good, ok }
		const envelope = { ok: true, command: 'serve' }
		const output = [record, envelope].map((value) => JSON.stringify(value)).join('\n')
		expect(parseOutput(output)).toEqual({ records: [record], envelope })
	})

	it('waits for a complete serve response before sending requests', () => {
		const log = JSON.stringify({ ...good, ok: true, command: 'serve' })
		const response = JSON.stringify({ ok: true, command: 'serve' }, null, 2)
		expect(isServeReady(log)).toBe(false)
		expect(isServeReady('{"ok":true,"command":"other"}')).toBe(false)
		expect(isServeReady('{"ok":false,"command":"serve"}')).toBe(false)
		expect(isServeReady(`${log}\n${response.slice(0, -1)}`)).toBe(false)
		expect(isServeReady(`${log}\n${response}\n`)).toBe(true)
	})

	it('rejects a truncated record and a truncated envelope', () => {
		const line = JSON.stringify(good)
		expect(parseOutput(`${line}\n{\n  "ok": true\n}\n`)).toEqual({ records: [good], envelope: { ok: true } })
		expect(() => parseOutput(`${line.slice(0, -4)}\n{\n  "ok": true\n}\n`)).toThrow(SyntaxError)
		expect(() => parseOutput(`${line}\n{\n  "ok": true\n`)).toThrow(SyntaxError)
	})
})
