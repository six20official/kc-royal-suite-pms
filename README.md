# K&C Royal Suite PMS

Single-property hotel management system for K&C Royal Suite, Abule Egba / Oja-Oba, Lagos.

## Product direction

- Keep the existing plain HTML, CSS and JavaScript application (no React/Vite conversion).
- Responsive for desktop and mobile browsers; installable as a PWA.
- Offline-first local operation with later Supabase synchronisation.
- Receptionist handles both front desk and cashier operations.
- Manager/Admin controls approvals and oversight.
- No seven-day trial or automatic expiry lock.

## Current implementation status

- [x] Existing HTML PMS interface committed as `index.html`.
- [x] Seven-day trial and expiry-lock code removed.
- [x] PWA manifest and service-worker shell added.
- [x] Supabase browser client is loaded by the main page.
- [x] Initial database foundation migration added; PL/pgSQL function quoting corrected.
- [ ] Apply the SQL migration in the Supabase SQL Editor.
- [ ] Create staff Auth users and matching `staff_profiles` rows.
- [ ] Replace the temporary local PIN login with Supabase Auth.
- [ ] Connect payment, settlement and shift records to the cloud.
- [ ] Add IndexedDB write queue and conflict-safe background synchronisation.
- [ ] Verify end-to-end offline/online behaviour on desktop and mobile.

**Not yet ready for live hotel transactions.** The current HTML still uses its existing browser-local storage and temporary local PIN login. The PWA shell can cache the app for offline reopening, but cross-device cloud synchronisation is not active yet.

## Supabase configuration

Project URL: `https://wycocdfmsbsnlzwqechx.supabase.co`

The public publishable key is stored in `js/config.js`. A publishable key is intended for browser use, but it is safe only when database Row Level Security (RLS) policies are correctly applied. Never place a service-role/secret key in browser code or this repository.

## Database setup

1. Open the Supabase project SQL Editor.
2. Open `supabase/migrations/202612090001_kc_pms_foundation.sql` in this repository.
3. Review and run the migration.
4. Create staff users through Supabase Auth.
5. Add each user's profile to `public.staff_profiles` with role `receptionist`, `manager`, or `admin`.
6. Test with non-production accounts before importing or entering live payments.

## Run locally

Serve this folder through a local web server (not `file://`) so the service worker can register. For example, use VS Code Live Server or `python -m http.server 8080`.

## Data protection

- The foundation migration intentionally provides no DELETE policy for operational records.
- Refund requests are separate from refund approval; managers/admins review requests.
- Export the current browser payment history before moving devices or replacing browser storage.
- Historical records embedded in the starter HTML are not automatically uploaded to Supabase.
