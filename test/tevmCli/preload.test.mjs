import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// The preload installs process-wide hooks. Run in a dedicated Node test process.
test('the offline CLI preload reports remote hosts and forwards local connections unchanged', async (t) => {
	const directory = mkdtempSync(join(tmpdir(), 'tevm-logger-'))
	t.after(() => rmSync(directory, { recursive: true, force: true }))
	const report = join(directory, 'report.jsonl')
	process.env.TEVM_LOGGER_REPORT = report

	// Install the stub before the preload captures connect. Even a broken guard cannot open a socket.
	const forwarded = []
	t.mock.method(Socket.prototype, 'connect', function (...args) {
		forwarded.push(args)
		return this
	})
	await import('./preload.mjs')
	const socket = new Socket()
	const callback = () => {}
	const local = [
		[443],
		[443, callback],
		[443, 'localhost'],
		['443', '127.0.0.1'],
		[443, '::1', callback],
		[{ port: 443 }],
		['/example.sock'],
		[{ path: '/example.sock' }],
		[[{ host: '::1', port: 443 }, callback]],
	]
	for (const args of local) assert.equal(socket.connect(...args), socket)
	assert.deepEqual(forwarded, local)

	const host = 'fixture.invalid'
	const remote = [[443, host], ['443', host, callback], [{ port: 443, host }], [[{ port: 443, host }, callback]]]
	for (const args of remote) {
		assert.throws(() => socket.connect(...args), /Offline integration test blocked a connection to fixture\.invalid/)
	}
	assert.deepEqual(forwarded, local)
	const entries = readFileSync(report, 'utf8')
		.trim()
		.split('\n')
		.map((line) => JSON.parse(line))
	assert.deepEqual(
		entries,
		remote.map(() => ({ event: 'blocked', host })),
	)
})
