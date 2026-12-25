// Redirects `@tevm/logger` inside an unmodified, installed `tevm` to the arm under test.
import { registerHooks } from 'node:module'

const url = new URL('./arms.js', import.meta.url).href
registerHooks({
	resolve: (specifier, context, next) =>
		specifier === '@tevm/logger' ? { url, shortCircuit: true } : next(specifier, context),
})
