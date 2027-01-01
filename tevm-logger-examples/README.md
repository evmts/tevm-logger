# tevm-logger examples

Runnable examples for [`@tevm/logger`](https://logger.tevm.sh). They use synthetic data and run offline after installation.

## Setup

You need Node.js 22.24, 24.24 or 26.15.1, or a later release in one of those majors.

```sh
npm ci --ignore-scripts
npm test
```

`npm test` typechecks the example and runs the smoke check.

## Withdrawal reconciliation

A payout worker logs each withdrawal in base units (wei for ETH). A second program reads that log and checks it against the ledger.

The catch is that the logger writes a `BigInt` as a bare JSON number. This record is shortened:

```json
{"name":"withdrawal-worker","withdrawalId":"wd-7002","asset":"ETH","amount":3187204419902217731}
```

`JSON.parse` rounds that amount to `3187204419902217728`, which is 3 wei short. (Node displays the rounded number as `3187204419902217700`.) Round amounts such as 2 ETH come through unchanged, so tests that use round numbers miss the problem.

### Log exact amounts

[`logger.ts`](withdrawal-reconciliation/logger.ts) gives a child of the `createLogger` logger one serializer per integer field. Every logger derived from that child writes those fields as decimal strings, including fields bound with `child({ amount })`. The worker keeps passing `BigInt` values and doesn't need its own `pino` dependency.

```sh
cd withdrawal-reconciliation
node settle.ts > out/settle.ndjson
node reconcile.ts out/settle.ndjson
```

```text
7 withdrawals: 5 settled, 1 reverted, 1 failed
  settled   ETH      5235416357362502844
  settled   USDC     250000000
  settled   DAI      1042377918264400915329
  reverted  wd-7006  InsufficientLiquidity()
  failed    wd-7007  ReceiptTimeoutError: no receipt after 30000 ms
RECONCILED: every logged amount equals its ledger amount
```

[`expected/settle.ndjson`](withdrawal-reconciliation/expected/settle.ndjson) holds the log records without the values that change between runs: `time`, `pid`, `hostname` and the error stack.

The reconciler counts every record with a `status` field as an outcome. Omit that field on progress and summary records. Each withdrawal needs exactly one outcome, with a `status` of `settled`, `reverted` or `failed`.

For a revert, log a nonempty `reason`. For a failure, pass the caught error to `log.error({ status: 'failed', err }, 'withdrawal failed')`. Pino serializes the error under `err` so the report can show `err.type` and `err.message`. Missing or blank details cause `LEDGER MISMATCH` (exit 1), even with `--recover`.

### See it fail

`--raw-bigints` makes the worker use the plain `createLogger` logger:

```sh
node settle.ts --raw-bigints > out/raw.ndjson
node reconcile.ts out/raw.ndjson
```

The second command exits with status 1:

```text
INEXACT INTEGERS in out/raw.ndjson: 4
  line 2  wd-7002  amount
    in the log        3187204419902217731
    after JSON.parse  3187204419902217728  (-3)
  line 4  wd-7004  amount
    in the log        1042377918264400915329
    after JSON.parse  1042377918264400936960  (+21631)
  line 5  wd-7005  amount
    in the log        48211937460285113
    after JSON.parse  48211937460285112  (-1)
  line 7  wd-7007  amount
    in the log        640318277501946203
    after JSON.parse  640318277501946240  (+37)

The digits in the file are still correct unless another program has rewritten it.
  1. Recover this log:  node reconcile.ts --recover out/raw.ndjson
  2. Fix the writer:    log through createExactLogger() and list these fields in integerFields (logger.ts): amount
```

### Recover

The file still holds the right digits, because the damage happens when it is parsed. [`reconcile.ts`](withdrawal-reconciliation/reconcile.ts) reads the original text of each number through the third argument of the `JSON.parse` reviver and builds a `BigInt` from it:

```sh
node reconcile.ts --recover out/raw.ndjson
```

This prints the same report as the exact log and exits with status 0. It works only on the original file. If another JavaScript tool has already parsed and rewritten the log, the digits are gone and the command ends with `LEDGER MISMATCH`.

Amounts must be decimal strings matching the ledger or bare JSON integers. Both modes reject arrays, fractional notation and exponent notation, even when parsing would round the value to the ledger amount.

Then fix the writer so that the next log doesn't need recovery.

### Use this in your own code

- List every integer field you log in `integerFields`. The serializers match top-level keys only, so `{ transfer: { amount } }` is still written as a number. The reconciler reports that field as `transfer.amount` and tells you to move it up.
- Send only log records to stdout. A `console.log` in the worker puts a line in the file that isn't JSON, and the reconciler stops there with status 2.

## Versions

| Package | Version | Where it is pinned |
| --- | --- | --- |
| `@tevm/logger` | 1.0.0-rc.151 | `package.json` |
| `pino` | 10.4.0 | `package-lock.json`, through `@tevm/logger` |
| `typescript` | 6.0.3 | `package.json`, for typechecking only |
| `@types/node` | 26.6.12 | `package.json`, for typechecking only |

Run `npm test` after you change a version. If a future release writes `BigInt` values as strings, the smoke check fails because the raw log no longer drifts.
