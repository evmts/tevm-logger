import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * Bounded, causally isolated history. Every async scope owns its own buffer, so a dump can never contain records that
 * belong to a concurrent request. Shared by both recorder implementations so that benchmarks compare capture only.
 *
 * @template T
 * @param {{
 *   render: (record: T, scope: { id: string, dropped: number }) => void,
 *   maxRecords?: number,
 *   maxBytes?: number,
 * }} options `maxRecords` and `maxBytes` bound each scope; the oldest records are evicted first.
 */
export const createScopes = ({ render, maxRecords = 2048, maxBytes = 4 * 1024 * 1024 }) => {
	/** @typedef {{ id: string, records: T[], sizes: number[], head: number, bytes: number, dropped: number, failed: boolean }} Scope */
	/** @type {AsyncLocalStorage<Scope>} */
	const storage = new AsyncLocalStorage()
	/** @type {Set<Scope>} */
	const open = new Set()
	/** @param {string} id @returns {Scope} */
	const create = (id) => ({ id, records: [], sizes: [], head: 0, bytes: 0, dropped: 0, failed: false })
	const stats = { recorded: 0, dropped: 0, dumped: 0, dumps: 0 }

	/** @param {Scope} scope */
	const dump = (scope) => {
		scope.failed = true
		if (scope.head === scope.records.length) return
		stats.dumps++
		for (let i = scope.head; i < scope.records.length; i++) {
			render(scope.records[i], scope)
			stats.dumped++
		}
		scope.records = []
		scope.sizes = []
		scope.head = 0
		scope.bytes = 0
	}

	return {
		stats,
		/** True only inside a scope, so logging outside scopes costs one lookup. */
		active: () => storage.getStore() !== undefined,
		/** @param {T} record @param {number} size approximate retained bytes */
		record: (record, size) => {
			const scope = storage.getStore()
			if (scope === undefined) return
			stats.recorded++
			if (scope.failed) {
				// The scope already failed: keep narrating live instead of buffering.
				render(record, scope)
				stats.dumped++
				return
			}
			scope.records.push(record)
			scope.sizes.push(size)
			scope.bytes += size
			while (
				scope.records.length - scope.head > maxRecords ||
				(scope.bytes > maxBytes && scope.head < scope.records.length)
			) {
				scope.bytes -= scope.sizes[scope.head]
				// Release the payload now; compact the array only occasionally so that eviction stays O(1) amortised.
				scope.records[scope.head++] = /** @type {any} */ (undefined)
				scope.dropped++
				stats.dropped++
				if (scope.head >= 1024) {
					scope.records = scope.records.slice(scope.head)
					scope.sizes = scope.sizes.slice(scope.head)
					scope.head = 0
				}
			}
		},
		/** Dumps the current scope, called when an error or fatal record is emitted inside it. */
		fail: () => {
			const scope = storage.getStore()
			if (scope !== undefined) dump(scope)
		},
		/** Dumps every scope still running. Intended for `uncaughtException` and `exit` handlers. */
		dumpOpen: () => {
			for (const scope of open) dump(scope)
		},
		/**
		 * Runs `fn` in its own history. The history is printed when `fn` throws or `isFailure` accepts its result, and is
		 * discarded otherwise.
		 *
		 * @template R
		 * @param {string} id
		 * @param {() => R | Promise<R>} fn
		 * @param {(result: R) => boolean} [isFailure]
		 * @returns {Promise<R>}
		 */
		scope: async (id, fn, isFailure) => {
			const scope = create(id)
			open.add(scope)
			try {
				const result = await storage.run(scope, fn)
				if (isFailure?.(result)) dump(scope)
				return result
			} catch (error) {
				dump(scope)
				throw error
			} finally {
				open.delete(scope)
			}
		},
	}
}
