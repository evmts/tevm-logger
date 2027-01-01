import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempDisposableSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Level } from '../src/index.js'

/** Numeric severities that `@tevm/logger` puts on the wire. */
export const severities: Record<Level, number> = { trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60 }

export type LogRecord = { level: number; time: number; pid: number; hostname: string; name: string; msg?: string }
export type RpcRequest = { method: string; params?: readonly unknown[] }
export type RpcResponse = { result?: unknown; error?: { code: number; message: string } }
export type Run = {
	exitCode: number | null
	pid: number
	stdout: string
	stderr: string
	responses: RpcResponse[]
	logger: { directory: string; version: string } | undefined
	blockedHosts: string[]
}

const preload = fileURLToPath(new URL('./tevmCli/preload.mjs', import.meta.url))

const freePort = () =>
	new Promise<number>((resolve, reject) => {
		const server = createServer()
		server.on('error', reject)
		server.listen(0, '127.0.0.1', () => {
			const { port } = server.address() as { port: number }
			server.close(() => resolve(port))
		})
	})

/**
 * Run the built `tevm serve --json`, answer `requests` in order, then stop it with SIGTERM.
 * A server that exits during startup is returned as is, because that is the failure path under test.
 */
export const serve = async (options: {
	cliDirectory: string
	loggingLevel: string
	loggerDirectory?: string | undefined
	requests?: readonly RpcRequest[]
}): Promise<Run> => {
	const port = await freePort()
	using directory = mkdtempDisposableSync(join(tmpdir(), 'tevm-logger-cli-'))
	const report = join(directory.path, 'report.jsonl')
	const child = spawn(
		process.execPath,
		[
			'--import',
			preload,
			join(options.cliDirectory, 'dist/cli.js'),
			...['serve', '--json', '--host', '127.0.0.1', '--port', String(port)],
			...['--logging-level', options.loggingLevel],
		],
		{
			env: {
				PATH: process.env['PATH'],
				NO_COLOR: '1',
				TEVM_LOGGER_REPORT: report,
				TEVM_LOGGER_DIR: options.loggerDirectory ?? '',
			},
			stdio: ['ignore', 'pipe', 'pipe'],
		},
	)
	let stdout = ''
	let stderr = ''
	child.stdout.setEncoding('utf8').on('data', (chunk) => {
		stdout += chunk
	})
	child.stderr.setEncoding('utf8').on('data', (chunk) => {
		stderr += chunk
	})
	let running = true
	const exited = new Promise<number | null>((resolve) => {
		child.on('close', (code) => {
			running = false
			resolve(code)
		})
	})

	const responses: RpcResponse[] = []
	try {
		const deadline = Date.now() + 30_000
		// The success envelope is printed only after the port is bound. On failure the CLI must exit by itself.
		while (running && !isServeReady(stdout)) {
			if (Date.now() > deadline) throw new Error(`tevm serve did not start. stderr: ${stderr}`)
			await new Promise((resolve) => setTimeout(resolve, 25))
		}
		for (const [index, request] of (options.requests ?? []).entries()) {
			if (!running) break
			const response = await fetch(`http://127.0.0.1:${port}`, {
				method: 'POST',
				body: JSON.stringify({ jsonrpc: '2.0', id: index, params: [], ...request }),
				signal: AbortSignal.timeout(30_000),
			})
			const { result, error } = (await response.json()) as RpcResponse
			responses.push(error ? { error } : { result })
		}
	} finally {
		if (running) {
			child.kill('SIGTERM')
			const timeout = setTimeout(() => child.kill('SIGKILL'), 5_000)
			await exited
			clearTimeout(timeout)
		}
	}
	const exitCode = await exited
	const events = readFileSync(report, 'utf8')
		.trim()
		.split('\n')
		.map((line) => JSON.parse(line))
	const logger = events.find(({ event }) => event === 'logger')
	return {
		exitCode,
		pid: child.pid as number,
		stdout,
		stderr,
		responses,
		logger: logger && { directory: logger.directory, version: logger.version },
		blockedHosts: events.filter(({ event }) => event === 'blocked').map(({ host }) => host),
	}
}

/**
 * Inspect the emitted logger records independently of the CLI's choice of stream.
 * Older CLIs interleave the records with the response on stdout.
 */
export const parseOutput = (stdout: string, stderr = '') => {
	const records: unknown[] = []
	const rest: string[] = []
	for (const line of stdout.split('\n')) {
		if (line.startsWith('{"')) {
			const value = JSON.parse(line)
			// A structured log may carry its own boolean ok field.
			const log = 'level' in value && 'time' in value && 'pid' in value
			if (log || typeof value.ok !== 'boolean') {
				records.push(value)
				continue
			}
		}
		rest.push(line)
	}
	for (const line of stderr.split('\n')) {
		if (line) records.push(JSON.parse(line))
	}
	return { records, envelope: JSON.parse(rest.join('\n')) as Record<string, unknown> }
}

/** Wait for the complete startup response, including when stdout arrives in chunks. */
export const isServeReady = (stdout: string) => {
	if (!stdout.includes('"ok"')) return false
	try {
		const { envelope } = parseOutput(stdout)
		return envelope?.['ok'] === true && envelope['command'] === 'serve'
	} catch (error) {
		if (error instanceof SyntaxError) return false
		throw error
	}
}

/** Check the wire contract a CLI consumer relies on. Returns every violation instead of stopping at the first. */
export const findViolations = (records: readonly unknown[], expected: { pid: number; loggingLevel: Level }) => {
	const known = new Set(Object.values(severities))
	return records.flatMap((record, index) => {
		const { level, time, pid, hostname, name, msg } = record as Partial<LogRecord>
		return [
			!known.has(level as number) && `level ${JSON.stringify(level)} is not a known severity`,
			(level as number) < severities[expected.loggingLevel] && `level ${level} is below ${expected.loggingLevel}`,
			!Number.isInteger(time) && 'time is not an integer',
			pid !== expected.pid && `pid ${pid} is not the CLI process`,
			typeof hostname !== 'string' && 'hostname is missing',
			(typeof name !== 'string' || name === '') && 'name is missing',
			msg !== undefined && typeof msg !== 'string' && 'msg is not a string',
		]
			.filter((violation) => violation !== false)
			.map((violation) => `record ${index}: ${violation}`)
	})
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

/**
 * Digest the records without process-specific fields and without order. TEVM copies state concurrently, so the
 * order of its debug records differs between runs while the records themselves do not.
 */
export const canonicalDigest = (records: readonly unknown[]) =>
	sha256(
		records
			.map((record) => {
				const { time, pid, hostname, ...stable } = record as LogRecord
				return JSON.stringify(stable)
			})
			.sort()
			.join('\n'),
	)
