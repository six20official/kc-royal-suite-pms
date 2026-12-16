-- Apply once, after 006.
-- 1. Nobody can be checked out (manually or automatically) while room money is unconfirmed.
create or replace function public.kc_guard_checkout() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if old.stay_status = 'checked_in' and new.stay_status = 'checked_out' and
     (select coalesce(sum(amount),0) from public.payments where reservation_id = new.reservation_id
        and payment_status = 'confirmed' and payment_type in ('deposit','balance','settlement'))
     < (select total_amount from public.reservations where id = new.reservation_id) - 0.009 then
    raise exception 'CHECK-OUT BLOCKED: room payment is not fully confirmed.';
  end if;
  return new;
end $$;
drop trigger if exists kc_guard_checkout on public.guest_stays;
create trigger kc_guard_checkout before update on public.guest_stays for each row execute function public.kc_guard_checkout();

-- 2. Correct a wrong folio charge (kept in history).
create or replace function public.kc_void_folio_charge(p_charge_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_staff uuid; v_charge public.guest_folio_charges%rowtype; v_left numeric; v_paid numeric;
begin
  select id into v_staff from public.staff_profiles where auth_user_id = auth.uid() and is_active and role in ('owner','manager');
  if v_staff is null then raise exception 'Only Owner or Manager can void charges.'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'A reason is required.'; end if;
  select * into v_charge from public.guest_folio_charges where id = p_charge_id;
  if not found then raise exception 'Charge not found.'; end if;
  perform 1 from public.guest_stays where id = v_charge.stay_id and stay_status = 'checked_in' for update;
  if not found then raise exception 'Guest stay is not active.'; end if;
  select coalesce(sum(total_amount),0) into v_left from public.guest_folio_charges where stay_id = v_charge.stay_id and charge_status = 'active' and id <> p_charge_id;
  select coalesce(sum(amount),0) into v_paid from public.guest_folio_payments where stay_id = v_charge.stay_id and payment_status in ('pending','confirmed');
  if v_paid > v_left + 0.009 then raise exception 'This charge already has payment against it.'; end if;
  update public.guest_folio_charges set charge_status='voided', voided_by=v_staff, voided_at=now(), void_reason=trim(p_reason)
    where id = p_charge_id and charge_status = 'active';
  if not found then raise exception 'Charge is already voided.'; end if;
  insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
  values ('guest_folio_charge',p_charge_id::text,'update',auth.uid(),jsonb_build_object('voided',true,'reason',p_reason));
end $$;

-- 3. Cancel a mistaken or no-show booking so the room is free again.
create or replace function public.kc_cancel_reservation(p_reservation_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.staff_profiles where auth_user_id = auth.uid() and is_active and role in ('owner','manager'))
    then raise exception 'Only Owner or Manager can cancel reservations.'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'A reason is required.'; end if;
  perform 1 from public.reservations where id = p_reservation_id and reservation_status in ('pending','confirmed') for update;
  if not found then raise exception 'Only a booking not yet checked in can be cancelled.'; end if;
  if exists (select 1 from public.payments where reservation_id = p_reservation_id and payment_status in ('pending','confirmed'))
    then raise exception 'This booking has money recorded. Resolve the refund or rejection first.'; end if;
  update public.reservations set reservation_status='cancelled', updated_at=now() where id = p_reservation_id;
  insert into public.pms_audit_log(record_type,record_key,action,actor_id,after_data)
  values ('reservation',p_reservation_id::text,'update',auth.uid(),jsonb_build_object('status','cancelled','reason',p_reason));
end $$;

revoke all on function public.kc_void_folio_charge(uuid,text), public.kc_cancel_reservation(uuid,text) from public, anon;
grant execute on function public.kc_void_folio_charge(uuid,text), public.kc_cancel_reservation(uuid,text) to authenticated;

-- 4. Apply the check-in payment rule only at check-in, so a retained guest can pay again.
create or replace function public.validate_guest_checkin_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_due numeric(14,2);
  v_paid numeric(14,2);
begin
  if tg_op = 'UPDATE' then
    if old.stay_status = 'checked_in' then return new; end if;
  end if;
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
