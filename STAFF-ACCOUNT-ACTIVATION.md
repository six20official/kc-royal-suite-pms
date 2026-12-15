# K&C Royal Suite PMS — Staff Account Activation

## What was corrected
- The project `index.html` now uses the corrected standalone page; the older ZIP had provisioning code outside the closing HTML document.
- The provisioning mount function is registered immediately and retried after Owner login/permission updates and when Staff & Permissions is opened.
- The form reports clearer Edge Function errors, including missing deployment, expired session, permission rejection and server configuration failure.
- The service-role key remains server-side; no privileged key was added to browser code.

## Important: the server function is NOT deployed by this ZIP
The project's own changelog says no live database migration was applied and no Edge Function was deployed when this package was prepared. Replacing the HTML alone cannot activate staff account creation.

## Activate safely
From PowerShell, in this project folder:

```powershell
supabase login
supabase link --project-ref wycocdfmsbsnlzwqechx
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
supabase functions deploy kc-provision-staff
```

Replace `YOUR_SERVICE_ROLE_KEY` locally with the service-role key from the Supabase dashboard. Never paste it into ChatGPT, source files, screenshots, Git, or browser code.

Then open the Supabase SQL Editor and review/apply this additive migration once:
`supabase/migrations/202612090005_staff_provisioning_audit.sql`

Do not rerun migrations 001–004 if already applied. Do not reset the project or run destructive SQL.

## Test
1. Serve the project over a local web server (for example VS Code Live Server), not `file://`.
2. Sign in using the existing Owner account.
3. Open **Staff & Permissions**.
4. Create a test account with an unused ID such as `KC900`, a valid full name, an offered role, and a temporary password of at least 6 characters.
5. Confirm the success message and that the profile appears in the staff list.
6. Sign out and test the new Staff ID/password. The staff member should be prompted to change the temporary password.

## Not performed
- No Supabase deployment, secrets change, SQL migration, or live account creation was performed.
- No existing staff, Auth users, payment history, reservations, or database records were changed.
