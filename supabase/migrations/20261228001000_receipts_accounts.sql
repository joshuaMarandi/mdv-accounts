-- Receipts, payment accounts and the company P.O. Box.
--  * companies.po_box: printed on the company seal (and with the address).
--  * money_accounts: the account holder's name and one default account; an account that has money records
--    cannot be removed, only made inactive. Settings > Payment accounts manages them.
--  * payments: the account the money went into is filled from the default when not given; a confirmed
--    payment gets a public link (its receipt, no sign-in).
--  * receipt_lines(): each paid invoice with what this payment put on it and what was still owed after it.
--  * public_receipt(): the receipt from its link.

-- ---------------------------------------------------------------------------
-- Company: P.O. Box
-- ---------------------------------------------------------------------------
alter table public.companies add column if not exists po_box text;

-- ---------------------------------------------------------------------------
-- Payment accounts
-- ---------------------------------------------------------------------------
alter table public.money_accounts add column if not exists account_name text;
alter table public.money_accounts add column if not exists is_default boolean not null default false;
create unique index if not exists money_accounts_default_idx on public.money_accounts (company_id) where is_default and deleted_at is null;

insert into public.resources (key, parent_key, name, label_prefix, path, icon, sort_order) values
  ('settings.payment_accounts', 'settings', 'Payment accounts', null, '/settings/payment-accounts', null, 903)
on conflict (key) do update set parent_key = excluded.parent_key, name = excluded.name, path = excluded.path, sort_order = excluded.sort_order;

-- One default per company; an inactive or removed account is never the default. An account that has
-- payments (or expenses or transfers) cannot be removed.
create or replace function public.money_accounts_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.deleted_at is not null and old.deleted_at is null then
    if exists (select 1 from public.payments where account_id = new.id and deleted_at is null)
       or exists (select 1 from public.expenses where account_id = new.id and deleted_at is null)
       or exists (select 1 from public.transfers where (from_account_id = new.id or to_account_id = new.id) and deleted_at is null) then
      raise exception 'This account has payments. Make it inactive instead.' using errcode = '23514', hint = 'account_in_use';
    end if;
  end if;
  if new.deleted_at is not null or not new.active then
    new.is_default := false;
  end if;
  if new.is_default and (tg_op = 'INSERT' or not old.is_default) then
    update public.money_accounts set is_default = false
    where company_id = new.company_id and id <> new.id and is_default;
  end if;
  return new;
end;
$$;
drop trigger if exists money_accounts_guard on public.money_accounts;
create trigger money_accounts_guard before insert or update on public.money_accounts for each row execute function public.money_accounts_guard();

-- Add or change a payment account (Settings > Payment accounts).
create or replace function public.save_payment_account(p_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_co uuid := public.my_company_id();
  v_id uuid;
  v_kind text := coalesce(nullif(p ->> 'kind', ''), 'bank');
  v_name text := nullif(trim(p ->> 'name'), '');
begin
  if v_co is null or not public.has_permission('settings.payment_accounts', case when p_id is null then 'create' else 'edit' end::public.permission_action) then
    raise exception 'You may not change payment accounts' using errcode = '42501', hint = 'permission_denied';
  end if;
  if v_name is null then
    raise exception 'Enter the account name' using errcode = '23514', hint = 'name_required';
  end if;
  if v_kind not in ('bank', 'mobile_money', 'cash') then
    raise exception 'Choose the type' using errcode = '23514', hint = 'bad_kind';
  end if;
  if p_id is null then
    insert into public.money_accounts (company_id, name, kind, bank_name, account_name, number, currency, active, is_default, created_by)
    values (v_co, v_name, v_kind, nullif(trim(p ->> 'bank_name'), ''), nullif(trim(p ->> 'account_name'), ''), nullif(trim(p ->> 'number'), ''),
      coalesce(nullif(p ->> 'currency', ''), 'TZS'), coalesce((p ->> 'active')::boolean, true), coalesce((p ->> 'is_default')::boolean, false), auth.uid())
    returning id into v_id;
  else
    update public.money_accounts set name = v_name, kind = v_kind,
      account_name = nullif(trim(p ->> 'account_name'), ''), number = nullif(trim(p ->> 'number'), ''),
      currency = coalesce(nullif(p ->> 'currency', ''), currency),
      active = coalesce((p ->> 'active')::boolean, active), is_default = coalesce((p ->> 'is_default')::boolean, is_default),
      updated_at = now(), updated_by = auth.uid()
    where id = p_id and company_id = v_co and deleted_at is null
    returning id into v_id;
    if v_id is null then
      raise exception 'Account not found' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;
  return v_id;
end;
$$;
grant execute on function public.save_payment_account(uuid, jsonb) to authenticated;

-- Remove a payment account that has never been used.
create or replace function public.remove_payment_account(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_company_id() is null or not public.has_permission('settings.payment_accounts', 'delete') then
    raise exception 'You may not remove payment accounts' using errcode = '42501', hint = 'permission_denied';
  end if;
  update public.money_accounts set deleted_at = now(), updated_by = auth.uid()
  where id = p_id and company_id = public.my_company_id() and deleted_at is null;
  if not found then
    raise exception 'Account not found' using errcode = 'P0002', hint = 'not_found';
  end if;
end;
$$;
grant execute on function public.remove_payment_account(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Payments: the default account, and the receipt's public link
-- ---------------------------------------------------------------------------
alter table public.payments add column if not exists public_token text;
create unique index if not exists payments_public_token_idx on public.payments (public_token) where public_token is not null;

create or replace function public.payments_receipt_fill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Into account: the company's default when none is given.
  if new.account_id is null then
    select id into new.account_id from public.money_accounts
    where company_id = new.company_id and is_default and active and deleted_at is null;
  end if;
  -- The link is made by the system only.
  if tg_op = 'INSERT' then
    new.public_token := null;
  elsif new.public_token is distinct from old.public_token and coalesce(current_setting('mdv.system', true), 'off') <> 'on' then
    new.public_token := old.public_token;
  end if;
  if new.public_token is null and new.status = 'confirmed' and new.receipt_number is not null then
    new.public_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  end if;
  return new;
end;
$$;
drop trigger if exists payments_receipt_fill on public.payments;
create trigger payments_receipt_fill before insert or update on public.payments for each row execute function public.payments_receipt_fill();

-- Links for the receipts already given.
do $$
begin
  perform set_config('mdv.system', 'on', true);
  update public.payments set public_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
  where public_token is null and status = 'confirmed' and receipt_number is not null;
  perform set_config('mdv.system', 'off', true);
end $$;

-- ---------------------------------------------------------------------------
-- The receipt's lines: each paid invoice, what this payment put on it, and what was still owed after
-- this payment (counting confirmed payments up to this one, by date, then by when they were recorded).
-- Runs with the caller's rights (row security applies).
-- ---------------------------------------------------------------------------
create or replace function public.receipt_lines(p_payment uuid)
returns jsonb language sql stable set search_path = public as $$
  with me as (select id, payment_date, created_at from public.payments where id = p_payment),
  al as (
    select a.invoice_id, sum(a.amount) as amount from public.allocations a
    where a.payment_id = p_payment and a.deleted_at is null group by a.invoice_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'invoice_id', d.id, 'number', d.number, 'public_token', d.public_token, 'amount', al.amount,
      'outstanding', greatest(0, round(d.total - d.credited_total - (
        select coalesce(sum(a2.amount), 0) from public.allocations a2 join public.payments p2 on p2.id = a2.payment_id
        where a2.invoice_id = d.id and a2.deleted_at is null and p2.deleted_at is null
          and (p2.id = me.id or (p2.status = 'confirmed' and (p2.payment_date, p2.created_at) <= (me.payment_date, me.created_at)))
      ), 2)))
    order by d.issue_date, d.number), '[]'::jsonb)
  from al join public.documents d on d.id = al.invoice_id cross join me;
$$;
grant execute on function public.receipt_lines(uuid) to authenticated, service_role;

-- The receipt from its link (no sign-in): the payment, the customer, the company, the lines, the
-- director's signature and the company seal.
create or replace function public.public_receipt(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p public.payments;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into p from public.payments where public_token = p_token and deleted_at is null and status = 'confirmed';
  if p.id is null then return null; end if;
  return jsonb_build_object(
    'payment', jsonb_build_object('id', p.id, 'company_id', p.company_id, 'receipt_number', p.receipt_number, 'payment_date', p.payment_date, 'amount', p.amount,
      'currency', p.currency, 'method', p.method, 'reference', p.reference, 'unallocated', p.unallocated, 'status', p.status),
    'lines', public.receipt_lines(p.id),
    'customer', (select jsonb_build_object('name', c.name, 'tin', c.tin, 'vrn', c.vrn, 'address', c.address, 'city', c.city, 'email', c.email, 'phone', c.phone) from public.customers c where c.id = p.customer_id),
    'company', (select to_jsonb(co) - 'settings' from public.companies co where co.id = p.company_id),
    'signer', (select jsonb_build_object('name', cd.name, 'signature', cd.signature_image, 'seal', cd.seal_image) from public.company_director cd where cd.company_id = p.company_id));
end;
$$;
grant execute on function public.public_receipt(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The public view of a document: the company seal also goes with delivery notes (under the items).
-- ---------------------------------------------------------------------------
create or replace function public.public_document(p_token text, p_via text default null, p_recipient uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into d from public.documents where public_token = p_token and deleted_at is null;
  if d.id is null then return null; end if;
  perform public.record_document_view(d.id, coalesce(p_via, 'link'), p_recipient);
  return jsonb_build_object(
    'document', to_jsonb(d) - 'internal_note' - 'public_token' - 'delivery_signature' - 'action_token',
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.seq) from public.document_lines l where l.document_id = d.id and l.deleted_at is null), '[]'::jsonb),
    'customer', (select jsonb_build_object('name', c.name, 'tin', c.tin, 'vrn', c.vrn, 'address', c.address, 'city', c.city, 'email', c.email, 'phone', c.phone) from public.customers c where c.id = d.customer_id),
    'company', (select to_jsonb(co) - 'settings' || jsonb_build_object('payment_details', co.settings -> 'payment_details') from public.companies co where co.id = d.company_id),
    'project', (select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'logo_url', p.logo_url) from public.projects p where p.id = d.project_id),
    'source', (select jsonb_build_object('type', s.type, 'number', s.number) from public.documents s where s.id = d.source_document_id),
    'signer', (select jsonb_build_object('name', cd.name, 'job_title', null, 'signature', cd.signature_image, 'signed_at', null,
        'seal', case when d.type in ('invoice', 'delivery_note') then cd.seal_image end)
      from public.company_director cd where cd.company_id = d.company_id));
end;
$$;
grant execute on function public.public_document(text, text, uuid) to anon, authenticated;
