import Std

namespace LoggerModel

def enabled (threshold severity : Fin 6) : Prop := threshold.val ≤ severity.val
instance (t s : Fin 6) : Decidable (enabled t s) := inferInstanceAs (Decidable (t.val ≤ s.val))

theorem raising_threshold (a b s : Fin 6) (h : a.val ≤ b.val) (emit : enabled b s) :
    enabled a s := Nat.le_trans h emit

/-- Lowering the threshold and raising severity cannot suppress an emitted record. -/
theorem enabled_monotone (t₁ t₂ s₁ s₂ : Fin 6)
    (hThreshold : t₂.val ≤ t₁.val) (hSeverity : s₁.val ≤ s₂.val)
    (emit : enabled t₁ s₁) : enabled t₂ s₂ :=
  Nat.le_trans (raising_threshold t₂ t₁ s₁ hThreshold emit) hSeverity

/-- The path lists local settings from the queried node up toward the root. -/
def resolve (root : Fin 6) : List (Option (Fin 6)) → Fin 6
  | [] => root
  | none :: ancestors => resolve root ancestors
  | some level :: _ => level

/-- With no local settings, every generation follows the current root. -/
theorem inherit_root (root : Fin 6) (depth : Nat) :
    resolve root (List.replicate depth none) = root := by
  induction depth with
  | zero => rfl
  | succ _ ih => simpa [List.replicate_succ, resolve] using ih

/-- The nearest override masks all older settings, even when they change. -/
theorem nearest_override (root level : Fin 6) (depth : Nat) (older : List (Option (Fin 6))) :
    resolve root (List.replicate depth none ++ some level :: older) = level := by
  induction depth with
  | zero => rfl
  | succ _ ih => simpa [List.replicate_succ, resolve] using ih

structure Payload where
  token : String
  requestId : Nat
  deriving DecidableEq

def redact (p : Payload) : Payload := { p with token := "[Redacted]" }

theorem secret_independent (a b : Payload) (h : a.requestId = b.requestId) :
    redact a = redact b := by cases a; cases b; simp_all [redact]

def message (value : String) := "rpc " ++ value

theorem message_injective (a b : String) (h : message a = message b) : a = b := by
  simpa [message] using h

theorem threshold_behavior_injective (a b : Fin 6)
    (h : ∀ s, enabled a s ↔ enabled b s) : a = b := by
  apply Fin.ext
  exact Nat.le_antisymm ((h b).mpr (Nat.le_refl b.val))
    ((h a).mp (Nat.le_refl a.val))

/-- The severities lost in a threshold increase are exactly the half-open interval. -/
theorem suppression_window (a b s : Fin 6) :
    (enabled a s ∧ ¬ enabled b s) ↔ (a.val ≤ s.val ∧ s.val < b.val) := by
  unfold enabled
  omega

/-- Two independent filters in series act as the stricter of the thresholds. -/
theorem consecutive_filters (a b s : Fin 6) :
    (enabled a s ∧ enabled b s) ↔ max a.val b.val ≤ s.val := by
  unfold enabled
  omega

/-- The six-level model never suppresses fatal records. -/
theorem fatal_survives (t : Fin 6) : enabled t 5 :=
  Nat.le_of_lt_succ t.isLt

theorem redact_idempotent (p : Payload) : redact (redact p) = redact p := rfl

/-- Redaction collapses exactly the requests sharing an identifier. -/
theorem redacted_equality (a b : Payload) :
    redact a = redact b ↔ a.requestId = b.requestId :=
  ⟨fun h => by simpa only [redact] using congrArg Payload.requestId h, secret_independent a b⟩

/-- A visible record contains both the redacted fields and the formatted message.
    The caller must keep the message argument independent of the token. -/
def visible (t s : Fin 6) (p : Payload) (arg : String) : Option (Payload × String) :=
  if enabled t s then some (redact p, message arg) else none

theorem visible_secret_independent (t s : Fin 6) (a b : Payload) (arg : String)
    (h : a.requestId = b.requestId) : visible t s a arg = visible t s b arg := by
  simp only [visible, secret_independent a b h]

theorem visible_message_distinct (t s : Fin 6) (p : Payload) (a b : String)
    (emit : enabled t s) (different : a ≠ b) : visible t s p a ≠ visible t s p b := by
  intro h
  simp [visible, emit] at h
  exact different (message_injective a b h)

end LoggerModel
