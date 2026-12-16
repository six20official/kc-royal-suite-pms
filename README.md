# K&C Royal Suite PMS

Single-property hotel management system for K&C Royal Suites and Event Place, Abule Egba / Oja-Oba, Lagos.

## Product direction

- Keep the existing plain HTML, CSS and JavaScript application (no React/Vite conversion).
- Responsive for desktop and mobile browsers; installable as a PWA.
- Receptionist handles front desk and cashier operations.
- Manager controls operations, approvals and oversight.
- Owner is the sole role permitted to create and manage staff accounts.
- Accountant uses the read-only Auditor role.

## Reservation, payment and guest folio workflow

The feature branch now uses the existing normalized operational tables rather than creating duplicate reservation, guest, room or accommodation-payment tables:

- `guests` stores guest identity.
- `rooms` stores room numbers, room types, rates and live occupancy/housekeeping states.
- `reservations` stores bookings and date ranges. A reservation does not itself occupy a room.
- `payments` stores accommodation deposits/balances. Only confirmed `deposit`, `balance` and `settlement` payments count toward accommodation payment.
- `guest_stays` stores actual check-in and check-out.
- `guest_folio_charges` stores restaurant, swimming, room service, minibar, damage and other charges linked to an active stay.
- `guest_folio_payments` stores payments against those extra charges.
- `housekeeping_tasks` and `rooms.housekeeping_status` control room release after checkout.

### Business controls

- Room/date overlap is checked against existing reservations.
- Only active rooms from the database are selectable; room rates are read from `rooms`.
- All recorded accommodation payments (cash, POS and transfers) are confirmed immediately and count toward check-in without a separate approval step.
- Guest-folio POS and transfer payments still use Owner/Manager verification.
- Check-in requires 100% confirmed accommodation payment and a room that is vacant, active and housekeeping-ready.
- Restaurant, swimming and other extras do not count toward accommodation payment.
- Checkout is blocked until confirmed guest-folio payments cover all active folio charges.
- After checkout, the room becomes vacant but dirty and a housekeeping task is created. Only an Owner or Manager can approve inspection and mark it ready.
- The legacy browser receipt form is blocked for a matching in-house guest so staff cannot bypass that guest's cloud folio by saving a local-only receipt.
- Auditor can view the reservation and folio records but cannot perform operational actions.

## Current implementation status

- [x] Existing PMS interface, embedded historical records, room list and rates preserved.
- [x] Supabase Auth sign-in and profile-based roles.
- [x] Role-permissions and central shift-closure migrations 001–003.
- [x] Migration 004 redesigned to extend the existing normalized schema.
- [x] Reservation register, database-driven room selection and immediate accommodation-payment confirmation.
- [x] Reservation guest home address and emergency contact capture.
- [x] Guest folio payment receipt reprint from the payment history.
- [x] Actual guest check-in/check-out, guest folio charge/payment controls and housekeeping approval UI.
- [ ] Review and apply migrations 004, 008 and 009 in Supabase SQL Editor.
- [ ] Test the workflow against the live Supabase project and verify each role.
- [ ] Import or reconcile historical browser-localStorage receipts only after a separately reviewed import plan.
- [ ] Connect Close Shift to the central database RPC.
- [ ] Complete device, printer and end-to-end operational testing.

**Not yet ready for live hotel transactions.** Migrations 004–009 are on the feature branch and must be applied to Supabase before the reservation/folio controls are used for real transactions. Migration 008 automatically confirms existing pending accommodation payments as requested. Migration 009 adds optional home address and emergency contact details to guest records. Existing legacy receipts and settlements remain in browser localStorage and are not automatically imported into guest folios.

## Supabase configuration

Project URL: `https://wycocdfmsbsnlzwqechx.supabase.co`

The public publishable key is stored in `js/config.js`. Never place a service-role/secret key in browser code or this repository.

## Database setup

Migrations 001–003 have previously been applied to the Supabase project. Migration 004 is additive for the existing `guests`, `rooms`, `reservations`, `payments`, `guest_stays` and `housekeeping_tasks` tables. It adds the guest-folio tables and workflow functions without creating duplicate reservation or payment ledgers. Migration 008 confirms all existing pending accommodation payments, records each transition in the audit log, and sets future accommodation payments to confirmed when recorded. Migration 009 adds optional home address and emergency contact fields to `guests`; existing guest records are preserved. Folio payments retain their separate review process.

Migration 004 creates:

- `guest_folio_charges`
- `guest_folio_payments`
- `kc_create_reservation`
- `kc_submit_reservation_payment`
- `kc_review_reservation_payment`
- `kc_check_in_reservation`
- `kc_add_guest_folio_charge`
- `kc_submit_guest_folio_payment`
- `kc_review_guest_folio_payment`
- `kc_check_out_reservation`
- `kc_clear_housekeeping_task`

Writes are performed through security-definer RPCs with authenticated staff role checks. Guest check-in still requires the full accommodation amount; recorded accommodation payments count as confirmed immediately.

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
- When linking a staff Auth user, `staff_profiles.auth_user_id` must match that Auth user's UUID.
- Sessions are held in memory only. Reloading or reopening the page requires staff to sign in again.
- The Owner creates staff logins in **Staff & Permissions**. This calls the `kc-provision-staff` Edge Function, which must be deployed first (see `STAFF-ACCOUNT-ACTIVATION.md`). New staff must change their temporary password (minimum 6 characters) at first sign-in.


## Publish and install (GitHub Pages + PWA)
1. Push this folder to a GitHub repository (see commands in the chat / below).
2. GitHub repo → Settings → Pages → Source: Deploy from a branch → `main` / `(root)` → Save.
3. Open `https://<your-username>.github.io/<repo-name>/home.html` (public site) and `.../index.html` (staff app).
4. On supported browsers, use the **Install app** button shown on the page. The public homepage installs to `home.html`; the staff dashboard installs to `index.html`. On iPhone Safari, use Share → Add to Home Screen.
5. In Supabase → Authentication → URL Configuration, add your GitHub Pages address to the allowed Site URL / Redirect URLs.

## Database migrations (run once, in this order)
`202612090001` → `0002` → `0003` → `0004` → `0005` → `202612130006` → `202612130007` → `202612160008` → `202612160009`. Back up first, and test reservations with a non-live booking before real use. Migration 008 converts existing pending accommodation payments to confirmed and enables immediate confirmation for new accommodation payments. Migration 009 adds home address and emergency contact fields to reservation entry.

## Quick local start (Windows)
Double-click `START-HERE.bat` (needs Node.js), then open the address it shows.

