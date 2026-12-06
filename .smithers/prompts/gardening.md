# Daily Repository Gardening — `evmts/tevm-logger`

Act as the autonomous maintainer of `evmts/tevm-logger` (`@tevm/logger`, docs at `https://logger.tevm.sh`). Work end-to-end on a clean isolated `jj` checkout rooted at `main@origin`.

## Canonical Daily Gardening Checklist

1. **Remove Dead Code & Clean Up Loose Ends**
   - Audit `src/`, `test/`, `bench/`, and `site/` for unused exports, leftover artifacts (`.depcheckrc`, `.review-slices/`), and Biome schema/preset drift (`pnpm lint` via `biome check .`).
   - Keep `package.json` `files`, `exports`, `main`, `module`, and `types` verified by `pnpm lint:package` (`publint --strict && attw --pack`).

2. **Handle Unblocked Open Issues & PRs**
   - Triage open PRs and issues (`gh pr list`, `gh issue list`).
   - **HUMAN RELEASE GATE ON PR #1 (`changeset-release/main`):** Do **NOT** merge the 1.0.0 release PR until Will configures npm Trusted Publishing (2FA-gated on npmjs.com) linking `@tevm/logger` to `evmts/tevm-logger` + `release.yml`.

3. **Strictly Verify Docs, README & Vocs Site Links**
   - Verify `README.md`, `site/vocs.config.ts`, `site/src/components/TevmSites.tsx`, and `site/src/pages/*.mdx` stay accurate (`pnpm docs:build` passes, zero dead `https://utils.tevm.sh` links, root docs commands `pnpm docs:dev`/`pnpm docs:build`, homepage `https://logger.tevm.sh`).

4. **Add Useful Tests & Property Fuzz Coverage**
   - Maintain 100% coverage (`pnpm test:coverage`), property fuzz invariants (`pnpm test:fuzz` — child binding isolation from parent loggers), built-package E2E (`pnpm test:e2e`), and benchmarks (`pnpm bench`).

5. **Repo-Specific Gardening Tasks (`evmts/tevm-logger`)**
   - Verify `.github/workflows/release.yml` preserves clean npm 11 OIDC Trusted Publishing (`npm@^11.5.1`, `id-token: write`, NO `registry-url` in `setup-node`, NO empty `NPM_TOKEN`/`NODE_AUTH_TOKEN` overrides).
   - Keep `pino` and dev tooling (`vitest`, `tsup`, `biome`, `typedoc`) healthy and lockfile-reproducible.

6. **Flag Major Issues & Blockers Clearly**
   - Flag npm Trusted Publishing gate status on PR #1, any broken `*.tevm.sh` links, or upstream `pino`/Node 24 compatibility changes.

## Graduated Deterministic Smithers Cloud Workflows

The following recurring checks have already graduated into deterministic Smithers Cloud workflows in `.smithers/workflows/` (scheduled in `.smithers/factory.json`):

- **`gardening`** (`.smithers/workflows/gardening.ts`) — Daily at `40 7 * * *` (`America/Los_Angeles`) + manual trigger. Verifies prompt/manifest hygiene, Biome lint, typecheck, build, coverage/fuzz/E2E tests, and package export validation (`publint` + `attw`).
- **`deps-rebuild`** (`.smithers/workflows/deps-rebuild.ts`) — Daily at `10 4 * * *` (`America/Los_Angeles`) + manual trigger. Verifies dependency install, build, typecheck, unit/fuzz/E2E tests, OIDC release workflow hygiene, and docs hygiene (`no utils.tevm.sh` + `pnpm docs:build`).
