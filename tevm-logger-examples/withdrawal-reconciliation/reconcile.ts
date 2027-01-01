// Checks a settlement log against ledger.json. Exits 0 if they agree, 1 if they do not, 2 if the log is unreadable.
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import ledger from './ledger.json' with { type: 'json' }

/** Records about one withdrawal carry a `status`; the closing summary record does not. */
type LogRecord = {
	withdrawalId?: string
	asset?: string
	amount?: string | number | bigint
	status?: 'settled' | 'reverted' | 'failed'
	reason?: string
	err?: { type: string; message: string }
}

type ParseWithSource = (
	text: string,
	reviver: (key: string, value: unknown, context: { source?: string }) => unknown,
) => unknown

/** JSON.parse, except that integers outside the safe range come back as BigInt with every digit intact. */
const parseExact = (line: string) =>
	(JSON.parse as ParseWithSource)(line, (key, value, { source }) => {
		if (typeof value !== 'number') return value
		if (!source || !/^-?\d+$/.test(source)) {
			// Compare fractional and exponent amounts as written, never as a rounded Number.
			return key === 'amount' ? source : value
		}
		return Number.isSafeInteger(value) ? value : BigInt(source)
	})

const readLog = (path: string) =>
	readFileSync(path, 'utf8')
		.trimEnd()
		.split('\n')
		.map((line, index) => {
			try {
				const record = parseExact(line)
				if (typeof record !== 'object' || record === null || Array.isArray(record)) {
					throw new Error('Expected a JSON object')
				}
				return record as LogRecord
			} catch {
				throw new Error(`${path}:${index + 1} is not a JSON log record: ${line.slice(0, 60)}`)
			}
		})

/** Lists every BigInt in a parsed record with its dotted path. */
const findBigints = (value: unknown, path: string[] = []): { field: string; written: bigint }[] => {
	if (typeof value === 'bigint') return [{ field: path.join('.'), written: value }]
	if (typeof value !== 'object' || value === null) return []
	return Object.entries(value).flatMap(([key, child]) => findBigints(child, [...path, key]))
}

/** A bare integer can overflow to signed infinity before BigInt sees it. */
const parsedInteger = (written: bigint) => {
	const value = Number(written)
	return Number.isFinite(value) ? BigInt(value) : value
}

/** Lists the integers that a plain JSON.parse would change. Round amounts such as 2 ETH survive it. */
const findDrift = (records: LogRecord[]) =>
	records.flatMap((record, index) =>
		findBigints(record)
			.map(({ field, written }) => ({
				where: `line ${index + 1}  ${record.withdrawalId ?? '-'}  ${field}`,
				field,
				written,
				parsed: parsedInteger(written),
			}))
			.filter(({ written, parsed }) => written !== parsed),
	)

const describeDrift = (path: string, drift: ReturnType<typeof findDrift>) => {
	const rows = drift.map(
		({ where, written, parsed }) => `  ${where}
    in the log        ${written}
    after JSON.parse  ${parsed}  (${typeof parsed === 'number' ? 'overflow' : `${parsed > written ? '+' : ''}${parsed - written}`})
`,
	)
	const fields = [...new Set(drift.map(({ field }) => field))].join(', ')
	const nestedHint = fields.includes('.')
		? '\n     Serializers match top-level keys only, so move nested fields up first.'
		: ''
	return `INEXACT INTEGERS in ${path}: ${drift.length}
${rows.join('')}
The digits in the file are still correct unless another program has rewritten it.
  1. Recover this log:  node reconcile.ts --recover ${path}
  2. Fix the writer:    log through createExactLogger() and list these fields in integerFields (logger.ts): ${fields}${nestedHint}
`
}

const hasText = (value: unknown) => typeof value === 'string' && value.trim().length > 0

const compareWithLedger = (outcomes: LogRecord[]) => {
	const unknown = outcomes.filter(({ withdrawalId }) => !ledger.some(({ id }) => id === withdrawalId))
	return [
		...unknown.map(({ withdrawalId }) => `${withdrawalId}: not in the ledger`),
		...ledger.flatMap(({ id, asset, amount }) => {
			const logged = outcomes.filter(({ withdrawalId }) => withdrawalId === id)
			const [record] = logged
			if (!record || logged.length !== 1) return [`${id}: expected 1 outcome in the log, found ${logged.length}`]
			if (record.asset !== asset) return [`${id}: log says ${record.asset}, ledger says ${asset}`]
			if (!record.status || !['settled', 'reverted', 'failed'].includes(record.status)) {
				return [`${id}: invalid status ${record.status}`]
			}
			if (record.status === 'reverted' && !hasText(record.reason)) return [`${id}: invalid reason`]
			if (record.status === 'failed' && (!hasText(record.err?.type) || !hasText(record.err?.message))) {
				return [`${id}: invalid err.type or err.message`]
			}
			const type = typeof record.amount
			if (type !== 'string' && type !== 'number' && type !== 'bigint') return [`${id}: invalid amount`]
			return String(record.amount) === amount ? [] : [`${id}: log says ${record.amount}, ledger says ${amount}`]
		}),
	]
}

const describeOutcomes = (outcomes: LogRecord[]) => {
	const [settled, reverted, failed] = (['settled', 'reverted', 'failed'] as const).map((status) =>
		outcomes.filter((outcome) => outcome.status === status),
	) as [LogRecord[], LogRecord[], LogRecord[]]
	const totals = new Map<string, bigint>()
	for (const { asset = '', amount = 0 } of settled) totals.set(asset, (totals.get(asset) ?? 0n) + BigInt(amount))
	return `${outcomes.length} withdrawals: ${settled.length} settled, ${reverted.length} reverted, ${failed.length} failed
${[
	...[...totals].map(([asset, total]) => `  settled   ${asset.padEnd(7)}  ${total}`),
	...reverted.map(({ withdrawalId, reason }) => `  reverted  ${withdrawalId}  ${reason}`),
	...failed.map(({ withdrawalId, err }) => `  failed    ${withdrawalId}  ${err?.type}: ${err?.message}`),
].join('\n')}
RECONCILED: every logged amount equals its ledger amount
`
}

const main = () => {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: { recover: { type: 'boolean', default: false } },
	})
	const [path] = positionals
	if (!path) throw new Error('Usage: node reconcile.ts [--recover] <log file>')

	const records = readLog(path)
	const drift = findDrift(records)
	if (drift.length > 0 && !values.recover) {
		process.stderr.write(describeDrift(path, drift))
		return 1
	}
	if (drift.length > 0) process.stderr.write(`Recovered from the text of ${path}: ${drift.length} integers\n`)

	const outcomes = records.filter((record) => Object.hasOwn(record, 'status'))
	const mismatches = compareWithLedger(outcomes)
	if (mismatches.length > 0) {
		process.stderr.write(`LEDGER MISMATCH\n${mismatches.map((line) => `  ${line}\n`).join('')}`)
		return 1
	}
	process.stdout.write(describeOutcomes(outcomes))
	return 0
}

try {
	process.exitCode = main()
} catch (error) {
	process.stderr.write(`${error instanceof Error ? error.message : error}\n`)
	process.exitCode = 2
}
