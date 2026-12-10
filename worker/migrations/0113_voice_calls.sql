-- AI phone calls through the workspace's own Twilio account (lib/voiceTwilio.ts,
-- routes/voiceCalls.ts). The two voice tables already existed (0038); a call
-- now needs to know a little more about itself.
--
-- `stream_at` is what makes a media-stream token single-use: the stream that
-- presents a valid token stamps it, and a second stream with the same token
-- finds it already stamped and is refused. Without it a token copied out of a
-- TwiML response could open a second AI session on somebody else's account
-- for as long as it had left to run.
ALTER TABLE crm_voice_sessions ADD COLUMN to_number TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_voice_sessions ADD COLUMN status TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_voice_sessions ADD COLUMN stream_at TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_voice_sessions ADD COLUMN ended_at TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_voice_sessions ADD COLUMN started_by TEXT NOT NULL DEFAULT '';
-- Minutes counted against the plan's `voice_minutes` for this call (0 until it ends).
ALTER TABLE crm_voice_sessions ADD COLUMN metered_min INTEGER NOT NULL DEFAULT 0;
ALTER TABLE crm_voice_sessions ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

-- Twilio's status callback names the call by its CallSid.
CREATE INDEX IF NOT EXISTS idx_voice_ref ON crm_voice_sessions (account_id, provider_ref);
-- An inbound call names the number it rang.
CREATE INDEX IF NOT EXISTS idx_voice_agent_number ON crm_voice_agents (phone_number);
