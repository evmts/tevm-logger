# @tevm/logger

[![CI](https://github.com/evmts/tevm-logger/actions/workflows/ci.yml/badge.svg)](https://github.com/evmts/tevm-logger/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@tevm/logger.svg)](https://www.npmjs.com/package/@tevm/logger)

Structured logging for [TEVM](https://tevm.sh) applications. This package wraps [pino](https://getpino.io)
and can be used independently of the TEVM runtime.

This repository was extracted from the
[TEVM repository](https://github.com/evmts/tevm) with its package history preserved. It is versioned and released
independently, while the umbrella TEVM documentation remains at [tevm.sh](https://tevm.sh).

## Installation

```sh
pnpm add @tevm/logger
```

The package supports both ESM and CommonJS.

## Usage

```ts
import { createLogger } from '@tevm/logger'

const logger = createLogger({
	name: 'my-tevm-app',
	level: 'info',
})

logger.info('TEVM is ready')
```

The browser console and Node.js stdout both include `name` on records from this logger and its children.
Always supply `level`. If your browser app relied on the previous default, pass `level: 'info'` explicitly.

The available levels are `fatal`, `error`, `warn`, `info`, `debug`, and `trace`.

### Tevm Node compatibility

In Tevm 1.0 prereleases such as `1.0.0-rc.153`, set `loggingLevel` and reuse `node.logger`.
In the Tevm 2.x source, `createTevmNode` returns a `ZevmEngine` without either API. Create a logger
in your application and [observe request events](https://logger.tevm.sh/guides/tevm-node) to record
allowlisted method names without parameters or results.

### Redacting fields

`createLogger` reads only `name` and `level`. TypeScript rejects a `redact` option there, and plain JavaScript ignores
it. In Node.js, configure redaction on a child logger. In a browser, remove sensitive fields before logging them.
The browser logger ignores child redaction options.

```ts
import { createLogger } from '@tevm/logger'

const logger = createLogger({ name: 'rpc-proxy', level: 'info' }).child({}, { redact: ['headers.authorization'] })

logger.info({ method: 'eth_call', headers: { authorization: 'example-token' } }, 'request received')
// {"level":30,...,"name":"rpc-proxy","method":"eth_call","headers":{"authorization":"[Redacted]"},"msg":"request received"}
```

Use this child or its descendants for every request. The parent logger still prints the original fields.
Redaction only covers the listed field paths. Keep sensitive values out of the message string.
See the [production guide](https://logger.tevm.sh/guides/production) for handling shutdown signals
and writing a fixed crash reason synchronously to stderr.

### Logging large integers

The [BigInt example](https://github.com/evmts/tevm-logger/tree/main/tevm-logger-examples) shows how child serializers
preserve integer values when another JavaScript program parses your logs. It runs offline with synthetic data.

## Development

For development, use Node.js 26.15.1 from `.nvmrc` and pnpm 12.30.1 from `package.json`. The package supports Node.js `^24.24.0 || ^26.15.1`.

```sh
pnpm install
pnpm lint
pnpm typecheck
pnpm build
pnpm test:coverage
pnpm test:fuzz
pnpm test:e2e
pnpm bench
```

The end-to-end suite uses the built ESM and CommonJS entry points. Benchmarks report throughput for
construction, filtering, and child bindings without enforcing machine-dependent thresholds.

`pnpm test:tevm-cli` runs the real `tevm serve` binary against both its locked logger and this checkout, offline. It
needs both packages built and a [tevm-cli](https://github.com/evmts/tevm-cli) checkout. Without `TEVM_CLI_DIR`, the
binary tests are skipped. The parser tests still check that a structured log with its own `ok` field cannot
trigger an RPC request before the complete `serve` response arrives.

```sh
pnpm build
TEVM_CLI_DIR=../tevm-cli/packages/tevm-cli pnpm test:tevm-cli
```

Package API documentation lives at [logger.tevm.sh](https://logger.tevm.sh). The site source is in
[`site/`](https://github.com/evmts/tevm-logger/tree/main/site) (built with [vocs](https://vocs.dev)):

```sh
pnpm docs:dev     # local dev server
pnpm docs:build   # production build (also checks for dead links)
```

The Docs workflow validates matching changes and uploads the built site artifact. Vercel's Git integration deploys
`main` to [logger.tevm.sh](https://logger.tevm.sh) and posts preview deployments on pull requests.

## Replay logger inheritance checks

After `pnpm build`, run the same Lean oracle and Node comparison as the differential workflow.

```sh
(cd verify/lean && lake build)
verify/lean/.lake/build/bin/oracle 1227 | node verify/differential.mjs
```

Lean proves that an unset path follows the current root and that the nearest override masks
older settings at any depth. Alongside 8,192 static checks, the oracle generates 128 trees
starting at seed 1227 by default. Each trace starts with a root, two children and one
grandchild. After initialization and each of 15 edits, the runner compares all four
reported thresholds and probes all six severities against Lean's emission decisions.
That gives 49,152 probes. The existing `pnpm test:fuzz` suite separately varies tree shape.

To replay a failing trace first, replace 1227 with the reported seed. The node indices
are root (0), child (1), sibling (2) and grandchild of the root through child 1 (3).

## Verification and safety

Cloudflare runs the checks below against the built Node package. The formal models cover the six standard thresholds, a child logger censoring one nested token field, and string substitution in `rpc %s`. The differential runner checks these contracts against the resolved Pino implementation.

| Gate | Observed result |
| --- | --- |
| Unit and package tests | 11 unit tests passed with 100% line coverage of `createLogger.js`. Both ESM and CommonJS stdout tests passed. |
| Property tests | 4 properties passed, including nested redaction with independently changing child and parent thresholds. |
| Lean and differential oracle | Lean 4.35.0 built the oracle. All 8,192 generated records or suppression decisions matched. |
| SMT and drift | Z3 found a witness and excluded a counterexample for each of 3 models. All 3 source pins matched and a mutation was rejected. |
| Safety audit | All 4 shipped source files matched the reviewed inventory in [SAFETY.md](./SAFETY.md). |
| Benchmarks | All 3 Vitest workloads ran. The 2 interleaved workloads passed record parity against direct Pino, comparing timestamp types and all other field values. |

In Cloudflare run `287b47ea9ed825ea73823689` on Node 24.23.0, median time per operation including JSON capture was 22,811.32 ns with a fresh logger and 1,027.60 ns with a reused logger. Each operation issues a suppressed debug call and an emitted info call. Run `node bench/parity.mjs` after building for median, p95, p99 and IQR across batches.

## Releases

User-facing changes should include a Changeset:

```sh
pnpm changeset
```

Merges to `main` update a release pull request. Merging that release pull request publishes the package to npm through
GitHub Actions with provenance once npm trusted publishing is configured for `evmts/tevm-logger` and `release.yml`.

## License

[MIT](./LICENSE)

## Tested behavior

At `info`, messages at `debug` and `trace` are filtered out. Child loggers inherit the level and can add their own fields. The [logger tests](src/createLogger.spec.ts) check the records written to stdout. The [process test](src/process.spec.ts) checks that Unicode records stay in order when output is slow.

Run the linked tests from the repository root after installing dependencies.

```sh
./node_modules/.bin/vitest run --maxWorkers=1 src/createLogger.spec.ts src/process.spec.ts
```

If you change a linked test, update this page in the same change. [How Smithers checks the links](https://github.com/smithersai/action/blob/2c1ef951d3fdb397325333f7c3a26429e5a315af/docs/impact.md)
