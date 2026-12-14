# K&C Royal Suite PMS — Secure Staff Provisioning

This stage adds Owner-only staff account creation through a Supabase Edge Function. The browser never receives or stores the Supabase service-role key.

## Included

- Owner-only create-staff form in **Staff & Permissions**.
- Server-side JWT validation and a second check that the caller has an active `owner` row in `staff_profiles`.
- Supported new staff roles: `receptionist`, `manager`, and `auditor`. Owner accounts cannot be created through this workflow.
- Staff login ID is generated as `kc###@staff.kcroyalsuite.invalid`.
- Supabase Auth account creation and staff profile insertion are coordinated; if profile insertion fails, the new Auth user is deleted.
- A staff-admin audit table records successful account creation.
- New staff are flagged with `user_metadata.must_change_password=true`; the PMS requires a new password on first sign-in.

## Important preconditions

1. Your Supabase project must already have migrations `202612090001` and `202612090002` applied, because they establish `staff_profiles`, the role values, and `kc_is_owner()`.
2. The initial Owner must already be linked to `staff_profiles.auth_user_id` and be active with role `owner`.
3. The Edge Function requires the Supabase project secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. Supabase supplies the first two in standard Edge Function environments; set the service-role key as a server secret using the Supabase dashboard/CLI. Never paste it into `js/config.js`, HTML, Git, or a browser.

## Deploy steps

Run these from the project root after installing and logging into the Supabase CLI and linking the correct project:

```powershell
supabase login
supabase link --project-ref wycocdfmsbsnlzwqechx
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
supabase functions deploy kc-provision-staff
```

Do not put the real key in a command transcript, chat, source file, or screenshot. If your CLI environment already supplies `SUPABASE_URL` and `SUPABASE_ANON_KEY`, do not overwrite them.

## Database step

Review `supabase/migrations/202612090005_staff_provisioning_audit.sql`, then apply it once in the Supabase SQL Editor. It is additive: it creates only the staff administration audit table and its access policy/grants. It does not reset or rewrite existing PMS records.

Do not run the earlier migrations again if they are already applied.

## Create a staff account

1. Sign in with the Owner account.
2. Open **Staff & Permissions**.
3. Enter a unique ID such as `KC002`, the staff member's full name, role, and a temporary password of at least 6 characters.
4. Give the temporary password to that staff member privately. The staff member must change it at first sign-in.
5. Staff sign in with the Staff ID (for example `KC002`) and their new password.

## Verification checklist

- A receptionist/manager/auditor calling the function receives HTTP 403.
- An inactive Owner receives HTTP 403.
- Duplicate Staff IDs are rejected without leaving an orphan Auth user.
- Successful creation produces exactly one Auth user, one `staff_profiles` row and one audit row.
- Owner can read the staff audit table; non-Owner cannot.
- No service-role key appears in browser source, network payloads or built files.
- Test each role's navigation and database access with separate test accounts before live hotel use.

## Scope and known limitation

This provisioning stage does not yet implement password reset, staff deletion, granular per-action permissions, or a complete server-side session revocation workflow. Deactivation is still the existing profile status control; review the project's Auth/RLS policies and test active sessions before relying on deactivation as immediate revocation.
