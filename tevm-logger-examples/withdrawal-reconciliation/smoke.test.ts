import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'

const cwd = import.meta.dirname
const read = (path: string) => readFileSync(`${cwd}/${path}`, 'utf8')

const run = (...args: string[]) => {
	const { status, stdout, stderr } = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' })
	return { status, stdout, stderr }
}

/** Runs the worker and saves its stdout, as the shell redirections in the README do. */
const settle = (path: string, ...flags: string[]) => {
	const { status, stdout, stderr } = run('settle.ts', ...flags)
	assert.deepEqual({ status, stderr }, { status: 0, stderr: '' })
	writeFileSync(`${cwd}/${path}`, stdout)
}

/** Drops the values that differ between runs and machines. */
const stable = (line: string) => {
	const { time, pid, hostname, ...record } = JSON.parse(line)
	assert.equal(typeof time, 'number')
	assert.equal(typeof pid, 'number')
	assert.equal(typeof hostname, 'string')
	if (record.err) {
		assert.match(record.err.stack, /^ReceiptTimeoutError: no receipt after 30000 ms\n/)
		delete record.err.stack
	}
	return JSON.stringify(record)
}

test('the worker logs every integer as an exact string', () => {
	settle('out/settle.ndjson')
	const lines = read('out/settle.ndjson').trimEnd().split('\n')
	assert.equal(`${lines.map(stable).join('\n')}\n`, read('expected/settle.ndjson'))
})

test('the exact log reconciles', () => {
	settle('out/settle.ndjson')
	assert.deepEqual(run('reconcile.ts', 'out/settle.ndjson'), {
		status: 0,
		stdout: read('expected/report.txt'),
		stderr: '',
	})
})

test('a log of raw BigInt values fails with recovery steps', () => {
	settle('out/raw.ndjson', '--raw-bigints')
	assert.deepEqual(run('reconcile.ts', 'out/raw.ndjson'), {
		status: 1,
		stdout: '',
		stderr: read('expected/failure.txt'),
	})
})

test('the raw log can be recovered from its text', () => {
	settle('out/raw.ndjson', '--raw-bigints')
	assert.deepEqual(run('reconcile.ts', '--recover', 'out/raw.ndjson'), {
		status: 0,
		stdout: read('expected/report.txt'),
		stderr: 'Recovered from the text of out/raw.ndjson: 4 integers\n',
	})
})

test('the README shows the output checked here', () => {
	const readme = read('../README.md')
	for (const path of ['expected/report.txt', 'expected/failure.txt']) {
		assert.ok(readme.includes(`\`\`\`text\n${read(path)}\`\`\``), `README.md does not contain ${path}`)
	}
})

test('the report rejects incorrect assets and unknown outcomes even when the amounts match', () => {
	for (const edit of [{ asset: 'DAI' }, { status: 'pending' }]) {
		const lines = read('expected/settle.ndjson').trimEnd().split('\n')
		lines[0] = JSON.stringify({ ...JSON.parse(lines[0]!), ...edit })
		writeFileSync(`${cwd}/out/invalid.ndjson`, lines.join('\n'))
		const { status, stdout, stderr } = run('reconcile.ts', 'out/invalid.ndjson')
		assert.equal(status, 1)
		assert.equal(stdout, '')
		assert.match(stderr, /LEDGER MISMATCH\n {2}wd-7001/)
	}
})

test('the report distinguishes duplicate and unknown withdrawals in an otherwise complete log', () => {
	const lines = read('expected/settle.ndjson').trimEnd().split('\n')
	const first = JSON.parse(lines[0]!)
	for (const [withdrawalId, reason] of [
		['wd-7001', 'expected 1 outcome in the log, found 2'],
		['wd-9999', 'not in the ledger'],
	] as const) {
		const extra = JSON.stringify({ ...first, withdrawalId })
		const path = 'out/extra-withdrawal.ndjson'
		writeFileSync(`${cwd}/${path}`, [...lines, extra].join('\n'))
		assert.deepEqual(run('reconcile.ts', path), {
			status: 1,
			stdout: '',
			stderr: `LEDGER MISMATCH\n  ${withdrawalId}: ${reason}\n`,
		})
	}
})

for (const value of [null, [], 7, true, 'diagnostic']) {
	for (const recover of [false, true]) {
		test(`rejects a non-record line containing ${JSON.stringify(value)} (recover=${recover})`, () => {
			const path = 'out/non-record.ndjson'
			const lines = read('expected/settle.ndjson').trimEnd().split('\n')
			lines.splice(2, 0, JSON.stringify(value))
			writeFileSync(`${cwd}/${path}`, lines.join('\n'))
			const result = run('reconcile.ts', ...(recover ? ['--recover'] : []), path)
			assert.equal(result.status, 2)
			assert.equal(result.stdout, '')
			assert.match(result.stderr, /^out\/non-record\.ndjson:3 is not a JSON log record:/)
		})
	}
}
