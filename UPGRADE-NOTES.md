# K&C Royal Suite PMS — Professional Upgrade

## Included
- Uses the latest `index (7).html` as the application entry point.
- Preserves the ZIP project’s Supabase client, reservation engine, PWA assets and migrations 001–004.
- Adds role-aware navigation for the currently supported database roles: Owner, Manager, Receptionist and Auditor.
- Adds an Owner-only Staff & Permissions page for reviewing profiles and changing role assignments.
- Keeps the browser free of service-role keys and does not attempt unsafe client-side Auth user provisioning.

## Important existing limitations
- The current database role constraint and RPC policies support the four roles above. Do not assign Housekeeping, Cashier or Accountant roles until a separately reviewed additive database migration updates every relevant policy and RPC consistently.
- Staff profile role changes require an existing authenticated staff profile. Creating a brand-new Supabase Auth user requires a trusted server-side Edge Function or secure admin service; it must never be done with a service-role key in browser JavaScript.
- Existing role migration 002 makes Owner the only role that can manage staff profiles. The Owner-only page relies on that database policy.
- This is not certified for live operations until migrations 001–004 are reconciled with the live Supabase project and role-by-role tests pass. Migration 004 was documented by the supplied README as not yet applied.

## Safe validation
1. Back up the current project folder and export important localStorage receipts before replacing any local copy.
2. Serve the folder using VS Code Live Server or another local HTTP server.
3. Sign in with a test account for each existing role.
4. Confirm Receptionist sees only Dashboard and Guest Payments; Auditor sees only Dashboard, Transactions and Accounts; Manager sees operational pages but not Staff & Permissions; Owner sees all pages including Staff & Permissions.
5. Confirm non-Owner direct attempts to update `staff_profiles` are rejected by Supabase RLS.
6. Test reservation, pending POS/transfer verification, check-in payment gate, folio, checkout and housekeeping workflows in a non-production/test environment.
7. Do not apply or alter SQL migrations against production until the live schema and already-applied migration history have been checked.
