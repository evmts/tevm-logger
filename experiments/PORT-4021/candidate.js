import { pino } from 'pino'
import { createScopes } from './scopes.js'
import { exact, exactFields, snapshot } from './snapshot.js'

const { timeSym } = /** @type {any} */ (pino).symbols

/**
 * A flight recorder behind the existing `createLogger` contract. Records at or above `level` are written by an untouched
 * pino. Records below it, which are lost today, are captured in memory per request and printed only if that request fails.
 *
 * @param {{ capture?: 'debug' | 'trace', maxRecords?: number, maxBytes?: number }} [options]
 */
export const createRecorder = ({ capture = 'debug', ...bounds } = {}) => {
	const floor = pino.levels.values[capture]
	/** @type {WeakMap<object, any>} */
	const twins = new WeakMap()
	let replayTime = 0
	/** One synchronous destination for all loggers, so that records of different components cannot overtake each other. */
	const stdout = pino.destination({ fd: 1, sync: true })

	/** A twin shares bindings, redaction, serializers and destination but accepts every level and replays original times. */
	const twinOf = (/** @type {any} */ logger) => {
		let twin = twins.get(logger)
		if (twin === undefined) {
			twin = Object.create(logger)
			twin[timeSym] = () => `,"time":${replayTime}`
			twins.set(logger, twin)
			twin.level = 'trace'
		}
		return twin
	}

	const scopes = createScopes({
		...bounds,
		/** @param {{ logger: any, level: string, time: number, args: unknown[] }} record */
		render: ({ logger, level, time, args }, scope) => {
			const [first, ...rest] = args.map((arg, i) =>
				i === 0 && typeof arg === 'object' && arg !== null ? exactFields(arg) : exact(arg),
			)
			const history = { scope: scope.id, replayed: true, ...(scope.dropped > 0 ? { dropped: scope.dropped } : {}) }
			replayTime = time
			const twin = twinOf(logger)
			if (typeof first === 'object' && first !== null) {
				const fields = first instanceof Error ? { err: first } : Array.isArray(first) ? { ...first } : first
				if (first instanceof Error && rest.length === 0) rest.push(first.message)
				twin[level]({ ...fields, ...history }, ...rest)
			} else if (first === null || first === undefined) twin[level](history, ...rest)
			else twin[level](history, first, ...rest)
		},
	})

	const instrument = (/** @type {any} */ logger) => {
		const threshold = logger.levelVal
		for (const [level, value] of Object.entries(pino.levels.values)) {
			if (value >= floor && value < threshold) {
				// Children inherit this method through the prototype chain, so `this` is the logger that was called.
				logger[level] = function (/** @type {unknown[]} */ ...args) {
					if (!scopes.active()) return
					const taken = snapshot(args)
					scopes.record({ logger: this, level, time: Date.now(), args: taken.args }, taken.size)
				}
			} else if (value >= pino.levels.values['error'] && value >= threshold) {
				const emit = logger[level]
				logger[level] = function (/** @type {unknown[]} */ ...args) {
					scopes.fail()
					emit.apply(this, args)
				}
			}
		}
	}

	return {
		scope: scopes.scope,
		dumpOpen: scopes.dumpOpen,
		stats: scopes.stats,
		/** @param {import('../../src/LogOptions.js').LogOptions} options @param {import('pino').DestinationStream} [destination] */
		createLogger: ({ name, level }, destination = stdout) => {
			const logger = pino({ name, level }, destination)
			instrument(logger)
			logger.on('level-change', (_level, _value, _previous, _previousValue, instance) => {
				if (instance !== undefined && !Object.hasOwn(instance, timeSym)) instrument(instance)
				else if (instance === logger) instrument(logger)
			})
			return /** @type {import('../../src/Logger.js').Logger} */ (/** @type {unknown} */ (logger))
		},
	}
}
