-- K&C Royal Suite PMS — Reservation and Payment Verification Engine
-- Additive migration. Apply AFTER 202612090003_shift_closure_controls.sql.
-- Does not alter or delete existing PMS, staff, room, payment or historical records.

create table if not exists public.pms_reservations (
  id uuid primary key default gen_random_uuid(),
  reservation_code text not null unique,
  guest_name text not null,
  guest_phone text,
  room_number text not null,
  checkin_date date not null,
  checkout_date date not null,
  accommodation_amount numeric(14,2) not null check (accommodation_amount > 0),
  notes text,
  status text not null default 'reserved'
    check (status in ('reserved','checked_in','checked_out','cancelled')),
  created_by uuid not null references auth.users(id) on delete restrict,
  checked_in_by uuid references auth.users(id) on delete restrict,
  checked_in_at timestamptz,
  checked_out_by uuid references auth.users(id) on delete restrict,
  checked_out_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (checkout_date > checkin_date)
);

create table if not exists public.pms_reservation_payments (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.pms_reservations(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  payment_method text not null check (payment_method in ('Cash','POS','Bank Transfer')),
  transfer_channel text,
  payment_reference text,
  evidence_url text,
  status text not null default 'pending'
    check (status in ('pending','verified','rejected')),
  received_by uuid not null references auth.users(id) on delete restrict,
  verified_by uuid references auth.users(id) on delete restrict,
  verified_at timestamptz,
  verification_note text,
  created_at timestamptz not null default now(),
  check (
    (payment_method = 'Bank Transfer' and transfer_channel in ('Moniepoint','BT'))
    or (payment_method <> 'Bank Transfer' and transfer_channel is null)
  ),
  check (
    (status = 'pending' and verified_by is null and verified_at is null)
    or (status in ('verified','rejected') and verified_by is not null and verified_at is not null)
  )
);

create index if not exists pms_reservations_room_dates_idx
  on public.pms_reservations(room_number, checkin_date, checkout_date);
create index if not exists pms_reservations_status_idx
  on public.pms_reservations(status);
create index if not exists pms_reservation_payments_reservation_idx
  on public.pms_reservation_payments(reservation_id, status);

alter table public.pms_reservations enable row level security;
alter table public.pms_reservation_payments enable row level security;

drop policy if exists "staff read reservations" on public.pms_reservations;
create policy "staff read reservations" on public.pms_reservations
for select to authenticated
using (public.kc_current_role() in ('owner','manager','receptionist','auditor'));

drop policy if exists "staff read reservation payments" on public.pms_reservation_payments;
create policy "staff read reservation payments" on public.pms_reservation_payments
for select to authenticated
using (public.kc_current_role() in ('owner','manager','receptionist','auditor'));

grant select on public.pms_reservations to authenticated;
grant select on public.pms_reservation_payments to authenticated;
revoke insert, update, delete on public.pms_reservations from anon, authenticated;
revoke insert, update, delete on public.pms_reservation_payments from anon, authenticated;

-- Reception creates a reservation. It does not occupy the room or authorise check-in.
create or replace function public.kc_create_reservation(
  p_reservation_code text,
  p_guest_name text,
  p_guest_phone text,
  p_room_number text,
  p_checkin_date date,
  p_checkout_date date,
  p_accommodation_amount numeric,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_id uuid;
begin
  select role into v_role
  from public.staff_profiles
  where auth_user_id = v_user and is_active = true;

  if v_user is null or v_role not in ('owner','manager','receptionist') then
    raise exception 'Your account is not permitted to create reservations.';
  end if;
  if nullif(trim(p_reservation_code),'') is null
     or nullif(trim(p_guest_name),'') is null
     or nullif(trim(p_room_number),'') is null then
    raise exception 'Reservation code, guest name and room are required.';
  end if;
  if p_checkin_date is null or p_checkout_date is null or p_checkout_date <= p_checkin_date then
    raise exception 'Enter valid check-in and check-out dates.';
  end if;
  if p_accommodation_amount is null or p_accommodation_amount <= 0 then
    raise exception 'Accommodation amount must be greater than zero.';
  end if;

  perform pg_advisory_xact_lock(hashtext('kc_room_' || trim(p_room_number)));
  if exists (
    select 1 from public.pms_reservations r
    where r.room_number = trim(p_room_number)
      and r.status in ('reserved','checked_in')
      and daterange(r.checkin_date,r.checkout_date,'[)') &&
          daterange(p_checkin_date,p_checkout_date,'[)')
  ) then
    raise exception 'This room already has an overlapping reservation or active stay.';
  end if;

  insert into public.pms_reservations(
    reservation_code,guest_name,guest_phone,room_number,
    checkin_date,checkout_date,accommodation_amount,notes,created_by
  ) values (
    trim(p_reservation_code),trim(p_guest_name),nullif(trim(p_guest_phone),''),
    trim(p_room_number),p_checkin_date,p_checkout_date,
    p_accommodation_amount,nullif(trim(p_notes),''),v_user
  ) returning id into v_id;

  insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
  values ('reservation',trim(p_reservation_code),'insert',v_user,
    jsonb_build_object('reservation_id',v_id,'room_number',trim(p_room_number),
      'guest_name',trim(p_guest_name),'status','reserved',
      'accommodation_amount',p_accommodation_amount));

  return v_id;
end;
$$;

-- Cash is treated as received at entry. POS and Bank Transfer remain pending
-- until separately verified by Owner or Manager.
create or replace function public.kc_submit_reservation_payment(
  p_reservation_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_transfer_channel text default null,
  p_payment_reference text default null,
  p_evidence_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_res public.pms_reservations%rowtype;
  v_id uuid;
  v_recorded numeric(14,2);
  v_status text;
  v_channel text;
begin
  select role into v_role from public.staff_profiles
  where auth_user_id = v_user and is_active = true;
  if v_user is null or v_role not in ('owner','manager','receptionist') then
    raise exception 'Your account is not permitted to record payments.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Payment amount must be greater than zero.';
  end if;
  if p_payment_method not in ('Cash','POS','Bank Transfer') then
    raise exception 'Select Cash, POS or Bank Transfer.';
  end if;

  select * into v_res from public.pms_reservations
  where id = p_reservation_id for update;
  if not found then raise exception 'Reservation not found.'; end if;
  if v_res.status not in ('reserved','checked_in') then
    raise exception 'Payments cannot be added to this reservation status.';
  end if;

  select coalesce(sum(amount),0) into v_recorded
  from public.pms_reservation_payments
  where reservation_id = p_reservation_id and status in ('pending','verified');
  if v_recorded + p_amount > v_res.accommodation_amount + 0.009 then
    raise exception 'This payment would exceed the accommodation amount. Current pending and verified entries: %, accommodation due: %.',
      to_char(v_recorded,'FM999999999999990.00'),
      to_char(v_res.accommodation_amount,'FM999999999999990.00');
  end if;

  v_channel := case when p_payment_method = 'Bank Transfer' then nullif(trim(p_transfer_channel),'') else null end;
  if p_payment_method = 'Bank Transfer' and v_channel not in ('Moniepoint','BT') then
    raise exception 'Choose Moniepoint or BT for the transfer channel.';
  end if;
  if p_payment_method <> 'Bank Transfer' and nullif(trim(p_transfer_channel),'') is not null then
    raise exception 'A transfer channel is only valid for Bank Transfer.';
  end if;

  v_status := case when p_payment_method = 'Cash' then 'verified' else 'pending' end;

  insert into public.pms_reservation_payments(
    reservation_id,amount,payment_method,transfer_channel,payment_reference,
    evidence_url,status,received_by,verified_by,verified_at
  ) values (
    p_reservation_id,p_amount,p_payment_method,v_channel,
    nullif(trim(p_payment_reference),''),nullif(trim(p_evidence_url),''),
    v_status,v_user,
    case when v_status='verified' then v_user else null end,
    case when v_status='verified' then now() else null end
  ) returning id into v_id;

  insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
  values ('reservation_payment',v_id::text,'insert',v_user,
    jsonb_build_object('reservation_id',p_reservation_id,'amount',p_amount,
      'method',p_payment_method,'status',v_status,'received_by',v_user));

  return v_id;
end;
$$;

-- Only a different Owner/Manager can verify or reject POS/Bank Transfer.
-- Once reviewed, the payment row is immutable.
create or replace function public.kc_review_reservation_payment(
  p_payment_id uuid,
  p_decision text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_payment public.pms_reservation_payments%rowtype;
begin
  select role into v_role from public.staff_profiles
  where auth_user_id = v_user and is_active = true;
  if v_user is null or v_role not in ('owner','manager') then
    raise exception 'Only Owner or Manager can verify POS or Bank Transfer.';
  end if;
  if p_decision not in ('verified','rejected') then
    raise exception 'Decision must be verified or rejected.';
  end if;

  select * into v_payment from public.pms_reservation_payments
  where id = p_payment_id for update;
  if not found then raise exception 'Payment not found.'; end if;
  if v_payment.payment_method = 'Cash' then
    raise exception 'Cash is already recorded as received and cannot be reviewed here.';
  end if;
  if v_payment.status <> 'pending' then
    raise exception 'This payment has already been reviewed and cannot be changed.';
  end if;
  if v_payment.received_by = v_user then
    raise exception 'You cannot verify a payment you submitted.';
  end if;

  update public.pms_reservation_payments
  set status = p_decision, verified_by = v_user, verified_at = now(),
      verification_note = nullif(trim(p_note),'')
  where id = p_payment_id;

  insert into public.pms_audit_log(record_type,record_key,action,actor_id,before_data,after_data)
  values ('reservation_payment',p_payment_id::text,'update',v_user,
    jsonb_build_object('status','pending','verified_by',null),
    jsonb_build_object('status',p_decision,'verified_by',v_user,
      'verified_at',now(),'note',nullif(trim(p_note),'')));
end;
$$;

-- Check-in is a separate action. Only verified accommodation payments count.
-- Swimming, restaurant and other extras must not reduce accommodation due.
create or replace function public.kc_check_in_reservation(p_reservation_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_res public.pms_reservations%rowtype;
  v_verified numeric(14,2);
begin
  select role into v_role from public.staff_profiles
  where auth_user_id = v_user and is_active = true;
  if v_user is null or v_role not in ('owner','manager','receptionist') then
    raise exception 'Your account is not permitted to check in guests.';
  end if;

  select * into v_res from public.pms_reservations
  where id = p_reservation_id for update;
  if not found then raise exception 'Reservation not found.'; end if;
  if v_res.status <> 'reserved' then
    raise exception 'Only a reserved guest can be checked in.';
  end if;
  if current_date < v_res.checkin_date then
    raise exception 'Check-in date has not started.';
  end if;
  if current_date >= v_res.checkout_date then
    raise exception 'Reservation checkout date has passed.';
  end if;

  select coalesce(sum(amount),0) into v_verified
  from public.pms_reservation_payments
  where reservation_id = p_reservation_id and status = 'verified';

  if v_verified + 0.009 < v_res.accommodation_amount then
    raise exception 'CHECK-IN BLOCKED: verified accommodation payment is %; required is %.',
      to_char(v_verified,'FM999999999999990.00'),
      to_char(v_res.accommodation_amount,'FM999999999999990.00');
  end if;

  update public.pms_reservations
  set status='checked_in',checked_in_by=v_user,checked_in_at=now(),updated_at=now()
  where id=p_reservation_id;

  insert into public.pms_audit_log(record_type,record_key,action,actor_id,before_data,after_data)
  values ('reservation',p_res.reservation_code,'update',v_user,
    jsonb_build_object('status','reserved'),
    jsonb_build_object('status','checked_in','verified_accommodation_paid',v_verified));

  return p_reservation_id;
end;
$$;

-- Explicit checkout remains separate from check-in; it does not silently release
-- a room to Available. Housekeeping clearance is a later workflow.
create or replace function public.kc_check_out_reservation(p_reservation_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_res public.pms_reservations%rowtype;
begin
  select role into v_role from public.staff_profiles
  where auth_user_id = v_user and is_active = true;
  if v_user is null or v_role not in ('owner','manager','receptionist') then
    raise exception 'Your account is not permitted to check out guests.';
  end if;

  select * into v_res from public.pms_reservations
  where id = p_reservation_id for update;
  if not found then raise exception 'Reservation not found.'; end if;
  if v_res.status <> 'checked_in' then
    raise exception 'Only an in-house guest can be checked out.';
  end if;

  update public.pms_reservations
  set status='checked_out',checked_out_by=v_user,checked_out_at=now(),updated_at=now()
  where id=p_reservation_id;

  insert into public.pms_audit_log(record_type,record_key,action,actor_id,before_data,after_data)
  values ('reservation',v_res.reservation_code,'update',v_user,
    jsonb_build_object('status','checked_in'),
    jsonb_build_object('status','checked_out','housekeeping_clearance_required',true));

  return p_reservation_id;
end;
$$;

revoke all on function public.kc_create_reservation(text,text,text,text,date,date,numeric,text) from public, anon;
revoke all on function public.kc_submit_reservation_payment(uuid,numeric,text,text,text,text) from public, anon;
revoke all on function public.kc_review_reservation_payment(uuid,text,text) from public, anon;
revoke all on function public.kc_check_in_reservation(uuid) from public, anon;
revoke all on function public.kc_check_out_reservation(uuid) from public, anon;
grant execute on function public.kc_create_reservation(text,text,text,text,date,date,numeric,text) to authenticated;
grant execute on function public.kc_submit_reservation_payment(uuid,numeric,text,text,text,text) to authenticated;
grant execute on function public.kc_review_reservation_payment(uuid,text,text) to authenticated;
grant execute on function public.kc_check_in_reservation(uuid) to authenticated;
grant execute on function public.kc_check_out_reservation(uuid) to authenticated;
