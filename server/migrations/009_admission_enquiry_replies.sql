-- SKYROUTING ADMISSION ENQUIRY REPLY HISTORY
-- Migration: 009_admission_enquiry_replies

BEGIN;

CREATE TABLE IF NOT EXISTS public.admission_enquiry_replies (
    id BIGSERIAL PRIMARY KEY,

    enquiry_id BIGINT NOT NULL
        REFERENCES public.admission_enquiries(id)
        ON DELETE RESTRICT,

    admin_id BIGINT NOT NULL
        REFERENCES public.admin_users(id)
        ON DELETE RESTRICT,

    admin_email VARCHAR(254) NOT NULL,
    recipient_email VARCHAR(254) NOT NULL,

    subject VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,

    delivery_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (delivery_status IN ('pending', 'accepted', 'failed')),

    provider VARCHAR(40) NOT NULL DEFAULT 'microsoft_graph',
    provider_request_id VARCHAR(255),

    attempt_count INTEGER NOT NULL DEFAULT 0
        CHECK (attempt_count >= 0),

    error_message TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    accepted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT admission_enquiry_replies_subject_not_empty
        CHECK (LENGTH(BTRIM(subject)) > 0),

    CONSTRAINT admission_enquiry_replies_message_not_empty
        CHECK (LENGTH(BTRIM(message)) > 0)
);

CREATE INDEX IF NOT EXISTS
    idx_admission_enquiry_replies_enquiry
ON public.admission_enquiry_replies
    (enquiry_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS
    idx_admission_enquiry_replies_status
ON public.admission_enquiry_replies
    (delivery_status, created_at DESC);

COMMENT ON TABLE public.admission_enquiry_replies
IS 'Stores administrator replies to admission enquiries and their email submission status.';

COMMIT;