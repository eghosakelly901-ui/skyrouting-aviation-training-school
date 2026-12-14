# SkyRouting Digital ID Card System - Setup

## What is included

- Migration 009 creates the student/staff ID register.
- Migration 010 adds QR-token versioning for repeat printing and revocation.
- `/api/admin/id-cards` is protected by the existing administrator session.
- `/api/id-cards/verify/:token` is the public, read-only QR verification endpoint.
- `/admin/id-cards` is the administrator interface.
- `/verify-id/:token` is the public verification page.
- `GET /api/admin/id-cards/:id/pdf` generates the original two-page ID artwork with card data, photo and QR code.

## Required source artwork

Place the supplied blank two-page PDFs into `server/id-templates`:

- `SkyRouting_Student_ID.pdf`
- `SkyRouting_Staff_ID.pdf`

Do not use completed ID cards or personal records as templates.

## Dependencies

From the project root, run:

```powershell
npm --prefix .\server install
```

This installs `pdf-lib`, `qrcode` and `sharp`, then refreshes `server/package-lock.json`.

## Database

Run the database migration against the same PostgreSQL database configured for the Skyrouting backend. First take a backup of your local development database:

The backend migration runner applies both files in order:

```powershell
npm --prefix .\server run migrate:id-cards
```

Run this first against your local development database only, after taking a backup. Do not run it against a production or school database until the school has approved the database and official identity records storage.

## Backend environment

Add these values to the backend environment (Render for the hosted API). Never commit them to Git:

- `ID_CARD_QR_SECRET`: a random secret of at least 32 bytes. Generate one locally with Node:
  `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`
- `PUBLIC_SITE_URL`: the official public frontend origin, for example `https://skyrouting-aviation-training-school.vercel.app`.

The QR secret must remain unchanged for the lifetime of the issued QR codes. Changing it makes newly generated QR codes differ from the hashes already stored in the database. Keep a secure backup of it. Use a separate secret for local testing and production.

The backend also needs its existing private Supabase settings:
- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY`
- `SUPABASE_BUCKET_NAME` (defaults to `admission-passports`)
- `ID_CARD_TEMPLATE_BUCKET` (defaults to `id-card-templates`)

Create a separate **private** Supabase Storage bucket named `id-card-templates` (or set `ID_CARD_TEMPLATE_BUCKET` to your chosen private bucket). Upload the two blank template PDFs to the bucket root using the exact filenames above. Do not make this bucket public. The local development server can fall back to untracked PDFs in `server/id-templates`; production reads templates only from private storage.

The photo and template buckets must remain private. Do not expose the Supabase service key in frontend environment variables.

## Eligibility and controls

Official student cards are only available for a non-demo application with a successful payment, approved admission decision and stored passport photograph. Staff cards are entered by an authenticated administrator.

Public QR verification shows only the card type, printed name/number, programme or staff role, and expiry date. It never returns date of birth, home address, phone number, email address, passport photograph or application/payment details.

Expired and revoked cards remain in the register but fail verification. Regenerating a QR token invalidates earlier printed copies.

## Deployment caution

The ID system is on the `feature/digital-id-system` branch. It must be tested locally first. Do not merge to `main` or deploy it until the migrations, private storage, secret and official school authorization have been confirmed.


## Local demonstration-only card testing

A separate demonstration staff-card flow is available only when both conditions are true on the backend:
- `NODE_ENV=development`
- `ID_CARD_DEMO_MODE=true`

Add those values only to the local `server/.env` file. Never set the demo flag on Render or any production environment. Restart the local backend after changing the file.

Create a separate **private** Supabase Storage bucket named `id-card-demo-photos` (or set `ID_CARD_DEMO_PHOTO_BUCKET` to another private bucket). Demo portraits are stored there, separately from the real admissions passport-photo bucket. Do not use a production admissions bucket for demo images.

Demo records are stored with `is_demo=TRUE`, use a `DEMO-` card-number prefix, and the generated two-page PDF is stamped on both pages with “DEMONSTRATION ONLY - NOT VALID FOR IDENTIFICATION”. Public QR verification always returns `DEMONSTRATION - NOT OFFICIAL` and `isValid=false` for these records. The normal official student and staff issuance routes are unchanged.

Use synthetic test details and a non-sensitive test portrait. Demo records remain in the local ID register until explicitly deactivated; do not use the demo flow to register real staff.
