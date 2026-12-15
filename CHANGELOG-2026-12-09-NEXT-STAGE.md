# Next stage — secure staff provisioning

- Added `supabase/functions/kc-provision-staff/index.ts` for Owner-only Supabase Auth account provisioning.
- Added Staff & Permissions create-account UI; browser sends only ordinary account details and the signed-in Owner JWT.
- Added first-sign-in temporary-password change prompt.
- Added additive migration `202612090005_staff_provisioning_audit.sql` for staff account creation audit events.
- Added Supabase function deployment and verification instructions in `STAFF-PROVISIONING-SETUP.md`.
- Existing reservations, booking dashboard, payment history, and migration files are retained.

No live database migration was applied and no Edge Function was deployed by this package build.

## Follow-up packaging correction

- Replaced the project `index.html` with the corrected standalone page so provisioning styles/scripts are inside the document.
- Made provisioning mount registration immediate and resilient to Owner login/permission events.
- Improved error reporting for Edge Function failures.
- Added `STAFF-ACCOUNT-ACTIVATION.md` with safe deployment steps.
- No live Supabase deployment, secrets change, migration, or data modification was performed.
