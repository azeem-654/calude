-- WhatsApp calls answered by the AI voice agent (routes/whatsappCalls.ts;
-- docs/claude/platform.md → WhatsApp calls).
--
-- Meta carries the call over SIP (TLS, SRTP) to a SIP domain on the
-- workspace's own Twilio, which hands it to the same Gemini Live bridge as a
-- phone call. What is stored here is where that path points and who answers;
-- Meta's SIP password is not stored — it is read from Meta when the Twilio
-- side is set up and lives only in Twilio's credential list.
ALTER TABLE crm_whatsapp_config ADD COLUMN call_agent_id TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_whatsapp_config ADD COLUMN sip_domain TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_whatsapp_config ADD COLUMN sip_domain_sid TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_whatsapp_config ADD COLUMN calling_at TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_whatsapp_sip_domain ON crm_whatsapp_config (sip_domain_sid);

-- Which call a voice session was: a phone number, or WhatsApp.
ALTER TABLE crm_voice_sessions ADD COLUMN channel TEXT NOT NULL DEFAULT 'phone';

-- "May we call you on WhatsApp?" and the answer. Meta refuses a business
-- call without it (error 138006); checking here first says why before
-- anything rings. A temporary yes lasts seven days.
CREATE TABLE IF NOT EXISTS crm_whatsapp_call_permissions (
  account_id  TEXT NOT NULL,
  phone       TEXT NOT NULL,
  status      TEXT NOT NULL,          -- 'asked' | 'granted' | 'declined'
  permanent   INTEGER NOT NULL DEFAULT 0,
  expires_at  TEXT NOT NULL DEFAULT '',
  asked_at    TEXT NOT NULL DEFAULT '',
  answered_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (account_id, phone)
);
