-- SKYROUTING DIGITAL ID CARD REGISTER
-- Migration: 009_id_card_management
-- Store minimal card snapshots and hashed versioned verification tokens.

BEGIN;

CREATE SEQUENCE IF NOT EXISTS public.student_id_card_number_seq
    START WITH 1 INCREMENT BY 1;

CREATE SEQUENCE IF NOT EXISTS public.staff_id_card_number_seq
    START WITH 1 INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS public.id_card_records (
    id BIGSERIAL PRIMARY KEY,

    holder_type VARCHAR(10) NOT NULL
        CHECK (holder_type IN ('student', 'staff')),

    application_id BIGINT UNIQUE
        REFERENCES public.admission_applications(id)
        ON DELETE RESTRICT,

    card_number VARCHAR(80) NOT NULL UNIQUE,
    full_name VARCHAR(180) NOT NULL,

    programme VARCHAR(150),
    level VARCHAR(120),

    designation VARCHAR(120),
    department VARCHAR(120),

    photo_storage_path TEXT NOT NULL,

    valid_until DATE NOT NULL,

    status VARCHAR(12) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'revoked')),

    verification_token_hash CHAR(64) NOT NULL UNIQUE,

    is_demo BOOLEAN NOT NULL DEFAULT FALSE,

    issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by BIGINT
        REFERENCES public.admin_users(id)
        ON DELETE SET NULL,

    revoked_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT id_card_holder_fields_check CHECK (
        (
            holder_type = 'student'
            AND application_id IS NOT NULL
            AND programme IS NOT NULL
            AND designation IS NULL
            AND department IS NULL
        )
        OR
        (
            holder_type = 'staff'
            AND application_id IS NULL
            AND designation IS NOT NULL
            AND department IS NOT NULL
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_id_card_records_holder_type
    ON public.id_card_records(holder_type);

CREATE INDEX IF NOT EXISTS idx_id_card_records_status_expiry
    ON public.id_card_records(status, valid_until);

CREATE INDEX IF NOT EXISTS idx_id_card_records_created_at
    ON public.id_card_records(issued_at DESC);

COMMENT ON TABLE public.id_card_records IS
    'Student and staff identity card register. QR verification tokens are stored only as SHA-256 hashes.';

COMMENT ON COLUMN public.id_card_records.verification_token_hash IS
    'SHA-256 hash of a versioned HMAC verification token derived from the server-only ID_CARD_QR_SECRET.';

COMMENT ON COLUMN public.id_card_records.photo_storage_path IS
    'Private Supabase storage object path; never exposed by public verification.';

COMMIT;
