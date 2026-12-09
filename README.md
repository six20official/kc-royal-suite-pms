# K&C Royal Suite PMS

Single-property hotel management system for K&C Royal Suite, Abule Egba / Oja-Oba, Lagos.

## Product direction

- Keep the existing plain HTML, CSS and JavaScript application (no React/Vite conversion).
- Responsive for desktop and mobile browsers; installable as a PWA.
- Offline-first local operation with later Supabase synchronisation.
- Receptionist handles both front desk and cashier operations.
- Manager controls operations, approvals and oversight.
- Owner is the sole role permitted to create and manage staff accounts.
- Accountant uses the read-only Auditor role.
- No seven-day trial or automatic expiry lock.

## Current implementation status

- [x] Existing HTML PMS interface committed as `index.html`.
- [x] Seven-day trial and expiry-lock code removed.
- [x] PWA manifest and service-worker shell added.
- [x] Supabase browser client is loaded by the main page.
- [x] Database foundation migration added.
- [x] Role-permissions migration added: Owner, Manager, Receptionist and Auditor.
- [x] Central shift-closure table and validation RPC added.
- [ ] Apply migrations 002 and 003 in Supabase SQL Editor.
- [ ] Create the initial Owner Auth user and matching `staff_profiles` row.
- [ ] Create the remaining staff accounts through the Owner-controlled workflow.
- [ ] Replace the temporary local PIN login with Supabase Auth.
- [ ] Connect payment, settlement and shift records to the cloud.
- [ ] Connect the Close Shift button to the central shift-closure RPC.
- [ ] Add IndexedDB write queue and conflict-safe background synchronisation.
- [ ] Verify end-to-end offline/online behaviour on desktop and mobile.

**Not yet ready for live hotel transactions.** The current HTML still uses browser-local storage and temporary local PIN login. The PWA shell can cache the app for offline reopening, but cross-device cloud synchronisation is not active yet. The central shift-closure RPC will only enforce the bill check once payment and settlement records are synchronised to Supabase.

## Supabase configuration

Project URL: `https://wycocdfmsbsnlzwqechx.supabase.co`

The public publishable key is stored in `js/config.js`. A publishable key is intended for browser use, but it is safe only when database Row Level Security (RLS) policies are correctly applied. Never place a service-role/secret key in browser code or this repository.

## Database setup

The foundation migration `202612090001_kc_pms_foundation.sql` was previously applied.

Run the remaining migrations in this exact order in the Supabase SQL Editor:

1. `supabase/migrations/202612090002_kc_role_permissions.sql`
2. `supabase/migrations/202612090003_shift_closure_controls.sql`

Migration 002 sets the supported staff roles to `owner`, `manager`, `receptionist` and `auditor`. Migration 003 creates the central shift-closure ledger and the `kc_close_shift` RPC. The RPC rejects closure when synced payment records still have an outstanding balance after synced settlements are applied. It also prevents duplicate closure records for the same shift ID and writes an audit entry.

The RPC expects synced records to use:
- `record_type = 'payment'` with `receipt`, `total`, `paid` and/or `balance` in `payload`.
- `record_type = 'settlement'` with `settlementOf` and `amount` or `paid` in `payload`.

**Important:** the application-to-Supabase record synchronisation and the Close Shift button integration are not implemented yet. Until those are complete and tested, the central RPC is database groundwork—not a live enforcement guarantee. Do not use it as the only shift-control safeguard yet.

Create the initial Owner Auth user and link it to one `staff_profiles` row with role `owner`. The owner can then manage the remaining staff. Do not enable public staff self-registration.

## Run locally

Serve this folder through a local web server (not `file://`) so the service worker can register. For example, use VS Code Live Server or `python -m http.server 8080`.

## Data protection

- The database intentionally provides no DELETE policy for operational records.
- Refund requests are separate from refund approval; only Owner and Manager can review them.
- Auditor access is read-only.
- Export the current browser payment history before moving devices or replacing browser storage.
- Historical records embedded in the starter HTML are not automatically uploaded to Supabase. Any historical import must be reviewed and explicitly approved first.
