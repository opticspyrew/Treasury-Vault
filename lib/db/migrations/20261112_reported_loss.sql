-- Prepared only; do not apply to production during this task.
ALTER TABLE users ADD COLUMN reported_loss_usd numeric(14,2);
ALTER TABLE users ADD CONSTRAINT users_reported_loss_range CHECK (reported_loss_usd >= 0 AND reported_loss_usd <= 1000000);
-- Future accounts only; existing wallet balances are deliberately unchanged.
ALTER TABLE users ALTER COLUMN balance_btc SET DEFAULT 0;
CREATE INDEX admin_activity_user_event_id ON admin_activity_log ((metadata->>'userId'), id DESC);
