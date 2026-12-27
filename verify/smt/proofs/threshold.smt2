(set-logic QF_LIA)
(declare-const low Int)
(declare-const high Int)
(declare-const event Int)
(declare-const louder Int)
; Trace through fatal map to Pino levels 10 through 60.
(define-fun level ((rank Int)) Int (* 10 (+ rank 1)))
(define-fun enabled ((threshold Int) (severity Int)) Bool
  (>= (level severity) (level threshold)))
(assert (<= 0 low high 5))
(assert (<= 0 event louder 5))

; Witness a threshold that actually drops a record, including the equality boundary.
(push 1)
(assert (= event low))
(assert (enabled low event))
(assert (not (enabled high event)))
(check-sat)
(pop 1)

; Search the full domain for a disagreement with the rank model or a violation
; of enabled_monotone: lowering the threshold and raising severity preserve emission.
(assert (or (distinct (enabled high event) (<= high event))
            (and (enabled high event) (not (enabled low louder)))))
(check-sat)
