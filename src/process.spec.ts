import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { hostname } from 'node:os'
import { text } from 'node:stream/consumers'
import { expect, it } from 'vitest'

const count = 2048
// Mixes 1 to 4 byte characters with JSON escapes. Each repetition is 20 bytes once encoded.
const payload = 'λ🦀é漢"\\\n\u2028'.repeat(50)
// About 2 MB in total, which exceeds what an unread stdout can hold in the parent's stream and the default OS buffers.
const program = `
	import { writeSync } from 'node:fs'
	import { createLogger } from ${JSON.stringify(new URL('./createLogger.js', import.meta.url).href)}
	const payload = ${JSON.stringify(payload)}
	const logger = createLogger({ name: 'flush-λ', level: 'info' })
	for (let index = 0; index < ${count}; index++) {
		logger.info({ index, nested: { payload: index + payload } }, 'записано ' + index)
	}
	writeSync(2, 'enqueued\\n')
`

const decode = (line: string | undefined): unknown => {
	try {
		return JSON.parse(line ?? '')
	} catch {
		return { unparseable: line }
	}
}

it('delivers every Unicode record in order when a backpressured process exits naturally', async () => {
	const child = spawn(process.execPath, ['--input-type=module', '--eval', program], {
		stdio: ['ignore', 'pipe', 'pipe'],
		timeout: 15_000,
		killSignal: 'SIGKILL',
	})
	let stderr = ''
	child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
		stderr += chunk
	})
	const replay = (detail: string) =>
		[
			detail,
			'replay: pnpm vitest run src/process.spec.ts (fixed input, no seed)',
			`node ${process.version} ${process.platform}-${process.arch}, records=${count}`,
			`exitCode=${child.exitCode} signal=${child.signalCode} stderr=${JSON.stringify(stderr)}`,
			`child program:\n${program}`,
		].join('\n')

	try {
		// Hold the read end until every call has returned. No sleep or assumptions
		// about the OS pipe capacity are needed to check natural-exit delivery.
		const closed = once(child, 'close')
		await Promise.race([once(child.stderr, 'data'), closed])
		expect(stderr, replay('logging did not finish')).toContain('enqueued')
		const [stdout, [exitCode, signal]] = await Promise.all([text(child.stdout), closed])
		expect({ exitCode, signal }, replay('child did not exit cleanly')).toEqual({ exitCode: 0, signal: null })
		expect(stdout.endsWith('\n'), replay('final record is truncated')).toBe(true)

		const lines = stdout.slice(0, -1).split('\n')
		for (let index = 0; index < count; index++) {
			// Comparing whole records also catches characters corrupted by a partial write.
			expect(decode(lines[index]), replay(`first mismatch at record ${index}, received ${lines.length} lines`)).toEqual(
				{
					level: 30,
					time: expect.any(Number),
					pid: child.pid,
					hostname: hostname(),
					name: 'flush-λ',
					index,
					nested: { payload: index + payload },
					msg: `записано ${index}`,
				},
			)
		}
		expect(lines.length, replay('unexpected extra records')).toBe(count)
	} finally {
		child.kill('SIGKILL')
	}
}, 20_000)
