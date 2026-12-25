// Product-video example. Same calls as upstream test/logger.e2e.spec.ts.
import { createLogger } from '@tevm/logger'

const logger = createLogger({ name: 'rpc', level: 'info' })
const child = logger.child({ requestId: 'abc' })

child.debug('filtered')
child.info({ method: 'eth_call' }, 'handling %s', 'request')
child.error({ err: new TypeError('invalid request') }, 'request failed')
logger.info('ready')
