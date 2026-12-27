import { bench, describe } from 'vitest'
import { createLogger } from '../src/index.js'

const options = { time: 200, warmupTime: 50, throws: true }
const errorLogger = createLogger({ name: 'bench', level: 'error' })
const fields = { method: 'eth_call', gas: 21000 }

describe('@tevm/logger', () => {
	bench(
		'construct a logger',
		() => {
			createLogger({ name: 'bench', level: 'info' })
		},
		options,
	)

	bench(
		'suppress trace, debug, and info calls',
		() => {
			errorLogger.trace('trace')
			errorLogger.debug(fields, 'executing call')
			errorLogger.info(fields, 'call complete')
		},
		options,
	)

	bench(
		'create a child with request bindings',
		() => {
			errorLogger.child({ requestId: 'abc' })
		},
		options,
	)
})

describe('request logging hot paths', () => {
	const request = errorLogger.child({ requestId: 'abc' })
	const dynamic = createLogger({ name: 'rpc', level: 'info' })
	const headers = { request: { route: '/rpc', tags: ['batch', 'eth_call'] } }
	const redact = ['headers.authorization', 'params.token']

	bench(
		'check level before constructing an expensive trace payload',
		() => {
			request.isLevelEnabled('trace')
		},
		options,
	)

	bench(
		'enable and disable debug logging at runtime',
		() => {
			dynamic.level = 'debug'
			dynamic.level = 'info'
		},
		options,
	)

	bench(
		'bind structured context beneath an existing request',
		() => {
			request.child(headers)
		},
		options,
	)

	bench(
		'construct a child with two nested redaction paths',
		() => {
			errorLogger.child({}, { redact })
		},
		options,
	)

	bench(
		'read request bindings for propagation',
		() => {
			request.bindings()
		},
		options,
	)

	bench(
		'suppress a formatted call with multiple arguments',
		() => {
			request.debug('executing %s with %d gas', fields.method, fields.gas)
		},
		options,
	)
})
