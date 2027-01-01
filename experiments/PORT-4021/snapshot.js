/** Limits for a single record. Everything cut is replaced by a visible marker, never dropped silently. */
export const limits = { depth: 6, nodes: 2000, bytes: 4096 }

let nodes = 0
let size = 0
/** @type {object[]} */
const ancestors = []

/**
 * Copies a value so that later mutation by the caller cannot rewrite history. Strings and bigints are immutable and are
 * kept by reference, which is what makes this cheaper than serializing.
 *
 * @param {unknown} value
 * @param {number} depth
 * @returns {unknown}
 */
const copy = (value, depth) => {
	if (typeof value === 'string') {
		size += value.length
		return value
	}
	if (typeof value !== 'object' || value === null) {
		size += 8
		return typeof value === 'function' || typeof value === 'symbol' ? undefined : value
	}
	if (++nodes > limits.nodes || depth > limits.depth) return '[truncated]'
	if (value instanceof Uint8Array) {
		size += Math.min(value.length, limits.bytes)
		return value.length > limits.bytes
			? { bytes: Uint8Array.prototype.slice.call(value, 0, limits.bytes), truncatedFrom: value.length }
			: Uint8Array.prototype.slice.call(value)
	}
	// Errors are serialized by pino itself so that type, message, stack and cause keep their usual shape.
	if (value instanceof Error) {
		size += 512
		return value
	}
	if (ancestors.includes(value)) return '[Circular]'
	const toJSON = /** @type {{ toJSON?: unknown }} */ (value).toJSON
	if (typeof toJSON === 'function') {
		const json = toJSON.call(value, '')
		if (json !== value) return copy(json, depth + 1)
	}
	ancestors.push(value)
	try {
		if (Array.isArray(value) || value instanceof Set || value instanceof Map) {
			const out = []
			for (const item of value) {
				if (nodes > limits.nodes || out.length >= limits.nodes) {
					out.push('[truncated]')
					break
				}
				out.push(copy(item, depth + 1))
			}
			return out
		}
		/** @type {Record<string, unknown>} */
		const out = {}
		for (const key of Object.keys(value)) {
			size += 8
			// defineProperty keeps a payload key called __proto__ as data.
			if (key === '__proto__')
				Object.defineProperty(out, key, { value: copy(/** @type {any} */ (value)[key], depth + 1), enumerable: true })
			else out[key] = copy(/** @type {any} */ (value)[key], depth + 1)
		}
		return out
	} finally {
		ancestors.pop()
	}
}

/**
 * @param {unknown[]} args the arguments of one log call
 * @returns {{ args: unknown[], size: number }}
 */
export const snapshot = (args) => {
	nodes = 0
	size = 64
	ancestors.length = 0
	const out = new Array(args.length)
	for (let i = 0; i < args.length; i++) {
		try {
			out[i] = copy(args[i], 0)
		} catch (error) {
			// A throwing getter must not turn a suppressed log call into an application failure.
			out[i] = { captureFailed: String(error) }
		}
	}
	return { args: out, size }
}

/**
 * Makes a snapshot JSON safe without losing information: bigints become decimal strings and bytes become hex.
 *
 * @param {unknown} value
 * @returns {unknown}
 */
export const exact = (value) => {
	if (typeof value === 'bigint') return value.toString()
	if (typeof value !== 'object' || value === null || value instanceof Error) return value
	if (value instanceof Uint8Array)
		return `0x${Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('hex')}`
	if (Array.isArray(value)) return value.map(exact)
	return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, exact(item)]))
}

/**
 * The first argument of a log call must stay an object, otherwise pino would print it instead of the message. Tevm logs
 * bare block hashes this way: `logger.debug(block.hash(), 'Saved new block')`.
 *
 * @param {object} value a snapshot of the first argument
 * @returns {object}
 */
export const exactFields = (value) => {
	const fields = exact(value)
	return typeof fields === 'object' && fields !== null ? fields : { value: fields }
}
