-- K&C Royal Suite PMS — secure staff provisioning audit
-- Additive only: does not delete or rewrite existing staff, Auth users or PMS records.

create table if not exists public.kc_staff_admin_audit (
  id bigint generated always as identity primary key,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  actor_staff_id text not null,
  action text not null check (action in ('staff_created')),
  target_staff_id text not null,
  target_user_id uuid not null references auth.users(id) on delete restrict,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.kc_staff_admin_audit enable row level security;

drop policy if exists "owner reads staff admin audit" on public.kc_staff_admin_audit;
create policy "owner reads staff admin audit"
on public.kc_staff_admin_audit
for select to authenticated
using (public.kc_is_owner());

revoke all on public.kc_staff_admin_audit from anon, authenticated;
grant select on public.kc_staff_admin_audit to authenticated;
-- Edge Function uses the service-role key only on the server to insert audit events.

grant insert, select on public.kc_staff_admin_audit to service_role;
grant usage, select on sequence public.kc_staff_admin_audit_id_seq to service_role;
