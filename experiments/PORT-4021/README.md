# PORT-4021: a failed Tevm request that explains itself

Decision: **EXPERIMENT**. Keep pino. The per-request history is worth trying in Tevm; replacing eager serialization is not
yet justified by request latency.

## The unmet job

A developer's `tevmCall` reverts among many others and they need to know what Tevm did for that call. Tevm creates its
loggers at `warn`, so the original prints nothing. Setting `debug` prints every call, without saying which record
belongs to which call, and the failure has to be reproduced first.

With the recorder the application wraps a request in `recorder.scope(id, fn, isFailure)`. A successful request prints
nothing. A failed one prints its own debug history, tagged with the request id. Tevm itself is unmodified: the
measurements redirect `@tevm/logger` inside the published `tevm@1.0.0-next.149`.

## Decision rule

Written before the measured runs, after smoke runs of the harness.

- SWITCH the capture design only if it lowers median `tevmCall` latency by at least 5% against the best pino-only
  version (`pino-ring-exact`), at equal output fidelity.
- EXPERIMENT if every failing call is explained by its complete history, no record belongs to another call, integers are
  exact, and median `tevmCall` latency stays within 5% of today's `warn` default.
- STAY otherwise.

Outcome: SWITCH is not met, the candidate's median is 2% below `pino-ring-exact` (18.50 ms against 18.88 ms). EXPERIMENT
is met when 1 of 20 calls fails. The rule did not name a failure rate, and when every call fails no recorder stays within
5% and the candidate is the slowest at 12.9%.

## Designs compared

| Arm | Design |
| --- | --- |
| `original-warn`, `original-debug` | `src/createLogger.js`, at Tevm's default level and at `debug` |
| `pino-ring`, `pino-ring-exact` | Best version on pino's public API: serialize at `debug`, keep finished lines in memory. `exact` preserves integers and bytes |
| `candidate` | Copy the arguments, serialize through pino only if the request fails |

## Results

Node 26.15.1, pino 10.4.0, 4 shared vCPUs, under the shared benchmark lock.

| 200 concurrent calls, 10 fail | original-warn | original-debug | pino-ring-exact | candidate |
| --- | --- | --- | --- | --- |
| Lines printed | 0 | 15,835 | 640 | 640 |
| Failing calls with a complete history | 0/10 | 0/10 | 10/10 | 10/10 |
| Records from another call | n/a | not separable | 0 | 0 |

"Complete" is checked on serial calls: the replayed steps equal those the original prints at `debug`.

| Median over 5 fresh processes | original-warn | original-debug | pino-ring | pino-ring-exact | candidate |
| --- | --- | --- | --- | --- | --- |
| `tevmCall` p50, 1 of 20 fails | 18.56 ms | 20.18 ms | 19.44 ms | 18.88 ms | 18.50 ms |
| Paired change from `warn` [range] | | 7.4% [4.7, 24.3] | 5.8% [-0.9, 8.3] | 3.6% [-1.0, 5.1] | -1.7% [-2.9, 7.4] |
| `tevmCall` p50, all fail | 19.12 ms | 20.71 ms | 20.20 ms | 20.16 ms | 21.57 ms |
| Paired change from `warn` [range] | | 6.8% [5.9, 14.6] | 7.0% [0.9, 10.9] | 5.8% [-4.8, 10.1] | 12.9% [3.0, 19.8] |

The ranges overlap, so these runs do not rank the recorders by request latency.

| One suppressed debug call, median | original-warn | pino-ring | pino-ring-exact | candidate |
| --- | --- | --- | --- | --- |
| Bare message | 16 ns | 592 ns | 779 ns | 165 ns |
| Account with bigints | 17 ns | 10,795 ns | 2,780 ns | 385 ns |
| 24 KiB of bytecode as hex | 19 ns | 27,691 ns | 28,782 ns | 300 ns |

This excludes the serialization that the candidate still has to do when a request fails. A Tevm call logs about 64
records and takes about 19 ms, which is why the difference disappears in request latency.

## Other findings about the original

- Bigints are printed as JSON numbers. `1000000000000000000001` does not survive `JSON.parse`; 10 of 352 balances in the
  Tevm run were read back wrong. The child logger guide shows them as strings.
- With stdout redirected to a file, records of different loggers were out of time order (8 inversions in 1,015 records),
  because each logger has its own destination. Both recorders share one destination.
- `pino-ring` reports `logger.level` as `debug` and ignores the documented `logger.level = 'debug'`. The candidate
  keeps both.

## Limits

- Node only. `AsyncLocalStorage` is not available in browsers, where Tevm also runs.
- The application must wrap requests in a scope. Tevm does not do it.
- History is lost on SIGKILL. `process.exit` and uncaught exceptions keep it if `dumpOpen` is attached to `exit`.
- A replayed top-level byte array is printed as `value: "0x..."`, where the original prints one field per byte.
- Payloads are cut at 6 levels, 2,000 objects or 4,096 bytes per array, with a visible marker. A scope keeps the last
  2,048 records or about 4 MiB.
- The workload is a tiny contract without a fork, so it does not measure forked or long executions.
- Overriding `process.stdout.write` does not capture recorder output, as it does with the original.

## Reproduce

From the repository root, on Node 26 and after `pnpm install`:

```sh
npm install --prefix experiments/PORT-4021/tevm-env --ignore-scripts --legacy-peer-deps
pnpm exec vitest run --root experiments/PORT-4021
node --expose-gc experiments/PORT-4021/capture-bench.js
TEVM_ENV=$PWD/experiments/PORT-4021/tevm-env node experiments/PORT-4021/compare.js 5
```

The manifest in `tevm-env` pins every `@tevm/*` and `@ethereumjs/*` package. Without the pins, the caret ranges of
`tevm@1.0.0-next.149` and `1.0.0-rc.153` resolved to combinations that failed to import on 2026-12-25.

Demo, which prints only the history of the one failing call:

```sh
cd experiments/PORT-4021
ARM=candidate TEVM_ENV=$PWD/tevm-env CALLS=10 FAIL_EVERY=10 WARMUP=0 node --import ./tevm-hook.js tevm-workload.js
```
