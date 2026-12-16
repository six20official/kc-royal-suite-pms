-- K&C Royal Suite PMS — single-property foundation
-- Apply in Supabase SQL Editor. No destructive statements are used.
create extension if not exists pgcrypto;

create table if not exists public.staff_profiles (
  id uuid primary key default gen_random_uuid(),
  staff_id text not null unique,
  full_name text not null,
  role text not null check (role in ('receptionist','manager','admin')),
  is_active boolean not null default true,
  auth_user_id uuid unique references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Upgrade the existing K&C staff table without dropping or replacing staff rows.
alter table public.staff_profiles
  add column if not exists auth_user_id uuid references auth.users(id) on delete restrict;
create unique index if not exists staff_profiles_auth_user_id_uidx
  on public.staff_profiles(auth_user_id)
  where auth_user_id is not null;


create table if not exists public.pms_records (
  id uuid primary key default gen_random_uuid(),
  record_type text not null check (record_type in ('payment','settlement','shift','guest','room_activity','refund_request')),
  record_key text not null,
  payload jsonb not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sync_version bigint not null default 1,
  unique(record_type, record_key)
);

create table if not exists public.pms_audit_log (
  id bigint generated always as identity primary key,
  record_type text not null,
  record_key text not null,
  action text not null check (action in ('insert','update','refund_requested','refund_approved','refund_rejected')),
  actor_id uuid not null references auth.users(id) on delete restrict,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.pms_refund_requests (
  id uuid primary key default gen_random_uuid(),
  payment_record_id uuid not null references public.pms_records(id) on delete restrict,
  reason text not null,
  amount numeric(14,2) not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  requested_by uuid not null references auth.users(id) on delete restrict,
  reviewed_by uuid references auth.users(id) on delete restrict,
  review_note text,
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create or replace function public.kc_current_role()
returns text language sql stable security definer
set search_path = public
as $$
  select role from public.staff_profiles
  where auth_user_id = auth.uid() and is_active = true
  limit 1
$$;

create or replace function public.kc_is_manager()
returns boolean language sql stable security definer
set search_path = public
as $$
  select coalesce(public.kc_current_role() in ('manager','admin'), false)
$$;

alter table public.staff_profiles enable row level security;
alter table public.pms_records enable row level security;
alter table public.pms_audit_log enable row level security;
alter table public.pms_refund_requests enable row level security;

-- Staff can see their own profile; managers/admins can manage staff profiles.
drop policy if exists "staff read own profile" on public.staff_profiles;
create policy "staff read own profile" on public.staff_profiles
for select to authenticated
using (auth_user_id = auth.uid() or public.kc_is_manager());

drop policy if exists "managers manage staff profiles" on public.staff_profiles;
create policy "managers manage staff profiles" on public.staff_profiles
for all to authenticated
using (public.kc_is_manager())
with check (public.kc_is_manager());

-- Authenticated staff can read and create/update operational records.
-- There is deliberately no DELETE policy: payment history cannot be silently deleted.
drop policy if exists "staff read pms records" on public.pms_records;
create policy "staff read pms records" on public.pms_records
for select to authenticated
using (public.kc_current_role() is not null);

drop policy if exists "staff insert pms records" on public.pms_records;
create policy "staff insert pms records" on public.pms_records
for insert to authenticated
with check (
  public.kc_current_role() is not null
  and created_by = auth.uid()
  and updated_by = auth.uid()
);

drop policy if exists "staff update operational records" on public.pms_records;
create policy "staff update operational records" on public.pms_records
for update to authenticated
using (public.kc_current_role() is not null)
with check (public.kc_current_role() is not null and updated_by = auth.uid());

-- Audit is read-only to ordinary staff; audit rows are written by trusted database triggers/functions.
drop policy if exists "managers read audit log" on public.pms_audit_log;
create policy "managers read audit log" on public.pms_audit_log
for select to authenticated
using (public.kc_is_manager());

-- Receptionist can create refund requests; only managers/admins can review.
drop policy if exists "staff create refund requests" on public.pms_refund_requests;
create policy "staff create refund requests" on public.pms_refund_requests
for insert to authenticated
with check (
  requested_by = auth.uid()
  and status = 'pending'
  and reviewed_by is null
);

drop policy if exists "staff read own refunds managers read all" on public.pms_refund_requests;
create policy "staff read own refunds managers read all" on public.pms_refund_requests
for select to authenticated
using (requested_by = auth.uid() or public.kc_is_manager());

drop policy if exists "managers review refunds" on public.pms_refund_requests;
create policy "managers review refunds" on public.pms_refund_requests
for update to authenticated
using (public.kc_is_manager() and status = 'pending' and requested_by <> auth.uid())
with check (
  public.kc_is_manager()
  and reviewed_by = auth.uid()
  and status in ('approved','rejected')
);

create or replace function public.kc_prepare_pms_record()
returns trigger language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    new.updated_at = now();
    new.sync_version = old.sync_version + 1;
  else
    new.updated_at = now();
    new.sync_version = 1;
  end if;
  return new;
end;
$$;

create or replace function public.kc_audit_pms_record()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
    values(new.record_type,new.record_key,'insert',auth.uid(),to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    insert into public.pms_audit_log(record_type,record_key,action,actor_id,before_data,after_data)
    values(new.record_type,new.record_key,'update',auth.uid(),to_jsonb(old),to_jsonb(new));
  end if;
  return null;
end;
$$;

drop trigger if exists trg_kc_prepare_pms_record on public.pms_records;
create trigger trg_kc_prepare_pms_record
before insert or update on public.pms_records
for each row execute function public.kc_prepare_pms_record();

drop trigger if exists trg_kc_audit_pms_record on public.pms_records;
create trigger trg_kc_audit_pms_record
after insert or update on public.pms_records
for each row execute function public.kc_audit_pms_record();

-- Audit log is append-only: no update/delete policies are granted.
grant select, insert, update on public.pms_records to authenticated;
grant select on public.pms_audit_log to authenticated;
grant select, insert, update on public.pms_refund_requests to authenticated;
grant select, insert, update on public.staff_profiles to authenticated;
