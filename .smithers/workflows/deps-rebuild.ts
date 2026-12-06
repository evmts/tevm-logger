import { Flow } from '@smthrs/flow'
import { Node } from '@smthrs/plan'
import { CiJob } from '@smthrs/sandbox'
import { Schema } from 'effect'

const depsBuildTest = CiJob.make('deps-build-test', {
	steps: [
		{
			name: 'install-deps',
			run: 'pnpm install --frozen-lockfile',
			timeoutSeconds: 240,
		},
		{
			name: 'build-typecheck-test',
			run: 'pnpm lint && pnpm typecheck && pnpm build && pnpm test && pnpm test:fuzz && pnpm test:e2e && pnpm lint:package',
			timeoutSeconds: 300,
		},
	],
})

const oidcAndDocsHygiene = CiJob.make('oidc-and-docs-hygiene', {
	steps: [
		{
			name: 'verify-oidc-and-links',
			run: 'test -s .github/workflows/release.yml && grep -q "id-token: write" .github/workflows/release.yml && ! grep -q "registry-url:" .github/workflows/release.yml && ! grep -q "NPM_TOKEN" .github/workflows/release.yml && ! grep -rn "utils.tevm.sh" site/ README.md',
			timeoutSeconds: 60,
		},
		{
			name: 'build-docs-site',
			run: 'pnpm install --frozen-lockfile && pnpm docs:build',
			timeoutSeconds: 240,
		},
	],
})

export default Flow.make('deps-rebuild', {
	description: 'Daily dependency rebuild, OIDC release workflow guard, and docs build check for evmts/tevm-logger.',
	capabilities: ['sandbox:job'],
	modelInvocable: true,
	payload: {
		run: Schema.String,
		repo: Schema.String,
		sha: Schema.String,
		ref: Schema.String,
		event: Schema.String,
	},
	success: Schema.Struct({
		depsBuildTest: CiJob.Result,
		oidcAndDocsHygiene: CiJob.Result,
	}),
	body: (target) =>
		Node.all({
			depsBuildTest: depsBuildTest.call(target),
			oidcAndDocsHygiene: oidcAndDocsHygiene.call(target),
		}),
})
