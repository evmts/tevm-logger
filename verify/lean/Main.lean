import LoggerModel
import Lean
open LoggerModel

def main : IO Unit := do
  for i in [:8192] do
    let threshold : Fin 6 := ⟨i / 6 % 6, Nat.mod_lt _ (by decide)⟩
    let severity : Fin 6 := ⟨i % 6, Nat.mod_lt _ (by decide)⟩
    let token := s!"token-{i}"
    let payload : Payload := ⟨token, i⟩
    let visible := if i / 36 % 2 == 0 then redact payload else payload
    let value := s!"{i}\n\"%s\\λ"
    IO.println (Lean.Json.mkObj [
      ("threshold", Lean.toJson threshold.val), ("severity", Lean.toJson severity.val),
      ("emit", Lean.toJson (decide (enabled threshold severity))), ("token", Lean.toJson visible.token),
      ("msg", Lean.toJson (message value))]).compress
