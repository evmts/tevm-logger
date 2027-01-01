# Sources

Read on 25 December 2026. Repository files are from `evmts/tevm-logger` at `4be8db0acb2bcf2727245029e59dc27d5bdbc93a`.

## State

| Claim | Source |
| --- | --- |
| Extracted from the Tevm monorepo, same package name | `README.md`, `site/src/pages/relationship-to-tevm.mdx` |
| 4 shipped source files | `SAFETY.md` inventory, checked with `scripts/check-safety-audit.py` |
| 25 versions, publish dates, Pino ranges, dist-tags | https://registry.npmjs.org/@tevm%2flogger |
| Five packages declare the dependency | Latest-tag manifests of `@tevm/node`, `common`, `blockchain`, `evm` and `state` on registry.npmjs.org |
| Downloads and dependent counts | https://registry.npmjs.org/-/v1/search, `downloads` and `dependents` fields, updated 23 to 24 December 2026 |
| `loggingLevel`, default `warn`, name `TevmClient` | `site/src/pages/guides/tevm-node.mdx` |
| 1.0.0 on main, Pino `^10.4.0` | `package.json`; the date is the commit time in the source archive |
| Release waits on npm trusted publishing | `README.md` (Releases), `.smithers/prompts/gardening.md` |

"Installed together" is our inference from similar totals. The weekly pace of 3,900 is 16,891 / 30 x 7.

The docs also list `@tevm/compiler` and `@tevm/mud` as dependents. The published `@tevm/compiler` 1.0.0-next.148 does not declare the logger, and `@tevm/mud` returned "Not found" from the registry, so neither is counted. The sixth dependent npm reports was not identified.

## Product

`evidence/app.mjs` makes the same calls as `test/logger.e2e.spec.ts`. It ran on Node 26.15.1 with `@tevm/logger` 1.0.0-next.148 and Pino 9.14.0. Records are in `data/product.json`; the error stack is cut to its first line there. On screen, `time`, `pid` and `hostname` are left out.

The site's quick start says an object passed second is interpolated into the message. With a message that has no placeholder, the run showed the object being dropped instead, and the video shows that result.

## Engineering

| Claim | Source |
| --- | --- |
| Code excerpts | `src/createLogger.js` lines 43 to 49, `test/logger.fuzz.spec.ts` lines 65 to 67 (MIT, Tevm contributors) |
| Function order and line numbers in Pino 10.4.0 | Live stack traces in `data/trace.json` |
| `noop` and `LOG` methods, prototype link, 36-pair matrix, 138 bytes | `data/trace.json`. The byte count varies with pid and hostname |
| Timing | `data/timing.json`: 100 batches of 2,000 calls after 5 warm-up batches, stdout stubbed, shared 4-core VM |
| Lean and Z3 models | Reported in the project's `README.md` and `SAFETY.md`; not rerun |

Pino is described and named but its code is not reproduced.

## Not available

- GitHub stars, forks and issue counts: the GitHub API refused this session.
- Download history: `api.npmjs.org` was blocked.
- Numbers of people or companies using the package: not published by npm.
