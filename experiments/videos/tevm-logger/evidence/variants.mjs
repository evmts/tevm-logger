// Two follow-ups shown in the product video: argument order and a runtime level change.
import { createLogger } from '@tevm/logger'

const logger = createLogger({ name: 'rpc', level: 'info' })
logger.info({ port: 8545 }, 'listening')
logger.info('listening', { port: 8545 })
const child = logger.child({ requestId: 'abc' })
child.level = 'debug'
child.debug('now visible')
logger.debug('parent still hidden')
