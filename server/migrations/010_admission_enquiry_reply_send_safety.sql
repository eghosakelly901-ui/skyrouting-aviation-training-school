BEGIN;

ALTER TABLE public.admission_enquiry_replies
DROP CONSTRAINT IF EXISTS admission_enquiry_replies_delivery_status_check;

ALTER TABLE public.admission_enquiry_replies
ADD CONSTRAINT admission_enquiry_replies_delivery_status_check
CHECK (
    delivery_status IN (
        'pending',
        'sending',
        'accepted',
        'failed',
        'unknown'
    )
);

COMMIT;
