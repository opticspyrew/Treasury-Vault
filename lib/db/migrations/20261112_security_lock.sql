-- Apply through the normal migration process; never run tests against production.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS failed_passwords integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS security_locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS security_otp_hash text,
  ADD COLUMN IF NOT EXISTS security_otp_salt text,
  ADD COLUMN IF NOT EXISTS security_otp_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS security_otp_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS security_otp_attempts integer NOT NULL DEFAULT 0;
