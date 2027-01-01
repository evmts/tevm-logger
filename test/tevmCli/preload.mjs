/**
 * Loaded with `node --import` in front of the real `tevm` binary.
 *
 * 1. Redirects every `@tevm/logger` import to the package in TEVM_LOGGER_DIR, or leaves the installed one alone.
 * 2. Refuses non-loopback sockets, so a run that reaches for the network fails instead of passing by luck.
 * 3. Appends what it did to TEVM_LOGGER_REPORT, one JSON object per line, so the test can prove which logger ran.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { Socket } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const report = (entry) => appendFileSync(process.env.TEVM_LOGGER_REPORT, `${JSON.stringify(entry)}\n`)
const readPackage = (directory) => JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
const reported = new Set()

const packageDirectory = (file) => {
	let directory = dirname(file)
	while (!existsSync(join(directory, 'package.json'))) {
		const parent = dirname(directory)
		if (parent === directory) throw new Error(`No package.json found for ${file}`)
		directory = parent
	}
	return directory
}

registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier !== '@tevm/logger') return nextResolve(specifier, context)
		const replacement = process.env.TEVM_LOGGER_DIR
		let resolved
		if (replacement) {
			const condition = context.conditions.includes('require') ? 'require' : 'import'
			const entry = readPackage(replacement).exports['.'][condition].default
			resolved = { url: pathToFileURL(join(replacement, entry)).href, shortCircuit: true }
		} else {
			resolved = nextResolve(specifier, context)
		}
		if (!reported.has(resolved.url)) {
			reported.add(resolved.url)
			const directory = packageDirectory(fileURLToPath(resolved.url))
			report({ event: 'logger', directory, version: readPackage(directory).version })
		}
		return resolved
	},
})

const connect = Socket.prototype.connect
Socket.prototype.connect = function (...args) {
	// connect(options), connect(port, host) and connect(path), with net.connect's arguments in one array.
	const [target, second] = Array.isArray(args[0]) ? args[0] : args
	const options =
		typeof target === 'object' ? target : Number.isNaN(Number(target)) ? { path: target } : { host: second }
	const host = typeof options.host === 'string' ? options.host : 'localhost'
	if (!options.path && !['localhost', '127.0.0.1', '::1'].includes(host)) {
		report({ event: 'blocked', host })
		throw new Error(`Offline integration test blocked a connection to ${host}`)
	}
	return connect.apply(this, args)
}
