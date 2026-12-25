import { writeSync } from 'node:fs'

// A plausible incompatible release: same API, but text severities and renamed fields on the wire.
export const createLogger = ({ name, level }) => {
	const write = (severity) => (first, second) =>
		writeSync(1, `${JSON.stringify({ severity, component: name, message: second ?? String(first) })}\n`)
	const silent = () => {}
	const verbose = level === 'debug' || level === 'trace'
	const logger = {
		level,
		fatal: write('FATAL'),
		error: write('ERROR'),
		warn: write('WARN'),
		info: write('INFO'),
		debug: verbose ? write('DEBUG') : silent,
		trace: level === 'trace' ? write('TRACE') : silent,
	}
	logger.child = () => logger
	return logger
}
