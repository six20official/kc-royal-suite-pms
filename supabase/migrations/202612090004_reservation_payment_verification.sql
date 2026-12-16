-- K&C Royal Suite PMS — existing-schema reservation, payment and folio workflow
-- Additive migration for the existing normalized tables. Apply after migration 003.
-- This migration does not create duplicate reservations/rooms/guests or delete records.

create table if not exists public.guest_folio_charges (
  id uuid primary key default gen_random_uuid(),
  stay_id uuid not null references public.guest_stays(id) on delete restrict,
  charge_type text not null check (charge_type in ('restaurant','swimming','room_service','mini_bar','other','damage')),
  description text not null,
  quantity numeric(12,2) not null default 1 check (quantity > 0),
  unit_amount numeric(14,2) not null check (unit_amount > 0),
  total_amount numeric(14,2) generated always as (round(quantity * unit_amount, 2)) stored,
  charge_status text not null default 'active' check (charge_status in ('active','voided')),
  created_by uuid not null references public.staff_profiles(id) on delete restrict,
  voided_by uuid references public.staff_profiles(id) on delete restrict,
  voided_at timestamptz,
  void_reason text,
  created_at timestamptz not null default now(),
  check ((charge_status = 'active' and voided_by is null and voided_at is null)
      or (charge_status = 'voided' and voided_by is not null and voided_at is not null))
);

create table if not exists public.guest_folio_payments (
  id uuid primary key default gen_random_uuid(),
  receipt_number text not null unique,
  stay_id uuid not null references public.guest_stays(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  payment_method text not null check (payment_method in ('cash','transfer','pos','money_point_transfer')),
  transfer_channel text,
  transaction_reference text,
  payment_status text not null default 'pending' check (payment_status in ('pending','confirmed','voided')),
  received_by uuid not null references public.staff_profiles(id) on delete restrict,
  verified_by uuid references public.staff_profiles(id) on delete restrict,
  verified_at timestamptz,
  payment_notes text,
  payment_date timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check ((payment_method in ('transfer','money_point_transfer') and transfer_channel in ('Moniepoint','BT'))
      or (payment_method not in ('transfer','money_point_transfer') and transfer_channel is null))
);

create index if not exists guest_folio_charges_stay_idx on public.guest_folio_charges(stay_id, charge_status);
create index if not exists guest_folio_payments_stay_idx on public.guest_folio_payments(stay_id, payment_status);

alter table public.guest_folio_charges enable row level security;
alter table public.guest_folio_payments enable row level security;

drop policy if exists "staff read guest folio charges" on public.guest_folio_charges;
create policy "staff read guest folio charges" on public.guest_folio_charges
for select to authenticated using (public.kc_current_role() in ('owner','manager','receptionist','auditor'));
drop policy if exists "staff read guest folio payments" on public.guest_folio_payments;
create policy "staff read guest folio payments" on public.guest_folio_payments
for select to authenticated using (public.kc_current_role() in ('owner','manager','receptionist','auditor'));

grant select on public.guest_folio_charges, public.guest_folio_payments to authenticated;

-- Limit normalized-table reads to authenticated users mapped to an active PMS staff profile.
drop policy if exists "Authenticated staff can view guest stays" on public.guest_stays;
create policy "Authenticated staff can view guest stays" on public.guest_stays
for select to authenticated using (public.kc_current_role() in ('owner','manager','receptionist','auditor'));

drop policy if exists "Authenticated staff can view guests" on public.guests;
create policy "Authenticated staff can view guests" on public.guests
for select to authenticated using (public.kc_current_role() in ('owner','manager','receptionist','auditor'));

drop policy if exists "Authenticated staff can view housekeeping" on public.housekeeping_tasks;
create policy "Authenticated staff can view housekeeping" on public.housekeeping_tasks
for select to authenticated using (public.kc_current_role() in ('owner','manager','receptionist','auditor'));

drop policy if exists "Authenticated staff can view payments" on public.payments;
create policy "Authenticated staff can view payments" on public.payments
for select to authenticated using (public.kc_current_role() in ('owner','manager','receptionist','auditor'));

drop policy if exists "Authenticated staff can view reservations" on public.reservations;
create policy "Authenticated staff can view reservations" on public.reservations
for select to authenticated using (public.kc_current_role() in ('owner','manager','receptionist','auditor'));

drop policy if exists "Authenticated staff can view rooms" on public.rooms;
create policy "Authenticated staff can view rooms" on public.rooms
for select to authenticated using (public.kc_current_role() in ('owner','manager','receptionist','auditor'));

-- Grant the SQL privilege required for those staff-only RLS policies to take effect; keep direct writes blocked.
grant select on public.guests, public.rooms, public.reservations, public.payments,
  public.guest_stays, public.housekeeping_tasks to authenticated;
revoke insert, update, delete on public.guest_folio_charges, public.guest_folio_payments from anon, authenticated;

-- Full accommodation payment is mandatory. Only confirmed accommodation payment types count.
create or replace function public.validate_guest_checkin_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_due numeric(14,2);
  v_paid numeric(14,2);
begin
  if new.stay_status = 'checked_in' then
    select r.total_amount into v_due
    from public.reservations r where r.id = new.reservation_id;

    select coalesce(sum(p.amount),0) into v_paid
    from public.payments p
    where p.reservation_id = new.reservation_id
      and p.payment_status = 'confirmed'
      and p.payment_type in ('deposit','balance','settlement');

    if coalesce(v_paid,0) + 0.009 < coalesce(v_due,0) then
      raise exception 'CHECK-IN BLOCKED: confirmed accommodation payments are %, but % is required.',
        to_char(coalesce(v_paid,0),'FM999999999999990.00'),
        to_char(coalesce(v_due,0),'FM999999999999990.00');
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.kc_create_reservation(
  p_reservation_code text,
  p_guest_name text,
  p_guest_phone text,
  p_room_number text,
  p_checkin_date date,
  p_checkout_date date,
  p_adults integer default 1,
  p_children integer default 0,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_auth uuid := auth.uid();
  v_staff uuid;
  v_role text;
  v_guest uuid;
  v_room public.rooms%rowtype;
  v_id uuid;
  v_nights integer;
  v_code text;
begin
  select id, role into v_staff, v_role
  from public.staff_profiles where auth_user_id = v_auth and is_active = true;
  if v_auth is null or v_role is null or v_role not in ('owner','manager','receptionist') then
    raise exception 'Your account is not permitted to create reservations.';
  end if;
  if nullif(trim(p_guest_name),'') is null or nullif(trim(p_room_number),'') is null then
    raise exception 'Guest name and room are required.';
  end if;
  if p_checkin_date is null or p_checkout_date is null or p_checkout_date <= p_checkin_date then
    raise exception 'Check-out date must be after check-in date.';
  end if;
  if p_checkin_date < (now() at time zone 'Africa/Lagos')::date then raise exception 'A reservation cannot start in the past.'; end if;
  if coalesce(p_adults,0) < 1 or coalesce(p_children,0) < 0 then
    raise exception 'Enter valid adult and child counts.';
  end if;

  select * into v_room from public.rooms
  where room_number = trim(p_room_number) and is_active = true for update;
  if not found then raise exception 'Selected room is not active or does not exist.'; end if;
  if v_room.occupancy_status='blocked' then raise exception 'This room is blocked and cannot be reserved.'; end if;

  perform pg_advisory_xact_lock(hashtext('kc_room_' || v_room.id::text));
  if exists (
    select 1 from public.reservations r
    where r.room_id = v_room.id
      and r.reservation_status in ('pending','confirmed','checked_in')
      and daterange(r.check_in_date,r.check_out_date,'[)') &&
          daterange(p_checkin_date,p_checkout_date,'[)')
  ) then
    raise exception 'This room already has a reservation or stay overlapping those dates.';
  end if;

  v_nights := p_checkout_date - p_checkin_date;
  v_code := coalesce(nullif(trim(p_reservation_code),''), 'KCR-' || to_char(now(),'YYYYMMDDHH24MISS') || '-' || upper(substr(gen_random_uuid()::text,1,4)));

  insert into public.guests(guest_code,full_name,phone)
  values ('G-' || upper(substr(gen_random_uuid()::text,1,12)),trim(p_guest_name),nullif(trim(p_guest_phone),''))
  returning id into v_guest;

  insert into public.reservations(
    reservation_code,guest_id,room_id,check_in_date,check_out_date,
    adults,children,nightly_rate,total_amount,
    reservation_status,booking_source,notes
  ) values (
    v_code,v_guest,v_room.id,p_checkin_date,p_checkout_date,
    p_adults,p_children,v_room.nightly_rate,
    round(v_room.nightly_rate * v_nights,2),
    'pending','walk_in',nullif(trim(p_notes),'')
  ) returning id into v_id;

  insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
  values ('reservation',v_code,'insert',v_auth,
    jsonb_build_object('reservation_id',v_id,'guest_id',v_guest,'room_id',v_room.id,
      'room_number',v_room.room_number,'nights',v_nights,'total_amount',v_room.nightly_rate*v_nights));
  return v_id;
end;
$$;

create or replace function public.kc_submit_reservation_payment(
  p_reservation_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_transfer_channel text default null,
  p_payment_reference text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_auth uuid := auth.uid();
  v_staff uuid;
  v_role text;
  v_res public.reservations%rowtype;
  v_method text;
  v_status text;
  v_existing numeric(14,2);
  v_id uuid;
begin
  select id,role into v_staff,v_role from public.staff_profiles
  where auth_user_id=v_auth and is_active=true;
  if v_auth is null or v_role is null or v_role not in ('owner','manager','receptionist') then
    raise exception 'Your account is not permitted to record payments.';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Payment amount must be greater than zero.'; end if;
  select * into v_res from public.reservations where id=p_reservation_id for update;
  if not found or v_res.reservation_status not in ('pending','confirmed') then
    raise exception 'Reservation not found or no longer accepting accommodation payments.';
  end if;

  select coalesce(sum(amount),0) into v_existing from public.payments
  where reservation_id=p_reservation_id and payment_type in ('deposit','balance','settlement')
    and payment_status in ('pending','confirmed');
  if v_existing + p_amount > v_res.total_amount + 0.009 then
    raise exception 'This payment exceeds the remaining accommodation amount.';
  end if;

  v_method := case
    when lower(p_payment_method)='cash' then 'cash'
    when lower(p_payment_method)='pos' then 'pos'
    when lower(p_payment_method) in ('moniepoint','money_point_transfer') then 'money_point_transfer'
    when lower(p_payment_method) in ('transfer','bank transfer','bt') then 'transfer'
    else null end;
  if v_method is null then raise exception 'Choose Cash, POS, Moniepoint or BT transfer.'; end if;
  if v_method in ('transfer','money_point_transfer') and coalesce(p_transfer_channel,'') not in ('Moniepoint','BT') then
    raise exception 'Select Moniepoint or BT as the transfer channel.';
  end if;
  if v_method not in ('transfer','money_point_transfer') and nullif(trim(p_transfer_channel),'') is not null then
    raise exception 'Transfer channel is only valid for bank transfers.';
  end if;

  -- Accommodation payments are confirmed when staff record them; no later approval is required.
  v_status := 'confirmed';
  insert into public.payments(
    reservation_id,payment_type,payment_method,amount,payment_status,
    transaction_reference,payment_notes,received_by
  ) values (
    p_reservation_id,
    case when v_existing=0 then 'deposit' else 'balance' end,
    v_method,p_amount,v_status,nullif(trim(p_payment_reference),''),
    concat_ws(' | ',nullif(trim(p_notes),''),case when p_transfer_channel is not null then 'Channel: '||p_transfer_channel end),
    v_staff
  ) returning id into v_id;

  if v_status='confirmed' and v_existing + p_amount >= v_res.total_amount - 0.009 then
    update public.reservations set reservation_status='confirmed',updated_at=now() where id=p_reservation_id;
  end if;
  insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
  values ('reservation_payment',v_id::text,'insert',v_auth,
    jsonb_build_object('reservation_id',p_reservation_id,'amount',p_amount,'method',v_method,'status',v_status));
  return v_id;
end;
$$;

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
  v_auth uuid := auth.uid();
  v_staff uuid;
  v_role text;
  v_payment public.payments%rowtype;
  v_total numeric(14,2);
begin
  select id,role into v_staff,v_role from public.staff_profiles
  where auth_user_id=v_auth and is_active=true;
  if v_auth is null or v_role is null or v_role not in ('owner','manager') then
    raise exception 'Only Owner or Manager can verify POS or bank transfers.';
  end if;
  if p_decision not in ('confirmed','voided') then raise exception 'Invalid payment decision.'; end if;
  select * into v_payment from public.payments where id=p_payment_id for update;
  if not found or v_payment.payment_status <> 'pending' then raise exception 'Payment is not awaiting verification.'; end if;
  if v_payment.payment_method='cash' then raise exception 'Cash is already recorded as received.'; end if;
  if v_payment.received_by=v_staff then raise exception 'You cannot verify a payment you submitted.'; end if;

  update public.payments set payment_status=p_decision,verified_by=v_staff,verified_at=now(),
    payment_notes=concat_ws(' | ',payment_notes,nullif(trim(p_note),''))
  where id=p_payment_id;

  select coalesce(sum(amount),0) into v_total from public.payments
  where reservation_id=v_payment.reservation_id and payment_type in ('deposit','balance','settlement')
    and payment_status='confirmed';
  if v_total >= (select total_amount from public.reservations where id=v_payment.reservation_id)-0.009 then
    update public.reservations set reservation_status='confirmed',updated_at=now()
    where id=v_payment.reservation_id and reservation_status='pending';
  end if;
  insert into public.pms_audit_log(record_type,record_key,action,actor_id,before_data,after_data)
  values ('reservation_payment',p_payment_id::text,'update',v_auth,
    jsonb_build_object('payment_status','pending'),
    jsonb_build_object('payment_status',p_decision,'verified_by',v_staff,'note',p_note));
end;
$$;

create or replace function public.kc_check_in_reservation(p_reservation_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_auth uuid := auth.uid();
  v_staff uuid;
  v_role text;
  v_res public.reservations%rowtype;
  v_room public.rooms%rowtype;
  v_paid numeric(14,2);
  v_stay uuid;
begin
  select id,role into v_staff,v_role from public.staff_profiles
  where auth_user_id=v_auth and is_active=true;
  if v_auth is null or v_role is null or v_role not in ('owner','manager','receptionist') then raise exception 'Not permitted to check in guests.'; end if;
  select * into v_res from public.reservations where id=p_reservation_id for update;
  if not found or v_res.reservation_status not in ('pending','confirmed') then raise exception 'Reservation is not eligible for check-in.'; end if;
  if (now() at time zone 'Africa/Lagos')::date < v_res.check_in_date or (now() at time zone 'Africa/Lagos')::date >= v_res.check_out_date then raise exception 'Check-in is outside the reservation dates.'; end if;
  select * into v_room from public.rooms where id=v_res.room_id for update;
  if v_room.occupancy_status <> 'vacant' or v_room.housekeeping_status <> 'ready' or not v_room.is_active then
    raise exception 'CHECK-IN BLOCKED: room must be vacant, active and housekeeping-ready.';
  end if;
  select coalesce(sum(amount),0) into v_paid from public.payments
  where reservation_id=p_reservation_id and payment_type in ('deposit','balance','settlement') and payment_status='confirmed';
  if v_paid + 0.009 < v_res.total_amount then raise exception 'CHECK-IN BLOCKED: full accommodation payment is not verified.'; end if;

  insert into public.guest_stays(reservation_id,guest_id,room_id,expected_check_out,checked_in_by)
  values (v_res.id,v_res.guest_id,v_res.room_id,((v_res.check_out_date::timestamp + time '12:00') at time zone 'Africa/Lagos'),v_staff)
  returning id into v_stay;
  update public.reservations set reservation_status='checked_in',updated_at=now() where id=p_reservation_id;
  update public.rooms set occupancy_status='occupied' where id=v_res.room_id;
  insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
  values ('guest_stay',v_stay::text,'insert',v_auth,jsonb_build_object('reservation_id',p_reservation_id,'room_id',v_res.room_id));
  return v_stay;
end;
$$;

create or replace function public.kc_add_guest_folio_charge(
  p_stay_id uuid,p_charge_type text,p_description text,p_amount numeric,p_quantity numeric default 1
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_auth uuid:=auth.uid(); v_staff uuid; v_role text; v_id uuid; v_stay_status text;
begin
  select id,role into v_staff,v_role from public.staff_profiles where auth_user_id=v_auth and is_active=true;
  if v_auth is null or v_role is null or v_role not in ('owner','manager','receptionist') then raise exception 'Not permitted to add guest charges.'; end if;
  if p_amount is null or p_amount<=0 or coalesce(p_quantity,0)<=0 then raise exception 'Enter a valid amount and quantity.'; end if;
  if coalesce(p_charge_type,'') not in ('restaurant','swimming','room_service','mini_bar','other','damage') then raise exception 'Invalid guest charge type.'; end if;
  if nullif(trim(p_description),'') is null then raise exception 'Enter a description for this charge.'; end if;
  select stay_status into v_stay_status from public.guest_stays where id=p_stay_id for update;
  if not found or v_stay_status<>'checked_in' then raise exception 'Guest stay is not active.'; end if;
  insert into public.guest_folio_charges(stay_id,charge_type,description,quantity,unit_amount,created_by)
  values(p_stay_id,p_charge_type,trim(p_description),p_quantity,p_amount,v_staff) returning id into v_id;
  insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
  values('guest_folio_charge',v_id::text,'insert',v_auth,jsonb_build_object('stay_id',p_stay_id,'type',p_charge_type,'amount',p_amount,'quantity',p_quantity));
  return v_id;
end;
$$;

create or replace function public.kc_submit_guest_folio_payment(
  p_stay_id uuid,p_amount numeric,p_payment_method text,p_transfer_channel text default null,p_reference text default null,p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_auth uuid:=auth.uid(); v_staff uuid; v_role text; v_method text; v_status text; v_id uuid; v_charges numeric(14,2); v_recorded numeric(14,2); v_stay_status text;
begin
  select id,role into v_staff,v_role from public.staff_profiles where auth_user_id=v_auth and is_active=true;
  if v_auth is null or v_role is null or v_role not in ('owner','manager','receptionist') then raise exception 'Not permitted to receive guest payments.'; end if;
  if p_amount is null or p_amount<=0 then raise exception 'Payment must be greater than zero.'; end if;
  select stay_status into v_stay_status from public.guest_stays where id=p_stay_id for update;
  if not found or v_stay_status<>'checked_in' then raise exception 'Guest stay is not active.'; end if;
  select coalesce(sum(total_amount),0) into v_charges from public.guest_folio_charges where stay_id=p_stay_id and charge_status='active';
  select coalesce(sum(amount),0) into v_recorded from public.guest_folio_payments where stay_id=p_stay_id and payment_status in ('pending','confirmed');
  if v_recorded + p_amount > v_charges + 0.009 then raise exception 'Folio payment exceeds current guest charges or remaining balance.'; end if;
  v_method:=case lower(p_payment_method) when 'cash' then 'cash' when 'pos' then 'pos' when 'transfer' then 'transfer' when 'bank transfer' then 'transfer' when 'moniepoint' then 'money_point_transfer' when 'money_point_transfer' then 'money_point_transfer' else null end;
  if v_method is null then raise exception 'Choose Cash, POS, Moniepoint or BT transfer.'; end if;
  if v_method in ('transfer','money_point_transfer') and coalesce(p_transfer_channel,'') not in ('Moniepoint','BT') then raise exception 'Select Moniepoint or BT transfer channel.'; end if;
  if v_method not in ('transfer','money_point_transfer') and nullif(trim(p_transfer_channel),'') is not null then raise exception 'Transfer channel only applies to transfers.'; end if;
  v_status:=case when v_method='cash' then 'confirmed' else 'pending' end;
  insert into public.guest_folio_payments(receipt_number,stay_id,amount,payment_method,transfer_channel,transaction_reference,payment_status,received_by,verified_by,verified_at,payment_notes)
  values('KCF-'||to_char(now(),'YYYYMMDDHH24MISS')||'-'||upper(substr(gen_random_uuid()::text,1,4)),p_stay_id,p_amount,v_method,nullif(trim(p_transfer_channel),''),nullif(trim(p_reference),''),v_status,v_staff,
    null,null,p_notes)
  returning id into v_id;
  insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
  values('guest_folio_payment',v_id::text,'insert',v_auth,jsonb_build_object('stay_id',p_stay_id,'amount',p_amount,'method',v_method,'status',v_status));
  return v_id;
end;
$$;

create or replace function public.kc_review_guest_folio_payment(p_payment_id uuid,p_decision text,p_note text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_auth uuid:=auth.uid(); v_staff uuid; v_role text; v_pay public.guest_folio_payments%rowtype;
begin
  select id,role into v_staff,v_role from public.staff_profiles where auth_user_id=v_auth and is_active=true;
  if v_auth is null or v_role is null or v_role not in ('owner','manager') then raise exception 'Only Owner or Manager can verify POS or transfer payments.'; end if;
  if p_decision not in ('confirmed','voided') then raise exception 'Invalid review decision.'; end if;
  select * into v_pay from public.guest_folio_payments where id=p_payment_id for update;
  if not found or v_pay.payment_status<>'pending' then raise exception 'Payment is not pending review.'; end if;
  if v_pay.payment_method='cash' then raise exception 'Cash is recorded as received and does not require transfer verification.'; end if;
  if v_pay.received_by=v_staff then raise exception 'You cannot verify a payment you submitted.'; end if;
  update public.guest_folio_payments set payment_status=p_decision,verified_by=v_staff,verified_at=now(),payment_notes=concat_ws(' | ',payment_notes,nullif(trim(p_note),'')) where id=p_payment_id;
  insert into public.pms_audit_log(record_type,record_key,action,actor_id,before_data,after_data)
  values('guest_folio_payment',p_payment_id::text,'update',v_auth,jsonb_build_object('payment_status','pending'),jsonb_build_object('payment_status',p_decision,'verified_by',v_staff,'note',p_note));
end;
$$;

create or replace function public.kc_check_out_reservation(p_reservation_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_auth uuid:=auth.uid(); v_staff uuid; v_role text;
  v_res public.reservations%rowtype; v_stay public.guest_stays%rowtype;
  v_charges numeric(14,2); v_paid numeric(14,2); v_task uuid;
begin
  select id,role into v_staff,v_role from public.staff_profiles where auth_user_id=v_auth and is_active=true;
  if v_auth is null or v_role is null or v_role not in ('owner','manager','receptionist') then raise exception 'Not permitted to check out guests.'; end if;
  select * into v_res from public.reservations where id=p_reservation_id for update;
  if not found or v_res.reservation_status<>'checked_in' then raise exception 'Only an in-house guest can check out.'; end if;
  select * into v_stay from public.guest_stays where reservation_id=p_reservation_id and stay_status='checked_in' for update;
  if not found then raise exception 'Active guest stay record is missing.'; end if;

  select coalesce(sum(total_amount),0) into v_charges from public.guest_folio_charges where stay_id=v_stay.id and charge_status='active';
  select coalesce(sum(amount),0) into v_paid from public.guest_folio_payments where stay_id=v_stay.id and payment_status='confirmed';
  if v_paid + 0.009 < v_charges then
    raise exception 'CHECK-OUT BLOCKED: guest folio charges are %, confirmed folio payments are %, outstanding balance is %.',
      to_char(v_charges,'FM999999999999990.00'),to_char(v_paid,'FM999999999999990.00'),to_char(v_charges-v_paid,'FM999999999999990.00');
  end if;

  update public.guest_stays set stay_status='checked_out',actual_check_out=now(),checked_out_by=v_staff where id=v_stay.id;
  update public.reservations set reservation_status='checked_out',updated_at=now() where id=p_reservation_id;
  update public.rooms set occupancy_status='vacant',housekeeping_status='dirty' where id=v_res.room_id;
  insert into public.housekeeping_tasks(room_id,task_status,assigned_to,cleaning_notes)
  values(v_res.room_id,'dirty',null,'Created automatically after guest checkout.') returning id into v_task;
  insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
  values('guest_stay',v_stay.id::text,'update',v_auth,jsonb_build_object('stay_status','checked_out','folio_charges',v_charges,'folio_paid',v_paid,'housekeeping_task_id',v_task));
  return v_stay.id;
end;
$$;

create or replace function public.kc_clear_housekeeping_task(p_task_id uuid,p_notes text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_auth uuid:=auth.uid(); v_staff uuid; v_role text; v_task public.housekeeping_tasks%rowtype;
begin
  select id,role into v_staff,v_role from public.staff_profiles where auth_user_id=v_auth and is_active=true;
  if v_auth is null or v_role is null or v_role not in ('owner','manager') then raise exception 'Only Owner or Manager can approve room inspection.'; end if;
  select * into v_task from public.housekeeping_tasks where id=p_task_id for update;
  if not found or v_task.task_status not in ('dirty','cleaning','inspection') then raise exception 'Housekeeping task is not awaiting clearance.'; end if;
  update public.housekeeping_tasks set task_status='ready',completed_at=now(),inspected_at=now(),inspected_by=v_staff,inspection_notes=p_notes where id=p_task_id;
  update public.rooms set housekeeping_status='ready' where id=v_task.room_id and occupancy_status='vacant';
  insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
  values('housekeeping_task',p_task_id::text,'update',v_auth,jsonb_build_object('task_status','ready','room_id',v_task.room_id,'notes',p_notes));
end;
$$;

revoke all on function public.kc_create_reservation(text,text,text,text,date,date,integer,integer,text) from public,anon;
revoke all on function public.kc_submit_reservation_payment(uuid,numeric,text,text,text,text) from public,anon;
revoke all on function public.kc_review_reservation_payment(uuid,text,text) from public,anon;
revoke all on function public.kc_check_in_reservation(uuid) from public,anon;
revoke all on function public.kc_add_guest_folio_charge(uuid,text,text,numeric,numeric) from public,anon;
revoke all on function public.kc_submit_guest_folio_payment(uuid,numeric,text,text,text,text) from public,anon;
revoke all on function public.kc_review_guest_folio_payment(uuid,text,text) from public,anon;
revoke all on function public.kc_check_out_reservation(uuid) from public,anon;
revoke all on function public.kc_clear_housekeeping_task(uuid,text) from public,anon;

grant execute on function public.kc_create_reservation(text,text,text,text,date,date,integer,integer,text) to authenticated;
grant execute on function public.kc_submit_reservation_payment(uuid,numeric,text,text,text,text) to authenticated;
grant execute on function public.kc_review_reservation_payment(uuid,text,text) to authenticated;
grant execute on function public.kc_check_in_reservation(uuid) to authenticated;
grant execute on function public.kc_add_guest_folio_charge(uuid,text,text,numeric,numeric) to authenticated;
grant execute on function public.kc_submit_guest_folio_payment(uuid,numeric,text,text,text,text) to authenticated;
grant execute on function public.kc_review_guest_folio_payment(uuid,text,text) to authenticated;
grant execute on function public.kc_check_out_reservation(uuid) to authenticated;
grant execute on function public.kc_clear_housekeeping_task(uuid,text) to authenticated;

