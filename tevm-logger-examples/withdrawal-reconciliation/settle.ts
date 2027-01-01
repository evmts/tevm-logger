// Settles the synthetic withdrawals in ledger.json and logs the outcomes to stdout.
import { parseArgs } from 'node:util'
import ledger from './ledger.json' with { type: 'json' }
import { createExactLogger, createRawLogger } from './logger.ts'
import receipts from './receipts.json' with { type: 'json' }

type Receipt = { status: string; blockNumber: string; gasUsed: string; reason?: string }

class ReceiptTimeoutError extends Error {
	override name = 'ReceiptTimeoutError'
}

/** Stands in for the chain client. A withdrawal with no recorded receipt times out. */
const waitForReceipt = async (id: string): Promise<Receipt> => {
	const receipt = (receipts as Record<string, Receipt>)[id]
	if (!receipt) throw new ReceiptTimeoutError('no receipt after 30000 ms')
	return receipt
}

const { values } = parseArgs({ options: { 'raw-bigints': { type: 'boolean', default: false } } })
const logger = values['raw-bigints'] ? createRawLogger() : createExactLogger()

for (const { id, asset, amount } of ledger) {
	const log = logger.child({ withdrawalId: id, asset, amount: BigInt(amount) })
	try {
		const { status, reason, ...receipt } = await waitForReceipt(id)
		const fields = { status, blockNumber: BigInt(receipt.blockNumber), gasUsed: BigInt(receipt.gasUsed) }
		if (status === 'settled') log.info(fields, 'withdrawal settled')
		else log.warn({ ...fields, reason }, 'withdrawal reverted')
	} catch (err) {
		// Pino serializes Error objects under `err`, including the type and message used in the report.
		log.error({ status: 'failed', err }, 'withdrawal failed')
	}
}

logger.info({ withdrawals: ledger.length }, 'settlement run finished')
