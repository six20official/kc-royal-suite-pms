-- K&C Royal Suite PMS — role permissions upgrade
-- Additive migration: preserves all existing rows and staff profiles.

alter table public.staff_profiles
  drop constraint if exists staff_profiles_role_check;

alter table public.staff_profiles
  add constraint staff_profiles_role_check
  check (role in ('owner','manager','receptionist','auditor'));

create or replace function public.kc_is_owner()
returns boolean language sql stable security definer
set search_path = public
as $$
  select coalesce(public.kc_current_role() = 'owner', false)
$$;

create or replace function public.kc_is_manager()
returns boolean language sql stable security definer
set search_path = public
as $$
  select coalesce(public.kc_current_role() in ('owner','manager'), false)
$$;

-- Only the owner can create or change staff profiles.
drop policy if exists "managers manage staff profiles" on public.staff_profiles;
drop policy if exists "owner manages staff profiles" on public.staff_profiles;
create policy "owner manages staff profiles" on public.staff_profiles
for all to authenticated
using (public.kc_is_owner())
with check (public.kc_is_owner());

-- Owner can see all profiles; each signed-in user can see their linked profile.
drop policy if exists "staff read own profile" on public.staff_profiles;
create policy "staff read own profile" on public.staff_profiles
for select to authenticated
using (auth_user_id = auth.uid() or public.kc_is_owner());

-- Auditor may read operational records, but cannot create or modify them.
drop policy if exists "staff read pms records" on public.pms_records;
create policy "staff read pms records" on public.pms_records
for select to authenticated
using (public.kc_current_role() is not null);

drop policy if exists "staff insert pms records" on public.pms_records;
create policy "operational roles insert pms records" on public.pms_records
for insert to authenticated
with check (
  public.kc_current_role() in ('owner','manager','receptionist')
  and created_by = auth.uid()
  and updated_by = auth.uid()
);

drop policy if exists "staff update operational records" on public.pms_records;
create policy "operational roles update pms records" on public.pms_records
for update to authenticated
using (public.kc_current_role() in ('owner','manager','receptionist'))
with check (
  public.kc_current_role() in ('owner','manager','receptionist')
  and updated_by = auth.uid()
);

-- Auditor can inspect the audit trail; only managers and owner can review refunds.
drop policy if exists "managers read audit log" on public.pms_audit_log;
create policy "management and auditor read audit log" on public.pms_audit_log
for select to authenticated
using (public.kc_current_role() in ('owner','manager','auditor'));

-- Only operational roles can submit refund requests.
drop policy if exists "staff create refund requests" on public.pms_refund_requests;
create policy "operational roles create refund requests" on public.pms_refund_requests
for insert to authenticated
with check (
  public.kc_current_role() in ('owner','manager','receptionist')
  and requested_by = auth.uid()
  and status = 'pending'
  and reviewed_by is null
);

-- Accountant/auditor has read-only visibility into refund records too.
drop policy if exists "staff read own refunds managers read all" on public.pms_refund_requests;
create policy "staff and auditor read refunds" on public.pms_refund_requests
for select to authenticated
using (
  requested_by = auth.uid()
  or public.kc_current_role() in ('owner','manager','auditor')
);

drop policy if exists "managers review refunds" on public.pms_refund_requests;
create policy "management review refunds" on public.pms_refund_requests
for update to authenticated
using (
  public.kc_current_role() in ('owner','manager')
  and status = 'pending'
  and requested_by <> auth.uid()
)
with check (
  public.kc_current_role() in ('owner','manager')
  and reviewed_by = auth.uid()
  and status in ('approved','rejected')
);
