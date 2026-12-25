import { createLogger as original } from '../../src/createLogger.js'
import { createRecorder } from './candidate.js'
import { createPinoRing } from './pino-ring.js'

/** Without a recorder there is nothing to scope: run the request as it is. */
const plain = (/** @type {typeof original} */ createLogger) => ({
	createLogger,
	scope: async (/** @type {string} */ _id, /** @type {() => any} */ fn) => fn(),
	stats: { recorded: 0, dropped: 0, dumped: 0, dumps: 0 },
	dumpOpen: () => {},
})

/** @type {Record<string, () => any>} */
export const arms = {
	'original-warn': () => plain(original),
	'original-debug': () => plain(({ name }) => original({ name, level: 'debug' })),
	'pino-ring': () => createPinoRing(),
	'pino-ring-exact': () => createPinoRing({ exactValues: true }),
	candidate: () => createRecorder(),
}

const arm = process.env['ARM'] ?? 'original-warn'
if (!(arm in arms)) throw new Error(`Unknown ARM ${arm}. Use one of ${Object.keys(arms).join(', ')}`)
/** The arm selected for this process, shared by the workload and by every Tevm package. */
export const recorder = arms[arm]()
export const createLogger = recorder.createLogger
