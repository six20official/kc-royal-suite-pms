-- Store optional guest home address and emergency contact details with the guest profile.
-- Existing guest rows are preserved. Personal contact details are not copied into the audit log.

alter table public.guests
  add column if not exists home_address text,
  add column if not exists emergency_contact_name text,
  add column if not exists emergency_contact_phone text,
  add column if not exists emergency_contact_relationship text;

-- Replace the existing RPC signature so the browser can submit the additional guest details.
drop function if exists public.kc_create_reservation(text,text,text,text,date,date,integer,integer,text);

create function public.kc_create_reservation(
  p_reservation_code text,
  p_guest_name text,
  p_guest_phone text,
  p_room_number text,
  p_checkin_date date,
  p_checkout_date date,
  p_adults integer default 1,
  p_children integer default 0,
  p_notes text default null,
  p_guest_address text default null,
  p_emergency_contact_name text default null,
  p_emergency_contact_phone text default null,
  p_emergency_contact_relationship text default null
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
  if p_checkin_date < (now() at time zone 'Africa/Lagos')::date then
    raise exception 'A reservation cannot start in the past.';
  end if;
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

  insert into public.guests(
    guest_code,full_name,phone,home_address,
    emergency_contact_name,emergency_contact_phone,emergency_contact_relationship
  ) values (
    'G-' || upper(substr(gen_random_uuid()::text,1,12)),
    trim(p_guest_name),
    nullif(trim(p_guest_phone),''),
    nullif(trim(p_guest_address),''),
    nullif(trim(p_emergency_contact_name),''),
    nullif(trim(p_emergency_contact_phone),''),
    nullif(trim(p_emergency_contact_relationship),'')
  ) returning id into v_guest;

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

revoke all on function public.kc_create_reservation(text,text,text,text,date,date,integer,integer,text,text,text,text,text) from public,anon;
grant execute on function public.kc_create_reservation(text,text,text,text,date,date,integer,integer,text,text,text,text,text) to authenticated;

