import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import ledger from './ledger.json' with { type: 'json' }
import { createExactLogger, createRawLogger } from './logger.ts'

// Each invocation gets its own output tree, even if two smoke suites run concurrently.
const cwd = mkdtempSync(join(tmpdir(), 'withdrawal-smoke-'))
after(() => rmSync(cwd, { recursive: true, force: true }))
mkdirSync(join(cwd, 'out'))
const read = (path: string) => readFileSync(join(path.startsWith('out/') ? cwd : import.meta.dirname, path), 'utf8')

const run = (script: string, ...args: string[]) => {
	const { status, stdout, stderr, error } = spawnSync(process.execPath, [join(import.meta.dirname, script), ...args], {
		cwd,
		encoding: 'utf8',
	})
	assert.ifError(error)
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

const report = read('expected/report.txt')
const lines = read('expected/settle.ndjson').trimEnd().split('\n')
const outcomes = lines.slice(0, -1)
const input = 'out/reconciliation fixture.ndjson'
const reconcile = (text: string, ...flags: string[]) => {
	writeFileSync(join(cwd, input), text)
	return run('reconcile.ts', ...flags, input)
}
const success = { status: 0, stdout: report, stderr: '' }
const mismatch = (...reasons: string[]) => ({
	status: 1,
	stdout: '',
	stderr: `LEDGER MISMATCH\n${reasons.map((reason) => `  ${reason}\n`).join('')}`,
})

test('the usage error goes to stderr before any ledger processing', () => {
	assert.deepEqual(run('reconcile.ts', '--recover'), {
		status: 2,
		stdout: '',
		stderr: 'Usage: node reconcile.ts [--recover] <log file>\n',
	})
})

test('an absent input is an I/O error rather than a missing withdrawal', () => {
	const result = run('reconcile.ts', 'out/absent.ndjson')
	assert.equal(result.status, 2)
	assert.equal(result.stdout, '')
	assert.match(result.stderr, /ENOENT.*absent\.ndjson/)
})

test('a misspelled recovery option cannot silently enable recovery', () => {
	const result = reconcile(lines.join('\n'), '--recvoer')
	assert.equal(result.status, 2)
	assert.equal(result.stdout, '')
	assert.match(result.stderr, /recvoer/)
})

test('the summary is optional and an unterminated final outcome is included', () => {
	assert.deepEqual(reconcile(outcomes.join('\n')), success)
})

test('CRLF and trailing whitespace do not change the report', () => {
	assert.deepEqual(reconcile(`${lines.join('\r\n')}\r\n \t\r\n`), success)
})

test('statusless progress records do not count as repeated outcomes', () => {
	const progress = JSON.stringify({ withdrawalId: 'wd-7001', amount: '1', msg: 'waiting' })
	assert.deepEqual(reconcile([progress, ...lines, progress].join('\n')), success)
})

test('an explicit null status cannot hide a duplicate outcome as progress', () => {
	const extra = JSON.stringify({ withdrawalId: 'wd-7001', status: null })
	assert.deepEqual(reconcile([...lines, extra].join('\n')), mismatch('wd-7001: expected 1 outcome in the log, found 2'))
})

test('the report requires a revert reason and the serialized err fields from the worker', () => {
	const expected = mismatch('wd-7006: invalid reason', 'wd-7007: invalid err.type or err.message')
	for (const [reason, failure, ...flags] of [
		[undefined, { error: { type: 'Error', message: 'timeout' } }],
		['  ', { err: { type: 'Error', message: '' } }, '--recover'],
		[42, { err: { message: 'timeout' } }],
	] as const) {
		const malformed = lines.map((line) => {
			const record = JSON.parse(line)
			if (record.status === 'reverted') record.reason = reason
			if (record.status === 'failed') return JSON.stringify({ ...record, err: undefined, ...failure })
			return JSON.stringify(record)
		})
		assert.deepEqual(reconcile(malformed.join('\n'), ...flags), expected)
	}
})

test('an empty file is rejected as unreadable', () => {
	assert.deepEqual(reconcile(''), {
		status: 2,
		stdout: '',
		stderr: `${input}:1 is not a JSON log record: \n`,
	})
})

test('an internal blank line has a physical line number', () => {
	assert.deepEqual(reconcile([outcomes[0], '', ...outcomes.slice(1)].join('\n')), {
		status: 2,
		stdout: '',
		stderr: `${input}:2 is not a JSON log record: \n`,
	})
})

test('a malformed record takes precedence over earlier recoverable drift', () => {
	const bad = 'unstructured diagnostic '.repeat(6)
	const text = ['{"amount":9007199254740993}', bad, ...lines].join('\n')
	assert.deepEqual(reconcile(text, '--recover'), {
		status: 2,
		stdout: '',
		stderr: `${input}:2 is not a JSON log record: ${bad.slice(0, 60)}\n`,
	})
})

test('a summary alone cannot replace any of the expected outcomes', () => {
	assert.deepEqual(
		reconcile(lines.at(-1)!),
		mismatch(...ledger.map(({ id }) => `${id}: expected 1 outcome in the log, found 0`)),
	)
})

test('simultaneous unknown, missing, and duplicated IDs are reported in ledger order after unknown IDs', () => {
	const extra = JSON.stringify({ ...JSON.parse(outcomes[0]!), withdrawalId: 'wd-unlisted' })
	const inputLines = [outcomes[4], ...outcomes.slice(1), extra]
	assert.deepEqual(
		reconcile(inputLines.join('\n')),
		mismatch(
			'wd-unlisted: not in the ledger',
			'wd-7001: expected 1 outcome in the log, found 0',
			'wd-7005: expected 1 outcome in the log, found 2',
		),
	)
})

test('reverted and failed outcomes must still match ledger amounts', () => {
	const altered = outcomes.map((line, index) =>
		index < 5 ? line : JSON.stringify({ ...JSON.parse(line), amount: '0' }),
	)
	assert.deepEqual(
		reconcile(altered.join('\n')),
		mismatch(...ledger.slice(5).map(({ id, amount }) => `${id}: log says 0, ledger says ${amount}`)),
	)
})

for (const recover of [false, true]) {
	test(`amounts must be integer tokens or decimal strings (recover=${recover})`, () => {
		const { id, amount } = ledger[0]!
		const check = (token: string) => {
			const text = lines.join('\n').replace(`"amount":"${amount}"`, `"amount":${token}`)
			return reconcile(text, ...(recover ? ['--recover'] : []))
		}
		assert.deepEqual(check(amount), success)
		for (const token of ['2000000000000000001e0', '2000000000000000000.1', '2e18']) {
			assert.deepEqual(check(token), mismatch(`${id}: log says ${token}, ledger says ${amount}`))
		}
		for (const token of [`["${amount}"]`, 'null', '{}', 'true']) {
			assert.deepEqual(check(token), mismatch(`${id}: invalid amount`))
		}
	})
}

test('recovery does not repair a raw log that has already been parsed and rewritten', () => {
	const worker = run('settle.ts', '--raw-bigints')
	assert.equal(worker.status, 0)
	const rewritten = worker.stdout
		.trimEnd()
		.split('\n')
		.map((line) => JSON.stringify(JSON.parse(line)))
	const result = reconcile(rewritten.join('\n'), '--recover')
	assert.equal(result.status, 1)
	assert.equal(result.stdout, '')
	assert.match(result.stderr, /LEDGER MISMATCH\n/)
	for (const { id, amount } of ledger) {
		if (BigInt(Number(amount)) !== BigInt(amount)) {
			assert.ok(result.stderr.includes(`${id}: log says ${Number(amount)}, ledger says ${amount}\n`))
		}
	}
})

test('exact recovery is silent on an already exact log', () => {
	assert.deepEqual(reconcile(lines.join('\n'), '--recover'), success)
})

test('drift detection runs before ledger comparison and recovery still checks the ledger', () => {
	const text = ['{"gasUsed":9007199254740993}', ...outcomes.slice(1)].join('\n')
	const rejected = reconcile(text)
	assert.equal(rejected.status, 1)
	assert.equal(rejected.stdout, '')
	assert.match(rejected.stderr, /^INEXACT INTEGERS/)
	assert.doesNotMatch(rejected.stderr, /LEDGER MISMATCH/)
	const missing = mismatch('wd-7001: expected 1 outcome in the log, found 0')
	assert.deepEqual(reconcile(text, '--recover'), {
		...missing,
		stderr: `Recovered from the text of ${input}: 1 integers\n${missing.stderr}`,
	})
})

test('nested drift shows array indices, anonymous records and deduplicated remediation fields', () => {
	const nested = '{"items":[null,{"amount":9007199254740993}],"gasUsed":-9007199254740993}'
	const text = [nested, nested, ...lines].join('\n')
	const result = reconcile(text)
	assert.equal(result.status, 1)
	assert.equal(result.stdout, '')
	assert.ok(result.stderr.startsWith(`INEXACT INTEGERS in ${input}: 4\n`))
	for (const line of [1, 2]) {
		assert.ok(result.stderr.includes(`line ${line}  -  items.1.amount\n`))
		assert.ok(result.stderr.includes(`line ${line}  -  gasUsed\n`))
	}
	assert.ok(result.stderr.includes('integerFields (logger.ts): items.1.amount, gasUsed\n'))
	assert.match(result.stderr, /move nested fields up first/)
	assert.deepEqual(reconcile(text, '--recover'), {
		...success,
		stderr: `Recovered from the text of ${input}: 4 integers\n`,
	})
})

test('recovery leaves the original worker file byte-for-byte intact', () => {
	settle('out/original.ndjson', '--raw-bigints')
	const before = read('out/original.ndjson')
	assert.equal(run('reconcile.ts', '--recover', 'out/original.ndjson').status, 0)
	assert.equal(read('out/original.ndjson'), before)
})

test('the exact logger serializes integer bindings inherited through separate child levels', () => {
	const worker = createExactLogger()
	const job = worker.child({ amount: 9007199254740993n })
	const receipt = job.child({ blockNumber: 0n }).child({ gasUsed: 21000n })
	assert.deepEqual(receipt.bindings(), {
		name: 'withdrawal-worker',
		amount: '9007199254740993',
		blockNumber: '0',
		gasUsed: '21000',
	})
	assert.deepEqual(job.bindings(), { name: 'withdrawal-worker', amount: '9007199254740993' })
	assert.deepEqual(worker.bindings(), { name: 'withdrawal-worker' })
})

test('the exact logger writes a zero amount as "0" and leaves decimal-string amounts unchanged', () => {
	const worker = createExactLogger()
	for (const [amount, expected] of [
		[0n, '0'],
		['0', '0'],
		['00', '00'],
		['9007199254740993', '9007199254740993'],
	] as const) {
		assert.deepEqual(worker.child({ amount }).bindings(), { name: 'withdrawal-worker', amount: expected })
	}
})

test('integer serializers preserve non-BigInt values without coercing or mutating their inputs', () => {
	const fields = Object.freeze({ amount: '000123', blockNumber: 12, gasUsed: null })
	assert.deepEqual(createExactLogger().child(fields).bindings(), { name: 'withdrawal-worker', ...fields })
})

test('exact serialization is limited to the registered top-level fields', () => {
	const fields = { amount: 7n, nested: { amount: 7n }, count: 7n }
	assert.deepEqual(createExactLogger().child(fields).bindings(), {
		name: 'withdrawal-worker',
		amount: '7',
		nested: { amount: 7 },
		count: 7,
	})
})

test('creating an exact child does not install serializers on later raw workers', () => {
	const exact = createExactLogger().child({ amount: 3n })
	const raw = createRawLogger().child({ amount: 3n })
	assert.equal(exact.bindings()['amount'], '3')
	assert.equal(raw.bindings()['amount'], 3)
})

test('independent withdrawal children keep their own amounts when bound from the same worker', () => {
	const worker = createExactLogger()
	const children = ledger.map(({ id, amount }) => worker.child({ withdrawalId: id, amount: BigInt(amount) }))
	assert.deepEqual(
		children.map((child) => child.bindings()),
		ledger.map(({ id, amount }) => ({ name: 'withdrawal-worker', withdrawalId: id, amount })),
	)
})

// One generated batch per CLI check keeps subprocess overhead bounded.
// At 2^n the next representable value is 2^(n-52) away. Both signs
// exercise the direction of the rounding diagnostic without using Number as an oracle.
const exponents = [53n, 54n, 59n, 64n, 80n, 96n, 127n, 160n, 192n, 224n, 255n]

test('representable large integers never trigger recovery merely because they are unsafe', () => {
	const exact = exponents.flatMap((n) => {
		const base = 1n << n
		const step = 1n << (n - 52n)
		return [base, -base, base + step, -(base + step)].map((value) => `{"gasUsed":${value}}`)
	})
	assert.deepEqual(reconcile([...exact, ...lines].join('\n')), success)
})

test('recovery preserves both signs beyond the finite Number range', () => {
	const largest = BigInt(Number.MAX_VALUE)
	const overflow = 1n << 1024n
	const text = [
		`{"exact":[${largest},${-largest}]}`,
		`{"fee":${overflow},"nested":{"fee":${-overflow}}}`,
		...lines,
	].join('\n')
	const result = reconcile(text)
	assert.equal(result.status, 1)
	assert.equal(result.stdout, '')
	assert.ok(result.stderr.startsWith(`INEXACT INTEGERS in ${input}: 2\n`))
	assert.ok(result.stderr.includes(`in the log        ${overflow}\n    after JSON.parse  Infinity  (overflow)`))
	assert.ok(result.stderr.includes(`in the log        ${-overflow}\n    after JSON.parse  -Infinity  (overflow)`))
	assert.deepEqual(reconcile(text, '--recover'), {
		...success,
		stderr: `Recovered from the text of ${input}: 2 integers\n`,
	})
})

test('ties on consecutive floating-point intervals round to even with exact signed deltas', () => {
	const pairs = exponents.flatMap((n) => {
		const base = 1n << n
		const step = 1n << (n - 52n)
		return [1n, -1n].flatMap((sign) => [
			{ written: sign * (base + step / 2n), parsed: sign * base },
			{ written: sign * (base + step + step / 2n), parsed: sign * (base + 2n * step) },
		])
	})
	const fields = pairs.map(({ written }) => `{"fee":${written}}`)
	const text = [...fields, ...lines].join('\n')
	const result = reconcile(text)
	assert.equal(result.status, 1)
	assert.equal(result.stdout, '')
	assert.ok(result.stderr.startsWith(`INEXACT INTEGERS in ${input}: ${pairs.length}\n`))
	for (const [index, { written, parsed }] of pairs.entries()) {
		const delta = parsed - written
		assert.ok(
			result.stderr.includes(
				`line ${index + 1}  -  fee\n    in the log        ${written}\n    after JSON.parse  ${parsed}  (${delta > 0 ? '+' : ''}${delta})\n`,
			),
		)
	}
	assert.deepEqual(reconcile(text, '--recover'), {
		...success,
		stderr: `Recovered from the text of ${input}: ${pairs.length} integers\n`,
	})
})

test('decimal strings preserve signed boundary values at every registered field', () => {
	const worker = createExactLogger()
	for (const n of exponents) {
		const base = 1n << n
		for (const amount of [base - 1n, base + 1n, -base - 1n]) {
			const fields = Object.freeze({ amount, gasUsed: amount * 2n, blockNumber: amount + 1n })
			const bound = worker.child(fields).bindings()
			for (const [key, value] of Object.entries(fields)) {
				assert.equal(typeof bound[key], 'string')
				assert.equal(bound[key], value.toString())
			}
		}
	}
})

test('rotations of the outcome stream preserve counts, totals and failure details', () => {
	for (let split = 1; split < outcomes.length; split++) {
		const rotated = [...outcomes.slice(split), ...outcomes.slice(0, split)]
		const result = reconcile(rotated.join('\n'))
		assert.equal(result.status, 0)
		assert.equal(result.stderr, '')
		// The report lists assets in first-seen order.
		assert.deepEqual(result.stdout.split('\n').sort(), report.split('\n').sort())
	}
})

test('removing each outcome is diagnosed by identity even with an unchanged summary', () => {
	for (const [index, { id }] of ledger.entries()) {
		const incomplete = lines.filter((_, position) => position !== index)
		assert.deepEqual(reconcile(incomplete.join('\n')), mismatch(`${id}: expected 1 outcome in the log, found 0`))
	}
})

test('mixed quoted and bare amounts recover to the same report regardless of which rows are raw', () => {
	for (const mask of [0b0101010, 0b1010101, 0b1110000]) {
		let count = 0
		const mixed = outcomes.map((line, index) => {
			if ((mask & (1 << index)) === 0) return line
			const { amount } = ledger[index]!
			if (BigInt(amount) !== BigInt(Number(amount))) count++
			return line.replace(`"amount":"${amount}"`, `"amount":${amount}`)
		})
		assert.deepEqual(reconcile(mixed.join('\n'), '--recover'), {
			...success,
			stderr: count ? `Recovered from the text of ${input}: ${count} integers\n` : '',
		})
	}
})
