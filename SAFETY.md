# Logger safety audit

The inventory covers the shipped source. Pino implements serialization. Lean and SMT model selected observable contracts and the differential runner checks those contracts against the built package. Free-form messages and unselected fields may contain sensitive data.

| File | SHA-256 | Evidence and boundary |
| --- | --- | --- |
| `src/index.ts` | `58da4077941cb4900a0706450ce796305f74239e9991f4835ea6a305e8da492b` | [ARG] Public exports only. Review new exports for runtime boundaries. |
| `src/LogOptions.ts` | `9e8a2724aa631f9eb997520baf04d14c569851a805b97c59405955574674ab64` | [FV] Six severity names define the model domain. Options contain the name and initial threshold. |
| `src/Logger.ts` | `a8c0dabf870234985b59af82defc3ed7a1377088cc63c346cf81ed23cf5922ab` | [ARG] The returned Pino type exposes child bindings, mutable thresholds and serializers. Callers control these capabilities. |
| `src/createLogger.js` | `3d15ec19d06258cb9a5c98b5cb00ef57267dce6f0a604826e7ee4d2670ace801` | [FUZZ] [TEST] Rejects missing thresholds, creates one Pino instance at the requested level and binds the component name for both Node and browser records. Pino owns stdout, formatting and binding state. Redaction requires explicit configuration on a child. The differential checks input and parent preservation. |

## Evidence

- `verify/lean/LoggerModel.lean` and `verify/smt/proofs/` specify threshold monotonicity, single-path censorship and fixed-prefix string formatting.
- `verify/differential.mjs` compares the oracle with records emitted by the built Node ESM export. `test/logger.fuzz.spec.ts` exercises arbitrary JSON siblings and child threshold changes. `test/logger.e2e.spec.ts` checks the ESM and CommonJS entry points.
- `scripts/check-safety-audit.py` compares the inventory with shipped files under `src/` and checks each digest. `verify/smt/run_smt_suite.py --check` checks the constructor, level declaration and dependency lockfile against the model pins. Updating a digest requires reviewing the associated contract.
