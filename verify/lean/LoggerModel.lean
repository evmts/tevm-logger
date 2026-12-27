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

end LoggerModel
