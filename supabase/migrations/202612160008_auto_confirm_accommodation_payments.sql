-- Owner-requested policy: accommodation payments are confirmed when recorded.
-- Apply after migrations 004–007. Guest-folio payments keep their separate review flow.

with owner_actor as (
  select coalesce(auth.uid(), auth_user_id) as actor_id
  from public.staff_profiles
  where role = 'owner' and is_active and auth_user_id is not null
  order by created_at
  limit 1
), updated_payments as (
  update public.payments
  set payment_status = 'confirmed'
  where payment_status = 'pending'
    and payment_type in ('deposit','balance','settlement')
  returning id, reservation_id, amount, payment_method, received_by
)
insert into public.pms_audit_log(record_type, record_key, action, actor_id, before_data, after_data)
select
  'reservation_payment',
  p.id::text,
  'update',
  o.actor_id,
  jsonb_build_object('payment_status','pending'),
  jsonb_build_object(
    'payment_status','confirmed',
    'amount',p.amount,
    'method',p.payment_method,
    'received_by',p.received_by,
    'reason','Accommodation payments now confirm when recorded'
  )
from updated_payments p
cross join owner_actor o;

update public.reservations r
set reservation_status = 'confirmed', updated_at = now()
where r.reservation_status = 'pending'
  and coalesce((
    select sum(p.amount)
    from public.payments p
    where p.reservation_id = r.id
      and p.payment_type in ('deposit','balance','settlement')
      and p.payment_status = 'confirmed'
  ), 0) >= r.total_amount - 0.009;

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
  v_existing numeric(14,2);
  v_id uuid;
begin
  select id, role into v_staff, v_role
  from public.staff_profiles
  where auth_user_id = v_auth and is_active = true;
  if v_auth is null or v_role is null or v_role not in ('owner','manager','receptionist') then
    raise exception 'Your account is not permitted to record payments.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Payment amount must be greater than zero.';
  end if;

  select * into v_res from public.reservations where id = p_reservation_id for update;
  if not found or v_res.reservation_status not in ('pending','confirmed') then
    raise exception 'Reservation not found or no longer accepting accommodation payments.';
  end if;

  select coalesce(sum(amount),0) into v_existing
  from public.payments
  where reservation_id = p_reservation_id
    and payment_type in ('deposit','balance','settlement')
    and payment_status in ('pending','confirmed');
  if v_existing + p_amount > v_res.total_amount + 0.009 then
    raise exception 'This payment exceeds the remaining accommodation amount.';
  end if;

  v_method := case
    when lower(p_payment_method) = 'cash' then 'cash'
    when lower(p_payment_method) = 'pos' then 'pos'
    when lower(p_payment_method) in ('moniepoint','money_point_transfer') then 'money_point_transfer'
    when lower(p_payment_method) in ('transfer','bank transfer','bt') then 'transfer'
    else null
  end;
  if v_method is null then raise exception 'Choose Cash, POS, Moniepoint or BT transfer.'; end if;
  if v_method in ('transfer','money_point_transfer') and coalesce(p_transfer_channel,'') not in ('Moniepoint','BT') then
    raise exception 'Select Moniepoint or BT as the transfer channel.';
  end if;
  if v_method not in ('transfer','money_point_transfer') and nullif(trim(p_transfer_channel),'') is not null then
    raise exception 'Transfer channel is only valid for bank transfers.';
  end if;

  insert into public.payments(
    reservation_id, payment_type, payment_method, amount, payment_status,
    transaction_reference, payment_notes, received_by
  ) values (
    p_reservation_id,
    case when v_existing = 0 then 'deposit' else 'balance' end,
    v_method,
    p_amount,
    'confirmed',
    nullif(trim(p_payment_reference),''),
    concat_ws(' | ', nullif(trim(p_notes),''), case when p_transfer_channel is not null then 'Channel: ' || p_transfer_channel end),
    v_staff
  ) returning id into v_id;

  if v_existing + p_amount >= v_res.total_amount - 0.009 then
    update public.reservations
    set reservation_status = 'confirmed', updated_at = now()
    where id = p_reservation_id;
  end if;

  insert into public.pms_audit_log(record_type, record_key, action, actor_id, after_data)
  values (
    'reservation_payment', v_id::text, 'insert', v_auth,
    jsonb_build_object(
      'reservation_id',p_reservation_id,
      'amount',p_amount,
      'method',v_method,
      'status','confirmed',
      'confirmation','automatic'
    )
  );
  return v_id;
end;
$$;

