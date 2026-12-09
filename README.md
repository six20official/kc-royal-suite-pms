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
- [x] Create the initial Owner Auth user and matching `staff_profiles` row (`KC001`, `owner`).
- [ ] Create the remaining staff accounts through the Owner-controlled workflow.
- [x] Replace the temporary local PIN login with Supabase Auth and profile-based roles.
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


## Staff authentication status

The temporary browser PIN login has been removed. The login screen now uses Supabase Auth password sign-in and then loads the matching active `staff_profiles` row to determine the staff name, ID and role. The Auditor role is read-only in the current interface.

- The initial Owner profile is registered as `KC001` / `K&C HOTEL` / `owner`.
- For this initial Owner account, sign in using the **email address originally used to create its Supabase Auth user** and its password.
- Staff ID sign-in uses the alias convention `lowercase-staffid@staff.kcroyalsuite.invalid`. A staff Auth user must be provisioned with that exact email alias and then linked to a profile.
- When linking a staff Auth user, set both `staff_profiles.id` and `staff_profiles.auth_user_id` to that Auth user's UUID. The live database has a foreign key from `staff_profiles.id` to `auth.users(id)`; do not generate a separate random ID.
- Example profile insert (replace the UUID and staff details with the matching Auth user and staff member):
  
  ```sql
  insert into public.staff_profiles
    (id, staff_id, full_name, role, is_active, auth_user_id)
  values
    ('AUTH-USER-UUID', 'KC002', 'Staff Full Name', 'receptionist', true, 'AUTH-USER-UUID');
  ```

- Sessions are held in memory only. Reloading or reopening the page requires staff to sign in again.
- There is not yet an in-app Owner workflow to create Supabase Auth users. Auth users still need to be created in Supabase Authentication and linked to their profiles.
- Password changes use the signed-in Supabase Auth session; the old local PIN store is no longer used.

**Data status:** payment receipts, settlements, active shifts and shift history still use the existing browser-local storage. This authentication change does not upload, modify or delete any of those records. Cloud record synchronisation and the Close Shift RPC integration remain outstanding.
