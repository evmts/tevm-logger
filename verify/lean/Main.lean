import LoggerModel
import Lean
open LoggerModel

def probe (level : Fin 6) : Lean.Json :=
  let mask := (List.finRange 6).map fun s => decide (enabled level s)
  Lean.Json.mkObj [("level", Lean.toJson level.val), ("emit", Lean.toJson mask)]

def nextSeed (s : Nat) : Nat := (1664525 * s + 1013904223) % (2 ^ 32)

/-- The first updates force both inheritance and shadowing before random edits. -/
def treeTrace (seed : Nat) : IO Unit := do
  let mut state := seed
  let mut root : Fin 6 := 0
  let mut child : Option (Fin 6) := none
  let mut sibling : Option (Fin 6) := none
  let mut grandchild : Option (Fin 6) := none
  let schedule : Array Nat := #[0, 0, 1, 0, 3, 1, 2, 0]
  for step in [:16] do
    state := nextSeed state
    let target := schedule[step]?.getD (state / 2^30)
    state := nextSeed state
    let level : Fin 6 := ⟨state / 2^16 % 6, Nat.mod_lt _ (by decide)⟩
    match target with
    | 0 => root := level
    | 1 => child := some level
    | 2 => sibling := some level
    | _ => grandchild := some level
    let probes := [probe root, probe (resolve root [child]), probe (resolve root [sibling]),
      probe (resolve root [grandchild, child])]
    IO.println (Lean.Json.mkObj [
      ("seed", Lean.toJson seed), ("step", Lean.toJson step), ("target", Lean.toJson target),
      ("level", Lean.toJson level.val), ("probes", Lean.toJson probes)]).compress

def main (args : List String) : IO Unit := do
  let first ← match args with
    | [] => pure 1227
    | [s] => match s.toNat? with
      | some n => pure (n % (2 ^ 32))
      | none => throw (IO.userError "expected a natural seed")
    | _ => throw (IO.userError "usage: oracle [seed]")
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
  for i in [:128] do treeTrace (first + i)
