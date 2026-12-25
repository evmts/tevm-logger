import { createLogger, type Logger } from '@tevm/logger'

const decimal = (value: unknown) => (typeof value === 'bigint' ? value.toString() : value)

/** Fields the worker logs as BigInt. Serializers match top-level keys only, so keep these fields unnested. */
const integerFields = { amount: decimal, blockNumber: decimal, gasUsed: decimal }

/** Writes BigInt values as bare JSON numbers. */
export const createRawLogger = (): Logger => createLogger({ name: 'withdrawal-worker', level: 'info' })

/** Writes the integer fields as decimal strings. Children of this logger inherit the serializers. */
export const createExactLogger = (): Logger => createRawLogger().child({}, { serializers: integerFields })
