-- Apply through the normal migration ledger. No existing balances are changed.
CREATE TABLE wallet_settlement_credits (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id),
  recovery_event_id integer NOT NULL REFERENCES admin_activity_log(id),
  settlement_reference text NOT NULL,
  amount_usd numeric(14,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wallet_settlement_event_key UNIQUE (recovery_event_id),
  CONSTRAINT wallet_settlement_reference_key UNIQUE (settlement_reference)
);
