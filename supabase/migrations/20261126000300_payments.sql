-- MDV Accounts, phase 3: money accounts, payments (pending, confirmed, rejected) with receipts,
-- allocation to invoices, advances and overpayments as customer credit, credit notes applied to
-- invoices, write-offs, balances, aging and statements. Attachments (proof of payment, receipts).

insert into public.resources (key, parent_key, name, label_prefix, path, icon, sort_order) values
  ('payments', null, 'Payments', '2', null, 'wallet', 200),
  ('payments.received', 'payments', 'Payments received', null, '/payments', null, 201),
  ('payments.balances', 'payments', 'Customer balances', null, '/payments/balances', null, 202),
  ('funds', null, 'Funds', '4', null, 'bar-chart-3', 400),
  ('funds.accounts', 'funds', 'Money accounts', null, '/funds/accounts', null, 405)
on conflict (key) do update set parent_key = excluded.parent_key, name = excluded.name, label_prefix = excluded.label_prefix, path = excluded.path, icon = excluded.icon, sort_order = excluded.sort_order;

-- ---------------------------------------------------------------------------
-- Money accounts: bank accounts, mobile money wallets, cash
-- ---------------------------------------------------------------------------
create table public.money_accounts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  project_id uuid references public.projects(id),   -- null: shared by all projects
  name text not null,
  kind text not null default 'bank' check (kind in ('bank', 'mobile_money', 'cash')),
  bank_name text,
  number text,
  currency text not null default 'TZS' check (currency in ('TZS', 'USD')),
  opening_balance numeric(14,2) not null default 0,
  opening_date date not null default current_date,
  show_on_documents boolean not null default true,   -- printed as payment details
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
select public.apply_standard_table('money_accounts', 'funds.accounts');
-- Whoever records payments picks an account.
drop policy if exists money_accounts_select on public.money_accounts;
create policy money_accounts_select on public.money_accounts for select to authenticated
  using (deleted_at is null and company_id = public.my_company_id()
    and (public.has_permission('funds.accounts', 'view') or public.has_permission('payments.received', 'create') or public.has_permission('funds', 'create')));

-- ---------------------------------------------------------------------------
-- Payments and allocations
-- ---------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  project_id uuid not null references public.projects(id),
  customer_id uuid not null references public.customers(id),
  payment_date date not null default current_date,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'TZS' check (currency in ('TZS', 'USD')),
  fx_rate numeric(14,6) not null default 1 check (fx_rate > 0),
  amount_tzs numeric(14,2) generated always as (round(amount * fx_rate, 2)) stored,
  method text not null check (method in ('bank', 'mpesa', 'tigopesa', 'airtel', 'halopesa', 'cash', 'cheque', 'card', 'other')),
  reference text,              -- bank or mobile money transaction id
  account_id uuid references public.money_accounts(id),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  rejection_reason text,
  confirmed_at timestamptz,
  confirmed_by uuid,
  receipt_number text,
  source text not null default 'manual' check (source in ('manual', 'customer', 'api')),
  notes text,
  allocated_total numeric(14,2) not null default 0,  -- trigger maintained (all live allocations)
  unallocated numeric(14,2) generated always as (amount - allocated_total) stored,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create unique index payments_receipt_idx on public.payments (company_id, receipt_number) where receipt_number is not null;
create index payments_customer_idx on public.payments (customer_id) where deleted_at is null;
create index payments_date_idx on public.payments (company_id, payment_date desc) where deleted_at is null;

create table public.allocations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  invoice_id uuid not null references public.documents(id),
  payment_id uuid references public.payments(id),
  credit_note_id uuid references public.documents(id),
  amount numeric(14,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz,
  check ((payment_id is null) <> (credit_note_id is null))
);
create index allocations_invoice_idx on public.allocations (invoice_id) where deleted_at is null;
create index allocations_payment_idx on public.allocations (payment_id) where deleted_at is null;
create index allocations_credit_idx on public.allocations (credit_note_id) where deleted_at is null;

select public.apply_standard_table('payments', 'payments.received');
create trigger allocations_audit_fields before insert or update on public.allocations for each row execute function public.set_audit_fields();
create trigger allocations_audit after insert or update on public.allocations for each row execute function public.audit_row();
create trigger allocations_no_delete before delete on public.allocations for each row when (current_setting('mdv.allow_delete', true) is distinct from 'on') execute function public.refuse_hard_delete();
alter table public.allocations enable row level security;
create policy allocations_select on public.allocations for select to authenticated
  using (deleted_at is null and company_id = public.my_company_id() and exists (select 1 from public.documents d where d.id = invoice_id));
grant select on public.allocations to authenticated;
grant all on public.allocations to service_role;

alter table public.message_outbox add column if not exists payment_id uuid references public.payments(id);

-- Payment rows change through the functions below once confirmed or rejected.
create or replace function public.payments_rules()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and current_setting('mdv.system', true) is distinct from 'on' then
    if new.status is distinct from old.status or new.receipt_number is distinct from old.receipt_number or new.allocated_total is distinct from old.allocated_total then
      raise exception 'Use the payment actions to confirm or reject it' using errcode = '42501', hint = 'use_rpc';
    end if;
    if old.status <> 'pending' and (new.amount, new.currency, new.fx_rate, new.customer_id, new.payment_date, new.project_id) is distinct from (old.amount, old.currency, old.fx_rate, old.customer_id, old.payment_date, old.project_id) then
      raise exception 'A % payment cannot be changed', old.status using errcode = '23514', hint = 'payment_locked';
    end if;
  end if;
  if tg_op = 'INSERT' and new.status <> 'pending' and current_setting('mdv.system', true) is distinct from 'on' then
    raise exception 'A new payment starts as pending' using errcode = '23514', hint = 'illegal_transition';
  end if;
  return new;
end;
$$;
create trigger payments_rules before insert or update on public.payments for each row execute function public.payments_rules();

-- An invoice's paid and credited totals, and its status, from its live allocations.
create or replace function public.recompute_invoice(p_invoice uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_paid numeric;
  v_credit numeric;
  d public.documents;
  v_status text;
begin
  select * into d from public.documents where id = p_invoice for update;
  if d.type <> 'invoice' then return; end if;
  select coalesce(sum(a.amount) filter (where a.payment_id is not null and p.status = 'confirmed'), 0),
         coalesce(sum(a.amount) filter (where a.credit_note_id is not null), 0)
    into v_paid, v_credit
  from public.allocations a left join public.payments p on p.id = a.payment_id
  where a.invoice_id = p_invoice and a.deleted_at is null;
  v_status := d.status;
  if d.status in ('sent', 'partly_paid', 'paid') then
    v_status := case when d.total - v_paid - v_credit <= 0.004 and d.total > 0 then 'paid' when v_paid + v_credit > 0 then 'partly_paid' else 'sent' end;
  end if;
  perform set_config('mdv.system', 'on', true);
  update public.documents set paid_total = v_paid, credited_total = v_credit, status = v_status where id = p_invoice;
  perform set_config('mdv.system', 'off', true);
  if v_status = 'paid' and d.status <> 'paid' then
    perform public.document_event(p_invoice, 'paid');
  elsif v_status <> d.status then
    perform public.document_event(p_invoice, v_status);
  end if;
end;
$$;

create or replace function public.recompute_payment(p_payment uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('mdv.system', 'on', true);
  update public.payments p set allocated_total = coalesce((select sum(amount) from public.allocations a where a.payment_id = p.id and a.deleted_at is null), 0)
  where p.id = p_payment;
  perform set_config('mdv.system', 'off', true);
end;
$$;

-- A credit note is applied when nothing of it is left.
create or replace function public.recompute_credit_note(p_cn uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_used numeric;
  d public.documents;
begin
  select * into d from public.documents where id = p_cn;
  if d.type <> 'credit_note' or d.status not in ('approved', 'applied') then return; end if;
  select coalesce(sum(amount), 0) into v_used from public.allocations where credit_note_id = p_cn and deleted_at is null;
  perform set_config('mdv.system', 'on', true);
  update public.documents set status = case when d.total - v_used <= 0.004 then 'applied' else 'approved' end,
    paid_total = v_used   -- for a credit note: how much of it is used
  where id = p_cn;
  perform set_config('mdv.system', 'off', true);
end;
$$;

-- What can be allocated, checked under lock: same customer and currency; never more than the payment
-- (or credit note) has left nor more than the invoice still owes.
create or replace function public.allocations_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  inv public.documents;
  pay public.payments;
  cn public.documents;
  v_owed numeric;
  v_left numeric;
begin
  if tg_op = 'UPDATE' then
    if new.deleted_at is not null and old.deleted_at is null then return new; end if;
    if (new.amount, new.invoice_id, new.payment_id, new.credit_note_id) is distinct from (old.amount, old.invoice_id, old.payment_id, old.credit_note_id) then
      raise exception 'An allocation is not changed; remove it and allocate again' using errcode = '23514', hint = 'allocation_fixed';
    end if;
    return new;
  end if;
  select * into inv from public.documents where id = new.invoice_id and deleted_at is null for update;
  if inv.type is distinct from 'invoice' or inv.status not in ('sent', 'partly_paid', 'paid') then
    raise exception 'Only a sent invoice can be paid' using errcode = '23514', hint = 'invoice_not_open';
  end if;
  -- What the invoice still owes, counting allocations of pending payments too.
  select inv.total - coalesce(sum(a.amount), 0) into v_owed from public.allocations a left join public.payments p on p.id = a.payment_id
  where a.invoice_id = inv.id and a.deleted_at is null and (a.credit_note_id is not null or p.status in ('pending', 'confirmed'));
  if new.payment_id is not null then
    select * into pay from public.payments where id = new.payment_id and deleted_at is null for update;
    if pay.id is null or pay.status = 'rejected' then
      raise exception 'This payment cannot be allocated' using errcode = '23514', hint = 'payment_not_open';
    end if;
    if pay.customer_id <> inv.customer_id or pay.currency <> inv.currency then
      raise exception 'A payment pays invoices of the same customer and currency' using errcode = '23514', hint = 'allocation_mismatch';
    end if;
    v_left := pay.amount - coalesce((select sum(amount) from public.allocations where payment_id = pay.id and deleted_at is null), 0);
  else
    select * into cn from public.documents where id = new.credit_note_id and deleted_at is null for update;
    if cn.type is distinct from 'credit_note' or cn.status not in ('approved', 'applied') then
      raise exception 'Only an approved credit note can be applied' using errcode = '23514', hint = 'credit_not_open';
    end if;
    if cn.customer_id <> inv.customer_id or cn.currency <> inv.currency then
      raise exception 'A credit note applies to invoices of the same customer and currency' using errcode = '23514', hint = 'allocation_mismatch';
    end if;
    v_left := cn.total - coalesce((select sum(amount) from public.allocations where credit_note_id = cn.id and deleted_at is null), 0);
  end if;
  if new.amount > v_left + 0.004 then
    raise exception 'Only % is left to allocate', v_left using errcode = '23514', hint = 'over_allocated';
  end if;
  if new.amount > v_owed + 0.004 then
    raise exception 'The invoice only owes %', v_owed using errcode = '23514', hint = 'over_invoice';
  end if;
  new.company_id := inv.company_id;
  return new;
end;
$$;
create trigger allocations_rules before insert or update on public.allocations for each row execute function public.allocations_rules();

create or replace function public.allocations_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r public.allocations := coalesce(new, old);
begin
  perform public.recompute_invoice(r.invoice_id);
  if r.payment_id is not null then perform public.recompute_payment(r.payment_id); end if;
  if r.credit_note_id is not null then perform public.recompute_credit_note(r.credit_note_id); end if;
  return null;
end;
$$;
create trigger allocations_after after insert or update or delete on public.allocations for each row execute function public.allocations_after();

-- ---------------------------------------------------------------------------
-- Actions
-- ---------------------------------------------------------------------------
create or replace function public.payment_for(p_id uuid, p_action public.permission_action)
returns public.payments language plpgsql stable security definer set search_path = public as $$
declare
  p public.payments;
begin
  select * into p from public.payments where id = p_id and deleted_at is null;
  if p.id is null or not public.row_access('payments.received', p_action, p.company_id, p.created_by, p.project_id) then
    raise exception 'Payment not found, or you may not do that' using errcode = '42501', hint = 'permission_denied';
  end if;
  return p;
end;
$$;

-- Allocate what is left of a payment to the customer's open invoices, oldest due first (or to the
-- invoices given, [{invoice_id, amount}]). Returns the amount allocated.
create or replace function public.allocate_payment(p_payment uuid, p_allocations jsonb default null)
returns numeric language plpgsql security definer set search_path = public as $$
declare
  p public.payments := public.payment_for(p_payment, 'edit');
  v_left numeric;
  v_done numeric := 0;
  v_amt numeric;
  inv record;
  a jsonb;
begin
  if p.status = 'rejected' then
    raise exception 'A rejected payment cannot be allocated' using errcode = '23514', hint = 'payment_not_open';
  end if;
  v_left := p.amount - coalesce((select sum(amount) from public.allocations where payment_id = p.id and deleted_at is null), 0);
  if p_allocations is not null and jsonb_typeof(p_allocations) = 'array' then
    for a in select * from jsonb_array_elements(p_allocations) loop
      v_amt := round((a ->> 'amount')::numeric, 2);
      continue when v_amt is null or v_amt <= 0;
      insert into public.allocations (company_id, invoice_id, payment_id, amount) values (p.company_id, (a ->> 'invoice_id')::uuid, p.id, v_amt);
      v_done := v_done + v_amt;
    end loop;
    return v_done;
  end if;
  for inv in
    select d.id, d.total - coalesce((select sum(x.amount) from public.allocations x left join public.payments xp on xp.id = x.payment_id
                                     where x.invoice_id = d.id and x.deleted_at is null and (x.credit_note_id is not null or xp.status in ('pending', 'confirmed'))), 0) as owed
    from public.documents d
    where d.customer_id = p.customer_id and d.currency = p.currency and d.type = 'invoice' and d.status in ('sent', 'partly_paid') and d.deleted_at is null
    order by coalesce(d.due_date, d.issue_date), d.number
  loop
    exit when v_left <= 0;
    continue when inv.owed <= 0;
    v_amt := least(v_left, inv.owed);
    insert into public.allocations (company_id, invoice_id, payment_id, amount) values (p.company_id, inv.id, p.id, v_amt);
    v_left := v_left - v_amt;
    v_done := v_done + v_amt;
  end loop;
  return v_done;
end;
$$;

-- Record a payment. p_confirm: seen in the bank, confirmed at once (receipt numbered). Allocations:
-- [{invoice_id, amount}], or null for the oldest open invoices; what is left stays as customer credit.
create or replace function public.record_payment(p jsonb, p_allocations jsonb default null, p_confirm boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_project uuid := nullif(p ->> 'project_id', '')::uuid;
  v_customer uuid := (p ->> 'customer_id')::uuid;
begin
  if not public.has_permission('payments.received', 'create') then
    raise exception 'You may not record payments' using errcode = '42501', hint = 'permission_denied';
  end if;
  if not exists (select 1 from public.customers where id = v_customer and company_id = public.my_company_id() and deleted_at is null) then
    raise exception 'Choose the customer' using errcode = '23514', hint = 'customer_required';
  end if;
  if v_project is null then
    -- The project of the invoice being paid, else MDV general.
    select d.project_id into v_project from public.documents d where d.id = nullif(p_allocations -> 0 ->> 'invoice_id', '')::uuid;
    if v_project is null then
      select id into v_project from public.projects where company_id = public.my_company_id() and is_default and deleted_at is null;
    end if;
  end if;
  insert into public.payments (company_id, project_id, customer_id, payment_date, amount, currency, fx_rate, method, reference, account_id, source, notes)
  values (public.my_company_id(), v_project, v_customer, coalesce(nullif(p ->> 'payment_date', '')::date, current_date), (p ->> 'amount')::numeric,
    coalesce(nullif(p ->> 'currency', ''), 'TZS'), coalesce(nullif(p ->> 'fx_rate', '')::numeric, 1), coalesce(nullif(p ->> 'method', ''), 'bank'),
    nullif(trim(p ->> 'reference'), ''), nullif(p ->> 'account_id', '')::uuid, coalesce(nullif(p ->> 'source', ''), 'manual'), nullif(p ->> 'notes', ''))
  returning id into v_id;
  if p_allocations is not null and jsonb_array_length(p_allocations) > 0 then
    perform public.allocate_payment(v_id, p_allocations);
  end if;
  if p_confirm then
    perform public.confirm_payment(v_id);
  end if;
  return v_id;
end;
$$;

-- Confirmed: seen in the bank. Numbered receipt; allocated to the oldest invoices if it was not yet.
create or replace function public.confirm_payment(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p public.payments := public.payment_for(p_id, 'edit');
  inv record;
begin
  if p.status <> 'pending' then
    raise exception 'This payment is already %', p.status using errcode = '23514', hint = 'illegal_transition';
  end if;
  perform set_config('mdv.system', 'on', true);
  update public.payments set status = 'confirmed', confirmed_at = now(), confirmed_by = auth.uid(),
    receipt_number = public.next_document_number(company_id, 'receipt', payment_date)
  where id = p_id returning * into p;
  perform set_config('mdv.system', 'off', true);
  if not exists (select 1 from public.allocations where payment_id = p_id and deleted_at is null) then
    perform public.allocate_payment(p_id, null);
  end if;
  for inv in select distinct invoice_id from public.allocations where payment_id = p_id and deleted_at is null loop
    perform public.recompute_invoice(inv.invoice_id);
    perform public.document_event(inv.invoice_id, 'payment', jsonb_build_object('payment_id', p_id, 'receipt', p.receipt_number,
      'amount', (select sum(amount) from public.allocations where payment_id = p_id and invoice_id = inv.invoice_id and deleted_at is null)));
  end loop;
  perform public.audit_write('confirm', 'payments', p_id::text, null, jsonb_build_object('receipt_number', p.receipt_number));
  return jsonb_build_object('id', p.id, 'receipt_number', p.receipt_number, 'unallocated', (select unallocated from public.payments where id = p_id));
end;
$$;

create or replace function public.reject_payment(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  p public.payments := public.payment_for(p_id, 'edit');
  a record;
begin
  if p.status <> 'pending' then
    raise exception 'Only a pending payment can be rejected' using errcode = '23514', hint = 'illegal_transition';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Give the reason' using errcode = '23514', hint = 'reason_required';
  end if;
  for a in select id from public.allocations where payment_id = p_id and deleted_at is null loop
    update public.allocations set deleted_at = now() where id = a.id;
  end loop;
  perform set_config('mdv.system', 'on', true);
  update public.payments set status = 'rejected', rejection_reason = trim(p_reason) where id = p_id;
  perform set_config('mdv.system', 'off', true);
  perform public.audit_write('reject', 'payments', p_id::text, null, jsonb_build_object('reason', trim(p_reason)));
end;
$$;

-- Take an allocation off (the money goes back to the payment or credit note).
create or replace function public.remove_allocation(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  a public.allocations;
begin
  select * into a from public.allocations where id = p_id and deleted_at is null;
  if a.id is null then
    raise exception 'Allocation not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if a.payment_id is not null then
    perform public.payment_for(a.payment_id, 'edit');
  else
    perform public.document_for(a.credit_note_id, 'edit');
  end if;
  update public.allocations set deleted_at = now() where id = p_id;
  perform public.document_event(a.invoice_id, 'allocation_removed', jsonb_build_object('amount', a.amount));
end;
$$;

-- Apply a credit note to an invoice of the same customer (default: its own invoice, as much as fits).
create or replace function public.apply_credit_note(p_cn uuid, p_invoice uuid default null, p_amount numeric default null)
returns numeric language plpgsql security definer set search_path = public as $$
declare
  cn public.documents := public.document_for(p_cn, 'edit');
  v_inv uuid := coalesce(p_invoice, cn.source_document_id);
  v_left numeric;
  v_owed numeric;
  v_amt numeric;
begin
  v_left := cn.total - coalesce((select sum(amount) from public.allocations where credit_note_id = cn.id and deleted_at is null), 0);
  select d.total - coalesce((select sum(x.amount) from public.allocations x left join public.payments xp on xp.id = x.payment_id
                             where x.invoice_id = d.id and x.deleted_at is null and (x.credit_note_id is not null or xp.status in ('pending', 'confirmed'))), 0)
    into v_owed from public.documents d where d.id = v_inv;
  v_amt := least(coalesce(p_amount, v_left), v_left, coalesce(v_owed, 0));
  if v_amt <= 0 then return 0; end if;
  insert into public.allocations (company_id, invoice_id, credit_note_id, amount) values (cn.company_id, v_inv, cn.id, round(v_amt, 2));
  perform public.document_event(v_inv, 'credited', jsonb_build_object('credit_note', cn.number, 'amount', round(v_amt, 2)));
  return round(v_amt, 2);
end;
$$;

-- Customer credit (unallocated confirmed payments: advances and overpayments) used on an invoice,
-- oldest first. Runs on its own when an invoice is sent.
create or replace function public.apply_customer_credit(p_invoice uuid)
returns numeric language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
  pay record;
  v_owed numeric;
  v_amt numeric;
  v_done numeric := 0;
begin
  select * into d from public.documents where id = p_invoice;
  if d.type <> 'invoice' or d.status not in ('sent', 'partly_paid') then return 0; end if;
  for pay in select id, unallocated from public.payments
             where customer_id = d.customer_id and currency = d.currency and status = 'confirmed' and unallocated > 0 and deleted_at is null
             order by payment_date, created_at loop
    select balance into v_owed from public.documents where id = p_invoice;
    exit when v_owed <= 0;
    v_amt := least(pay.unallocated, v_owed);
    insert into public.allocations (company_id, invoice_id, payment_id, amount) values (d.company_id, p_invoice, pay.id, v_amt);
    v_done := v_done + v_amt;
  end loop;
  if v_done > 0 then
    perform public.document_event(p_invoice, 'credit_used', jsonb_build_object('amount', v_done));
  end if;
  return v_done;
end;
$$;

-- An invoice that is sent takes the customer's credit; an approved credit note is applied to its invoice.
create or replace function public.documents_after_issue()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.type = 'invoice' and old.status = 'draft' and new.status = 'sent' then
    perform public.apply_customer_credit(new.id);
  elsif new.type = 'credit_note' and old.status = 'draft' and new.status = 'approved' and new.source_document_id is not null then
    perform public.apply_credit_note_system(new.id);
  end if;
  return null;
end;
$$;
create or replace function public.apply_credit_note_system(p_cn uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  cn public.documents;
  v_owed numeric;
  v_amt numeric;
begin
  select * into cn from public.documents where id = p_cn;
  select balance into v_owed from public.documents where id = cn.source_document_id and type = 'invoice' and status in ('sent', 'partly_paid');
  v_amt := least(cn.total, coalesce(v_owed, 0));
  if v_amt > 0 then
    insert into public.allocations (company_id, invoice_id, credit_note_id, amount) values (cn.company_id, cn.source_document_id, cn.id, v_amt);
    perform public.document_event(cn.source_document_id, 'credited', jsonb_build_object('credit_note', cn.number, 'amount', v_amt));
  end if;
end;
$$;
create trigger documents_after_issue after update of status on public.documents for each row execute function public.documents_after_issue();

-- Write off what an invoice still owes (or part of it): an approved credit note, applied at once.
create or replace function public.write_off_invoice(p_invoice uuid, p_amount numeric, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  inv public.documents := public.document_for(p_invoice, 'view');
  v_cn uuid;
begin
  if not public.has_permission('sales.credit_notes', 'approve') then
    raise exception 'Only an approver can write off' using errcode = '42501', hint = 'permission_denied';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Give the reason' using errcode = '23514', hint = 'reason_required';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > inv.balance + 0.004 then
    raise exception 'Write off between 0 and %', inv.balance using errcode = '23514', hint = 'bad_amount';
  end if;
  insert into public.documents (company_id, project_id, customer_id, type, currency, fx_rate, credit_reason, source_document_id, notes)
  values (inv.company_id, inv.project_id, inv.customer_id, 'credit_note', inv.currency, inv.fx_rate, 'write_off', inv.id, 'Write-off: ' || trim(p_reason))
  returning id into v_cn;
  insert into public.document_lines (company_id, document_id, seq, description, quantity, unit, unit_price, vat_rate)
  values (inv.company_id, v_cn, 1, 'Write-off of ' || coalesce(inv.number, 'invoice') || ': ' || trim(p_reason), 1, 'item', round(p_amount, 2), 0);
  perform public.document_event(v_cn, 'created', jsonb_build_object('write_off', true));
  perform public.issue_document(v_cn);
  return v_cn;
end;
$$;

-- ---------------------------------------------------------------------------
-- Balances, aging, statements (row security applies: each person sees what they may)
-- ---------------------------------------------------------------------------
-- Per customer, in TZS: outstanding, overdue, credit, aging buckets, last payment.
create or replace function public.customer_balances(p_as_of date default current_date, p_project uuid default null)
returns table (customer_id uuid, customer_name text, currency text, outstanding numeric, overdue numeric, credit numeric,
  b_current numeric, b_1_30 numeric, b_31_60 numeric, b_61_90 numeric, b_90_plus numeric, open_invoices integer, last_payment date)
language sql stable security invoker set search_path = public as $$
  with inv as (
    select d.customer_id, round(d.balance * d.fx_rate, 2) as bal, (p_as_of - coalesce(d.due_date, d.issue_date)) as late
    from public.documents d
    where d.type = 'invoice' and d.status in ('sent', 'partly_paid') and d.balance > 0 and d.deleted_at is null
      and d.issue_date <= p_as_of and (p_project is null or d.project_id = p_project)
  ),
  cr as (
    select p.customer_id, sum(round(p.unallocated * p.fx_rate, 2)) as amt from public.payments p
    where p.status = 'confirmed' and p.unallocated > 0 and p.deleted_at is null and (p_project is null or p.project_id = p_project) group by 1
    union all
    select d.customer_id, sum(round((d.total - d.paid_total) * d.fx_rate, 2)) from public.documents d
    where d.type = 'credit_note' and d.status = 'approved' and d.deleted_at is null and (p_project is null or d.project_id = p_project) group by 1
  ),
  lp as (select customer_id, max(payment_date) as last_payment from public.payments where status = 'confirmed' and deleted_at is null group by 1)
  select c.id, c.name, c.currency,
    coalesce(sum(inv.bal), 0), coalesce(sum(inv.bal) filter (where inv.late > 0), 0),
    coalesce((select sum(amt) from cr where cr.customer_id = c.id), 0),
    coalesce(sum(inv.bal) filter (where inv.late <= 0), 0), coalesce(sum(inv.bal) filter (where inv.late between 1 and 30), 0),
    coalesce(sum(inv.bal) filter (where inv.late between 31 and 60), 0), coalesce(sum(inv.bal) filter (where inv.late between 61 and 90), 0),
    coalesce(sum(inv.bal) filter (where inv.late > 90), 0), count(inv.bal)::int, (select last_payment from lp where lp.customer_id = c.id)
  from public.customers c
  left join inv on inv.customer_id = c.id
  where c.deleted_at is null
  group by c.id, c.name, c.currency
  having coalesce(sum(inv.bal), 0) > 0 or coalesce((select sum(amt) from cr where cr.customer_id = c.id), 0) > 0;
$$;

-- A customer's statement: opening balance, every invoice, payment and credit note, running balance.
create or replace function public.customer_statement(p_customer uuid, p_from date, p_to date)
returns table (entry_date date, kind text, number text, description text, debit numeric, credit numeric, balance numeric, ref_id uuid)
language sql stable security invoker set search_path = public as $$
  with entries as (
    select d.issue_date as entry_date, 'invoice' as kind, d.number, coalesce(d.subject, 'Invoice') as description, d.total as debit, 0::numeric as credit, d.id as ref_id, d.created_at as at
    from public.documents d where d.customer_id = p_customer and d.type = 'invoice' and d.status in ('sent', 'partly_paid', 'paid') and d.deleted_at is null
    union all
    select p.payment_date, 'payment', p.receipt_number, initcap(replace(p.method, '_', ' ')) || coalesce(' ' || p.reference, ''), 0, p.amount, p.id, p.created_at
    from public.payments p where p.customer_id = p_customer and p.status = 'confirmed' and p.deleted_at is null
    union all
    select d.issue_date, 'credit_note', d.number, coalesce(d.notes, 'Credit note'), 0, d.total, d.id, d.created_at
    from public.documents d where d.customer_id = p_customer and d.type = 'credit_note' and d.status in ('approved', 'applied') and d.deleted_at is null
  ),
  opening as (select coalesce(sum(debit - credit), 0) as bal from entries where entry_date < p_from)
  select p_from, 'opening', null::text, 'Opening balance', null::numeric, null::numeric, (select bal from opening), null::uuid
  union all
  select e.entry_date, e.kind, e.number, e.description, e.debit, e.credit,
    (select bal from opening) + sum(e.debit - e.credit) over (order by e.entry_date, e.at rows unbounded preceding), e.ref_id
  from entries e where e.entry_date between p_from and p_to;
$$;

-- ---------------------------------------------------------------------------
-- Attachments (proof of payment, receipts, signed delivery notes): files in storage bucket "files",
-- uploaded by the app after checking the permission.
-- ---------------------------------------------------------------------------
create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  table_name text not null,
  row_id uuid not null,
  label text not null default 'File',
  file_name text not null,
  path text not null unique,
  mime_type text,
  size_bytes bigint,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create index attachments_row_idx on public.attachments (table_name, row_id) where deleted_at is null;
create trigger attachments_audit_fields before insert or update on public.attachments for each row execute function public.set_audit_fields();
create trigger attachments_audit after insert or update on public.attachments for each row execute function public.audit_row();
alter table public.attachments enable row level security;
create policy attachments_select on public.attachments for select to authenticated
  using (deleted_at is null and company_id = public.my_company_id() and public.has_permission(public.table_resource(table_name, jsonb_build_object('type', 'invoice')), 'view'));
grant select on public.attachments to authenticated;
grant all on public.attachments to service_role;
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('files', 'files', false) on conflict (id) do nothing;
  end if;
end $$;

create or replace function public.table_resource(p_table text, p_row jsonb default null)
returns text language sql immutable as $$
  select case p_table
    when 'projects' then 'settings.projects'
    when 'customers' then 'catalog.customers'
    when 'customer_contacts' then 'catalog.customers'
    when 'products' then 'catalog.products'
    when 'documents' then coalesce(public.doc_resource(p_row ->> 'type'), 'sales')
    when 'payments' then 'payments.received'
    when 'money_accounts' then 'funds.accounts'
  end;
$$;

grant execute on function public.record_payment(jsonb, jsonb, boolean), public.confirm_payment(uuid), public.reject_payment(uuid, text),
  public.allocate_payment(uuid, jsonb), public.remove_allocation(uuid), public.apply_credit_note(uuid, uuid, numeric),
  public.write_off_invoice(uuid, numeric, text), public.customer_balances(date, uuid), public.customer_statement(uuid, date, date) to authenticated;
revoke all on function public.recompute_invoice(uuid), public.recompute_payment(uuid), public.recompute_credit_note(uuid),
  public.apply_customer_credit(uuid), public.apply_credit_note_system(uuid) from public, anon, authenticated;

-- Messages can belong to a payment too (receipts).
drop function if exists public.queue_message(uuid, text, text, text, text, text, jsonb);
create or replace function public.queue_message(p_document uuid, p_channel text, p_recipient text, p_template text, p_subject text, p_body text,
  p_data jsonb default '{}'::jsonb, p_payment uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if p_document is not null then
    perform public.document_for(p_document, 'view');
  end if;
  if p_payment is not null then
    perform public.payment_for(p_payment, 'view');
  end if;
  if p_document is null and p_payment is null and not public.has_permission('catalog.customers', 'view') then
    raise exception 'You may not send this' using errcode = '42501', hint = 'permission_denied';
  end if;
  if p_channel = 'email' and p_recipient !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Not a valid email address: %', p_recipient using errcode = '23514', hint = 'bad_email';
  end if;
  insert into public.message_outbox (company_id, channel, recipient, template, subject, body_text, document_id, payment_id, data, created_by)
  values (public.my_company_id(), p_channel, trim(p_recipient), p_template, p_subject, p_body, p_document, p_payment, coalesce(p_data, '{}'::jsonb), auth.uid())
  returning id into v_id;
  if p_document is not null then
    perform public.document_event(p_document, case p_channel when 'email' then 'emailed' else 'sms' end, jsonb_build_object('to', trim(p_recipient)));
  end if;
  return v_id;
end;
$$;
grant execute on function public.queue_message(uuid, text, text, text, text, text, jsonb, uuid) to authenticated;

-- Resend a failed message (it goes back to the queue).
create or replace function public.retry_message(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_permission('settings.messages', 'edit') then
    raise exception 'You may not resend messages' using errcode = '42501', hint = 'permission_denied';
  end if;
  update public.message_outbox set status = 'pending', attempts = 0, last_error = null where id = p_id and company_id = public.my_company_id() and status in ('failed', 'skipped');
end;
$$;
grant execute on function public.retry_message(uuid) to authenticated;
