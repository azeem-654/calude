-- Vapi as a second AI voice provider (lib/voiceVapi.ts, routes/vapiWebhook.ts).
--
-- One Vapi account for the install (crm_install_providers kind 'vapi'); each
-- voice agent keeps the id of its own assistant there and of the number Vapi
-- answers for it. `provider` on a voice agent ('twilio' | 'vapi') decides which
-- carries its calls; a session records which one did.
ALTER TABLE crm_voice_agents ADD COLUMN vapi_assistant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_voice_agents ADD COLUMN vapi_phone_number_id TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_voice_agents ADD COLUMN vapi_synced_at TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_voice_agents_vapi_number ON crm_voice_agents (vapi_phone_number_id);
CREATE INDEX IF NOT EXISTS idx_voice_agents_vapi_assistant ON crm_voice_agents (vapi_assistant_id);
ALTER TABLE crm_voice_sessions ADD COLUMN provider TEXT NOT NULL DEFAULT 'twilio';
CREATE INDEX IF NOT EXISTS idx_voice_sessions_ref ON crm_voice_sessions (provider_ref);
