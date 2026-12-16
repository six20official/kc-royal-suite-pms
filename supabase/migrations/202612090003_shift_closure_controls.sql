-- K&C Royal Suite PMS — central shift closure control
-- Additive only: no existing payment, guest, staff, or shift-history rows are deleted.
-- Apply AFTER 202612090002_kc_role_permissions.sql.

create table if not exists public.pms_shift_closures (
  id uuid primary key default gen_random_uuid(),
  shift_id text not null unique,
  staff_profile_id uuid not null references public.staff_profiles(id) on delete restrict,
  closed_by uuid not null references auth.users(id) on delete restrict,
  opened_at timestamptz,
  closed_at timestamptz not null default now(),
  transaction_count integer not null default 0 check (transaction_count >= 0),
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.pms_shift_closures enable row level security;

drop policy if exists "staff and auditors read shift closures" on public.pms_shift_closures;
create policy "staff and auditors read shift closures"
on public.pms_shift_closures
for select to authenticated
using (
  public.kc_current_role() in ('owner','manager','auditor')
  or closed_by = auth.uid()
);

-- No direct INSERT, UPDATE, or DELETE policy is provided.
-- Shift closure must go through the validation RPC below.
grant select on public.pms_shift_closures to authenticated;

create or replace function public.kc_close_shift(
  p_shift_id text,
  p_opened_at timestamptz default null,
  p_summary jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_staff_profile_id uuid;
  v_existing_id uuid;
  v_unsettled_count integer := 0;
  v_outstanding numeric(14,2) := 0;
  v_closure_id uuid;
  v_transaction_count integer := 0;
begin
  if v_user is null then
    raise exception 'You must be signed in to close a shift.';
  end if;

  perform pg_advisory_xact_lock(7102026, hashtext('kc_pms_shift_closure'));

  select sp.role, sp.id
    into v_role, v_staff_profile_id
  from public.staff_profiles sp
  where sp.auth_user_id = v_user
    and sp.is_active = true
  limit 1;

  if v_role not in ('owner','manager','receptionist') or v_role is null then
    raise exception 'Your account is not permitted to close shifts.';
  end if;

  if nullif(trim(p_shift_id), '') is null then
    raise exception 'A valid shift ID is required.';
  end if;

  if p_summary is null or jsonb_typeof(p_summary) <> 'object' then
    raise exception 'Shift summary must be a JSON object.';
  end if;

  -- Idempotency: a retry for an already-closed shift returns its original closure.
  select id into v_existing_id
  from public.pms_shift_closures
  where shift_id = trim(p_shift_id);

  if v_existing_id is not null then
    return v_existing_id;
  end if;

  -- The central check expects synced payment rows to use record_type='payment'
  -- and settlement rows to use record_type='settlement'. A room-charge payment
  -- is considered settled only when its stored balance is zero.
  with bills as (
    select
      coalesce(nullif(r.payload->>'receipt',''), r.record_key) as receipt_key,
      case
        when coalesce(r.payload->>'balance','') ~ '^-?[0-9]+([.][0-9]+)?$'
          then greatest((r.payload->>'balance')::numeric, 0)
        when coalesce(r.payload->>'total','') ~ '^-?[0-9]+([.][0-9]+)?$'
          and coalesce(r.payload->>'paid','') ~ '^-?[0-9]+([.][0-9]+)?$'
          then greatest((r.payload->>'total')::numeric - (r.payload->>'paid')::numeric, 0)
        else 0
      end as original_balance
    from public.pms_records r
    where r.record_type = 'payment'
  ),
  paid_later as (
    select
      r.payload->>'settlementOf' as receipt_key,
      sum(
        case
          when coalesce(r.payload->>'amount','') ~ '^-?[0-9]+([.][0-9]+)?$'
            then greatest((r.payload->>'amount')::numeric, 0)
          when coalesce(r.payload->>'paid','') ~ '^-?[0-9]+([.][0-9]+)?$'
            then greatest((r.payload->>'paid')::numeric, 0)
          else 0
        end
      ) as settled_amount
    from public.pms_records r
    where r.record_type = 'settlement'
      and nullif(r.payload->>'settlementOf','') is not null
    group by r.payload->>'settlementOf'
  ),
  due as (
    select b.receipt_key,
           greatest(b.original_balance - coalesce(s.settled_amount, 0), 0) as balance
    from bills b
    left join paid_later s on s.receipt_key = b.receipt_key
  )
  select count(*) filter (where balance > 0.009),
         coalesce(sum(balance), 0)
    into v_unsettled_count, v_outstanding
  from due;

  if v_unsettled_count > 0 then
    raise exception 'Shift cannot close: % guest bill(s) remain unsettled, total outstanding %.',
      v_unsettled_count, to_char(v_outstanding, 'FM999999999999990.00');
  end if;

  if coalesce(p_summary->>'transactionCount','') ~ '^[0-9]+$' then
    v_transaction_count := (p_summary->>'transactionCount')::integer;
  end if;

  insert into public.pms_shift_closures (
    shift_id, staff_profile_id, closed_by, opened_at,
    transaction_count, summary
  )
  values (
    trim(p_shift_id), v_staff_profile_id, v_user, p_opened_at,
    v_transaction_count, p_summary
  )
  returning id into v_closure_id;

  insert into public.pms_audit_log (
    record_type, record_key, action, actor_id, after_data
  )
  values (
    'shift',
    trim(p_shift_id),
    'insert',
    v_user,
    jsonb_build_object(
      'closure_id', v_closure_id,
      'shift_id', trim(p_shift_id),
      'staff_profile_id', v_staff_profile_id,
      'closed_by', v_user,
      'opened_at', p_opened_at,
      'closed_at', now(),
      'transaction_count', v_transaction_count,
      'summary', p_summary
    )
  );

  return v_closure_id;
end;
$$;

revoke all on function public.kc_close_shift(text, timestamptz, jsonb) from public;
revoke all on function public.kc_close_shift(text, timestamptz, jsonb) from anon;
grant execute on function public.kc_close_shift(text, timestamptz, jsonb) to authenticated;
