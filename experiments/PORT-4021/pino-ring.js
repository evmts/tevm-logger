import { pino } from 'pino'
import { createScopes } from './scopes.js'
import { exactFields, snapshot } from './snapshot.js'

/**
 * The strongest version of the same feature on pino's public API: run pino at `debug`, let it serialize eagerly, and keep
 * the finished lines in memory until the request fails.
 *
 * @param {{ exactValues?: boolean, maxRecords?: number, maxBytes?: number }} [options] `exactValues` adds a
 * `formatters.log` hook so bigints and bytes survive, matching the candidate's output fidelity.
 */
export const createPinoRing = ({ exactValues = false, ...bounds } = {}) => {
	const stdout = pino.destination({ fd: 1, sync: true })
	const scopes = createScopes({
		...bounds,
		/** @param {{ line: string, out: import('pino').DestinationStream }} record */
		render: ({ line, out }, scope) => {
			const dropped = scope.dropped > 0 ? `,"dropped":${scope.dropped}` : ''
			out.write(`${line.slice(0, -2)},"scope":${JSON.stringify(scope.id)},"replayed":true${dropped}}\n`)
		},
	})
	return {
		scope: scopes.scope,
		dumpOpen: scopes.dumpOpen,
		stats: scopes.stats,
		/** @param {import('../../src/LogOptions.js').LogOptions} options @param {import('pino').DestinationStream} [destination] */
		createLogger: ({ name, level }, destination) => {
			const out = destination ?? stdout
			const threshold = pino.levels.values[level]
			const sink = {
				[Symbol.for('pino.metadata')]: true,
				lastLevel: 0,
				/** @param {string} line */
				write(line) {
					if (this.lastLevel < threshold) return scopes.record({ line, out }, line.length)
					if (this.lastLevel >= 50) scopes.fail()
					out.write(line)
				},
			}
			const formatters = exactValues
				? {
						log: (/** @type {object} */ o) =>
							/** @type {any} */ (exactFields(/** @type {any} */ (snapshot([o]).args[0]))),
					}
				: {}
			return pino({ name, level: threshold > 20 ? 'debug' : level, formatters }, sink)
		},
	}
}
