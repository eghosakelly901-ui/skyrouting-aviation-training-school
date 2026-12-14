-- SKYROUTING DIGITAL ID TOKEN VERSIONING
-- Deterministic HMAC tokens allow secure reprinting without storing bearer tokens.

BEGIN;

ALTER TABLE public.id_card_records
ADD COLUMN IF NOT EXISTS verification_version INTEGER NOT NULL DEFAULT 1
CHECK (verification_version > 0);

COMMENT ON COLUMN public.id_card_records.verification_version IS
    'Incremented whenever a QR code is reissued. The active token is derived using ID_CARD_QR_SECRET and this version.';

COMMIT;
