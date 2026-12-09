# K&C Royal Suite PMS

Single-property hotel management system for K&C Royal Suite, Abule Egba / Oja-Oba, Lagos.

## Product direction

- Keep the existing plain HTML, CSS and JavaScript application (no React/Vite conversion).
- Responsive for desktop and mobile browsers; installable as a PWA.
- Receptionist handles front desk and cashier operations.
- Manager controls operations, approvals and oversight.
- Owner is the sole role permitted to create and manage staff accounts.
- Accountant uses the read-only Auditor role.
- No seven-day trial or automatic expiry lock.

## Current implementation status

- [x] Existing PMS interface, room list/rates and historical records preserved.
- [x] Supabase Auth sign-in and profile-based roles.
- [x] Role-permissions and central shift-closure migrations.
- [x] Additive reservation/payment verification database migration prepared (004).
- [ ] Apply migration 004 in Supabase SQL Editor and test the RPCs.
- [x] Add a reservation interface connected to the reservation, payment submission, manager approval and check-in/check-out RPCs (pending live migration/application testing).
- [ ] Synchronise existing receipts, settlements and shifts to Supabase.
- [ ] Connect Close Shift to the central shift-closure RPC.
- [ ] Add IndexedDB write queue and conflict-safe background synchronisation.
- [ ] Complete housekeeping clearance workflow and end-to-end device testing.

**Not yet ready for live hotel transactions.** The current PMS screen still saves legacy operational receipts and shifts in browser localStorage. Migration 004 adds secure database workflows and the new reservation panel is connected to those workflows, but migration 004 has not yet been applied to the live Supabase project. Do not treat this database migration as an active live check-in control until it has been applied and the interface integration has been tested.

## Reservation and payment rules in migration 004

- A reservation is a separate record and does not occupy a room or authorise check-in.
- Room/date overlaps with another reserved or checked-in stay are rejected.
- Receptionist, Manager or Owner can create reservations and submit payment entries.
- Cash entries are recorded as received. POS and Bank Transfer entries remain pending.
- Only a different Owner or Manager can verify/reject POS or Bank Transfer; the person who submitted the payment cannot approve it.
- Rejected and verified payment decisions remain recorded; reviewed payment rows cannot be silently changed through the public app role.
- Check-in is a separate database action and is blocked unless verified accommodation payments cover 100% of the accommodation amount.
- Swimming/restaurant/other extras are not included when checking accommodation payment coverage.
- Check-out is a separate action. It does not mark a room available; housekeeping clearance is still required.
- Auditor can read reservation and payment records but cannot perform operational actions.

## Supabase configuration

Project URL: `https://wycocdfmsbsnlzwqechx.supabase.co`

The public publishable key is stored in `js/config.js`. Never place a service-role/secret key in browser code or this repository.

## Database setup

Migrations 001–003 have previously been applied to the Supabase project. Migration 004 is new and must be reviewed and applied after migration 003 in Supabase SQL Editor. It is additive and does not delete or replace existing records.

Migration 004 creates:
- `pms_reservations`
- `pms_reservation_payments`
- `kc_create_reservation`
- `kc_submit_reservation_payment`
- `kc_review_reservation_payment`
- `kc_check_in_reservation`
- `kc_check_out_reservation`

The database RPCs use the authenticated staff profile and database-side role checks. Direct insert/update/delete access to the new tables is revoked from browser roles; the approved RPCs are the write path.

**Important:** migration 004 is database groundwork until applied and tested. The existing HTML interface has not yet been connected to these new RPCs. Existing localStorage transactions are not automatically imported into the new reservation/payment tables.

## Run locally

Serve this folder through a local web server (not `file://`) so the service worker can register. For example, use VS Code Live Server.

## Data protection

- Existing operational records and embedded historical data must be preserved.
- No public staff self-registration.
- Refund requests remain separate from refund approval; only Owner and Manager can review them.
- Auditor access is read-only.
- Export browser payment history before moving devices or replacing browser storage.
- Any historical import must be reviewed and explicitly approved first.

## Staff authentication

- The initial Owner profile is registered as `KC001` / `K&C HOTEL` / `owner`.
- For the initial Owner account, sign in using the email address originally used to create its Supabase Auth user and its password.
- Staff ID sign-in uses `lowercase-staffid@staff.kcroyalsuite.invalid`.
- When linking a staff Auth user, both `staff_profiles.id` and `staff_profiles.auth_user_id` must be that Auth user's UUID.
- Sessions are held in memory only. Reloading or reopening the page requires staff to sign in again.
- There is not yet an in-app Owner workflow to create Supabase Auth users.
