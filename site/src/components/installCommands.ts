export const MANAGERS = {
	npm: 'npm install @tevm/logger',
	pnpm: 'pnpm add @tevm/logger',
	yarn: 'yarn add @tevm/logger',
	bun: 'bun add @tevm/logger',
} as const

export const DEFAULT_MANAGER = 'pnpm' satisfies keyof typeof MANAGERS
