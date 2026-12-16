-- Noon auto check-out and "Retain" (extend stay). Apply once, after 004.

create or replace function public.kc_retain_stay(
  p_reservation_id uuid, p_new_checkout date, p_payment_method text default null,
  p_transfer_channel text default null, p_reference text default null)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_auth uuid := auth.uid(); v_staff uuid; v_role text;
  v_res public.reservations%rowtype; v_total numeric(14,2); v_recorded numeric(14,2);
  v_due numeric(14,2); v_method text;
begin
  select id, role into v_staff, v_role from public.staff_profiles where auth_user_id = v_auth and is_active;
  if v_role is null or v_role not in ('owner','manager','receptionist') then raise exception 'Not permitted to retain guests.'; end if;
  select * into v_res from public.reservations where id = p_reservation_id for update;
  if not found or v_res.reservation_status <> 'checked_in' then raise exception 'Only an in-house guest can be retained.'; end if;
  if p_new_checkout is null or p_new_checkout < v_res.check_out_date
     or ((p_new_checkout::timestamp + time '12:00') at time zone 'Africa/Lagos') <= now() then
    raise exception 'Choose a check-out date that has not passed.';
  end if;
  perform pg_advisory_xact_lock(hashtext('kc_room_' || v_res.room_id::text));
  if exists (select 1 from public.reservations r where r.room_id = v_res.room_id and r.id <> v_res.id
      and r.reservation_status in ('pending','confirmed','checked_in')
      and daterange(r.check_in_date, r.check_out_date, '[)') && daterange(v_res.check_out_date, p_new_checkout, '[)')) then
    raise exception 'The room is already booked for those extra nights.';
  end if;
  v_total := v_res.total_amount + round(v_res.nightly_rate * (p_new_checkout - v_res.check_out_date), 2);
  select coalesce(sum(amount),0) into v_recorded from public.payments where reservation_id = v_res.id
    and payment_type in ('deposit','balance','settlement') and payment_status in ('pending','confirmed');
  v_due := greatest(v_total - v_recorded, 0);
  if v_due > 0 then
    v_method := case when p_payment_method in ('cash','pos','transfer','money_point_transfer') then p_payment_method end;
    if v_method is null then raise exception 'A payment mode is required.'; end if;
    if v_method in ('transfer','money_point_transfer') and coalesce(p_transfer_channel,'') not in ('Moniepoint','BT') then
      raise exception 'Select Moniepoint or BT.';
    end if;
    insert into public.payments(reservation_id,payment_type,payment_method,amount,payment_status,transaction_reference,payment_notes,received_by)
    values (v_res.id,'balance',v_method,v_due,case when v_method='cash' then 'confirmed' else 'pending' end,
      nullif(trim(p_reference),''),concat_ws(' | ','Stay retained','Channel: '||p_transfer_channel),v_staff);
  end if;
  -- Stay first: the check-in payment trigger still sees the old total here.
  update public.guest_stays set expected_check_out = ((p_new_checkout::timestamp + time '12:00') at time zone 'Africa/Lagos')
    where reservation_id = v_res.id and stay_status = 'checked_in';
  update public.reservations set check_out_date = p_new_checkout, total_amount = v_total, updated_at = now() where id = v_res.id;
  insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
  values ('guest_stay',v_res.id::text,'update',v_auth,
    jsonb_build_object('retained_until',p_new_checkout,'amount_recorded',v_due,'method',v_method));
  return v_due;
end $$;

-- Checks out fully paid guests once noon has passed. Guests who owe stay in-house as overdue.
create or replace function public.kc_auto_checkout()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare s record;
begin
  for s in
    select gs.id, gs.reservation_id, gs.room_id, sp.auth_user_id
    from public.guest_stays gs
    join public.reservations r on r.id = gs.reservation_id
    join public.staff_profiles sp on sp.id = gs.checked_in_by
    where gs.stay_status = 'checked_in' and gs.expected_check_out <= now()
      and (select coalesce(sum(amount),0) from public.payments p where p.reservation_id = r.id
           and p.payment_status='confirmed' and p.payment_type in ('deposit','balance','settlement')) >= r.total_amount - 0.009
      and (select coalesce(sum(amount),0) from public.guest_folio_payments f where f.stay_id = gs.id and f.payment_status='confirmed')
          >= (select coalesce(sum(total_amount),0) from public.guest_folio_charges c where c.stay_id = gs.id and c.charge_status='active') - 0.009
    for update of gs skip locked
  loop
    update public.guest_stays set stay_status='checked_out', actual_check_out=now() where id = s.id;
    update public.reservations set reservation_status='checked_out', updated_at=now() where id = s.reservation_id;
    update public.rooms set occupancy_status='vacant', housekeeping_status='dirty' where id = s.room_id;
    insert into public.housekeeping_tasks(room_id,task_status,cleaning_notes) values (s.room_id,'dirty','Automatic noon check-out.');
    insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
    values ('guest_stay',s.id::text,'update',s.auth_user_id,jsonb_build_object('stay_status','checked_out','automatic',true));
  end loop;
end $$;

revoke all on function public.kc_retain_stay(uuid,date,text,text,text) from public, anon;
grant execute on function public.kc_retain_stay(uuid,date,text,text,text) to authenticated;
revoke all on function public.kc_auto_checkout() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('kc-auto-checkout', '*/5 * * * *', 'select public.kc_auto_checkout()');
