-- MDV Accounts, phase 5: packages and subscriptions with automatic invoicing (section 10), the
-- integration API for the MDV apps (section 9): connected apps, API keys (live and test, the test
-- ones writing to a sandbox company), request log, idempotency, webhooks.

insert into public.resources (key, parent_key, name, label_prefix, path, icon, sort_order) values
  ('settings', null, 'Settings', '9', null, 'settings', 900)
on conflict (key) do nothing;
insert into public.resources (key, parent_key, name, label_prefix, path, icon, sort_order) values
  ('subscriptions', null, 'Subscriptions', '6', null, 'package', 600),
  ('subscriptions.list', 'subscriptions', 'Subscriptions', null, '/subscriptions', null, 601),
  ('subscriptions.packages', 'subscriptions', 'Packages', null, '/subscriptions/packages', null, 602),
  ('settings.apps', 'settings', 'Connected apps', null, '/settings/apps', null, 907)
on conflict (key) do update set parent_key = excluded.parent_key, name = excluded.name, label_prefix = excluded.label_prefix, path = excluded.path, icon = excluded.icon, sort_order = excluded.sort_order;

-- ---------------------------------------------------------------------------
-- Packages and subscriptions
-- ---------------------------------------------------------------------------
create table public.packages (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  project_id uuid not null references public.projects(id),
  code text,
  name text not null,
  description text,
  currency text not null default 'TZS' check (currency in ('TZS', 'USD')),
  price_month numeric(14,2) not null default 0 check (price_month >= 0),
  price_quarter numeric(14,2) check (price_quarter is null or price_quarter >= 0),  -- null: 3 x the month
  price_year numeric(14,2) check (price_year is null or price_year >= 0),   -- null: 12 x the month
  units_included integer not null default 0 check (units_included >= 0),
  unit_name text not null default 'unit',                                    -- vehicle, user, inspection
  extra_unit_price_month numeric(14,2) not null default 0 check (extra_unit_price_month >= 0),
  vat_rate numeric(5,2) not null default 18 check (vat_rate between 0 and 100),
  trial_days integer not null default 0 check (trial_days between 0 and 365),
  active boolean not null default true,
  source_app text,
  external_id text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create unique index packages_external_idx on public.packages (company_id, source_app, external_id) where external_id is not null and deleted_at is null;

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  project_id uuid not null references public.projects(id),
  customer_id uuid not null references public.customers(id),
  package_id uuid not null references public.packages(id),
  cycle text not null default 'monthly' check (cycle in ('monthly', 'quarterly', 'yearly')),
  quantity integer not null default 1 check (quantity >= 0),
  start_date date not null default current_date,
  trial_ends_on date,
  next_billing_date date not null,          -- start of the next period to invoice
  status text not null default 'active' check (status in ('trial', 'active', 'past_due', 'suspended', 'cancelled')),
  cancel_at_period_end boolean not null default false,
  cancelled_at timestamptz,
  auto_invoice boolean not null default true,
  billing_emails text[] not null default '{}',
  billing_phones text[] not null default '{}',
  trial_reminded_at timestamptz,
  notes text,
  source_app text,
  external_id text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create unique index subscriptions_external_idx on public.subscriptions (company_id, source_app, external_id) where external_id is not null and deleted_at is null;
create index subscriptions_due_idx on public.subscriptions (next_billing_date) where deleted_at is null and status in ('trial', 'active', 'past_due');

select public.apply_standard_table('packages', 'subscriptions.packages');
select public.apply_standard_table('subscriptions', 'subscriptions.list');
-- Everyone who sells picks from the packages.
drop policy if exists packages_select on public.packages;
create policy packages_select on public.packages for select to authenticated
  using (deleted_at is null and company_id = public.my_company_id() and (public.has_permission('subscriptions', 'view') or public.has_permission('sales', 'create')));

alter table public.documents
  add column if not exists subscription_id uuid references public.subscriptions(id),
  add column if not exists billing_kind text check (billing_kind is null or billing_kind in ('period', 'proration')),
  add column if not exists period_start date,
  add column if not exists period_end date,
  add column if not exists source_app text,
  add column if not exists external_id text,
  add column if not exists reminder_count integer not null default 0,
  add column if not exists overdue_notified_at timestamptz;
-- One invoice per subscription per period, whatever happens (the job running twice, two servers).
create unique index documents_subscription_period_idx on public.documents (subscription_id, period_start)
  where type = 'invoice' and billing_kind = 'period' and status <> 'void' and deleted_at is null;
create unique index documents_external_idx on public.documents (company_id, source_app, external_id) where external_id is not null and deleted_at is null;
alter table public.payments add column if not exists source_app text, add column if not exists external_id text;
create unique index payments_external_idx on public.payments (company_id, source_app, external_id) where external_id is not null and deleted_at is null;

-- ---------------------------------------------------------------------------
-- Prices and periods
-- ---------------------------------------------------------------------------
create or replace function public.cycle_interval(p_cycle text)
returns interval language sql immutable as $$
  select case p_cycle when 'yearly' then interval '1 year' when 'quarterly' then interval '3 months' else interval '1 month' end;
$$;

create or replace function public.cycle_months(p_cycle text)
returns integer language sql immutable as $$
  select case p_cycle when 'yearly' then 12 when 'quarterly' then 3 else 1 end;
$$;

-- The package's own price for one period (before extra units).
create or replace function public.package_cycle_price(p_package uuid, p_cycle text)
returns numeric language sql stable security definer set search_path = public as $$
  select case p_cycle when 'yearly' then coalesce(pk.price_year, pk.price_month * 12) when 'quarterly' then coalesce(pk.price_quarter, pk.price_month * 3) else pk.price_month end
  from public.packages pk where pk.id = p_package;
$$;

-- What one period of a subscription costs (before VAT): the package plus units above what it includes.
create or replace function public.subscription_period_price(p_package uuid, p_cycle text, p_quantity integer)
returns numeric language sql stable security definer set search_path = public as $$
  select public.package_cycle_price(pk.id, p_cycle)
       + greatest(p_quantity - pk.units_included, 0) * pk.extra_unit_price_month * public.cycle_months(p_cycle)
  from public.packages pk where pk.id = p_package;
$$;

-- Issue an invoice as the system (no person): numbered, sent, due date, customer link. The customer's
-- credit (advances, overpayments, credit notes) is used at once by the documents trigger.
create or replace function public.issue_invoice_system(p_id uuid, p_due date default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_terms integer;
begin
  select c.terms_days into v_terms from public.documents d join public.customers c on c.id = d.customer_id where d.id = p_id;
  perform set_config('mdv.system', 'on', true);
  update public.documents set number = public.next_document_number(company_id, type, issue_date), status = 'sent', sent_at = now(),
    due_date = coalesce(p_due, due_date, issue_date + coalesce(v_terms, 30)),
    public_token = coalesce(public_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  where id = p_id and status = 'draft';
  perform set_config('mdv.system', 'off', true);
  perform public.document_event(p_id, 'sent', jsonb_build_object('by', 'billing'));
end;
$$;
revoke all on function public.issue_invoice_system(uuid, date) from public, anon, authenticated;

-- The invoice for one period of a subscription (null when that period is already invoiced).
create or replace function public.bill_subscription_period(p_sub uuid, p_start date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  s public.subscriptions;
  pk public.packages;
  v_end date;
  v_id uuid;
  v_base numeric;
  v_extra integer;
begin
  select * into s from public.subscriptions where id = p_sub;
  select * into pk from public.packages where id = s.package_id;
  v_end := (p_start + public.cycle_interval(s.cycle) - interval '1 day')::date;
  if exists (select 1 from public.documents where subscription_id = p_sub and period_start = p_start and type = 'invoice' and billing_kind = 'period' and status <> 'void' and deleted_at is null) then
    return null;
  end if;
  perform set_config('mdv.system', 'on', true);
  insert into public.documents (company_id, project_id, customer_id, type, issue_date, currency, subject, subscription_id, billing_kind, period_start, period_end, source_app, terms)
  values (s.company_id, s.project_id, s.customer_id, 'invoice', current_date, pk.currency,
    pk.name || ', ' || to_char(p_start, 'DD Mon YYYY') || ' to ' || to_char(v_end, 'DD Mon YYYY'), s.id, 'period', p_start, v_end, s.source_app,
    (select settings -> 'terms' ->> 'invoice' from public.companies where id = s.company_id))
  returning id into v_id;
  v_base := public.package_cycle_price(pk.id, s.cycle);
  insert into public.document_lines (company_id, document_id, seq, description, quantity, unit, unit_price, vat_rate)
  values (s.company_id, v_id, 1, pk.name || ' (' || case s.cycle when 'yearly' then 'one year' when 'quarterly' then 'three months' else 'one month' end || ')', 1, case s.cycle when 'yearly' then 'year' when 'quarterly' then 'quarter' else 'month' end, v_base, pk.vat_rate);
  v_extra := greatest(s.quantity - pk.units_included, 0);
  if v_extra > 0 and pk.extra_unit_price_month > 0 then
    insert into public.document_lines (company_id, document_id, seq, description, quantity, unit, unit_price, vat_rate)
    values (s.company_id, v_id, 2, 'Extra ' || pk.unit_name || 's above the ' || pk.units_included || ' included', v_extra, pk.unit_name,
      pk.extra_unit_price_month * public.cycle_months(s.cycle), pk.vat_rate);
  end if;
  perform set_config('mdv.system', 'off', true);
  perform public.document_event(v_id, 'created', jsonb_build_object('subscription', s.id, 'period_start', p_start));
  -- Due when the period starts (never before the invoice date).
  perform public.issue_invoice_system(v_id, greatest(p_start, current_date));
  return v_id;
end;
$$;
revoke all on function public.bill_subscription_period(uuid, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Subscriptions: start, change (prorated), cancel
-- ---------------------------------------------------------------------------
create or replace function public.subscription_for(p_id uuid, p_action public.permission_action)
returns public.subscriptions language plpgsql stable security definer set search_path = public as $$
declare
  s public.subscriptions;
begin
  select * into s from public.subscriptions where id = p_id and deleted_at is null;
  if s.id is null or not public.row_access('subscriptions.list', p_action, s.company_id, s.created_by, s.project_id) then
    raise exception 'Subscription not found, or you may not do that' using errcode = '42501', hint = 'permission_denied';
  end if;
  return s;
end;
$$;

-- Start a subscription: a trial when the package has one (or p.trial), else active from the start date.
create or replace function public.start_subscription(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  pk public.packages;
  v_id uuid;
  v_start date := coalesce(nullif(p ->> 'start_date', '')::date, current_date);
  v_trial_days integer;
  v_trial date;
begin
  if not public.has_permission('subscriptions.list', 'create') then
    raise exception 'You may not start subscriptions' using errcode = '42501', hint = 'permission_denied';
  end if;
  select * into pk from public.packages where id = (p ->> 'package_id')::uuid and company_id = public.my_company_id() and deleted_at is null;
  if pk.id is null then
    raise exception 'Choose the package' using errcode = '23514', hint = 'package_required';
  end if;
  if not exists (select 1 from public.customers where id = (p ->> 'customer_id')::uuid and company_id = public.my_company_id() and deleted_at is null) then
    raise exception 'Choose the customer' using errcode = '23514', hint = 'customer_required';
  end if;
  v_trial_days := case when (p ->> 'trial') = 'false' then 0 else coalesce(nullif(p ->> 'trial_days', '')::int, pk.trial_days) end;
  v_trial := case when v_trial_days > 0 then v_start + v_trial_days end;
  insert into public.subscriptions (company_id, project_id, customer_id, package_id, cycle, quantity, start_date, trial_ends_on, next_billing_date, status,
    auto_invoice, billing_emails, billing_phones, notes, source_app, external_id)
  values (public.my_company_id(), pk.project_id, (p ->> 'customer_id')::uuid, pk.id, coalesce(nullif(p ->> 'cycle', ''), 'monthly'), coalesce(nullif(p ->> 'quantity', '')::int, 1),
    v_start, v_trial, coalesce(v_trial, v_start), case when v_trial is not null then 'trial' else 'active' end, coalesce((p ->> 'auto_invoice')::boolean, true),
    coalesce((select array_agg(lower(trim(x))) from jsonb_array_elements_text(coalesce(p -> 'billing_emails', '[]'::jsonb)) x where trim(x) <> ''), '{}'),
    coalesce((select array_agg(trim(x)) from jsonb_array_elements_text(coalesce(p -> 'billing_phones', '[]'::jsonb)) x where trim(x) <> ''), '{}'),
    nullif(p ->> 'notes', ''), nullif(p ->> 'source_app', ''), nullif(p ->> 'external_id', ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- The current period of a subscription: from the last invoiced period's start to the next billing date.
create or replace function public.subscription_current_period(p_sub uuid, out o_start date, out o_end date, out o_invoice uuid)
language sql stable security definer set search_path = public as $$
  select d.period_start, d.period_end, d.id from public.documents d
  where d.subscription_id = p_sub and d.type = 'invoice' and d.billing_kind = 'period' and d.status <> 'void' and d.deleted_at is null
  order by d.period_start desc limit 1;
$$;

-- Change package, quantity or cycle. Mid-period: more expensive -> an invoice for the rest of the
-- period; cheaper -> a credit note for the rest of the period (used on the next invoice).
create or replace function public.change_subscription(p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.subscriptions := public.subscription_for(p_id, 'edit');
  v_pkg uuid := coalesce(nullif(p ->> 'package_id', '')::uuid, s.package_id);
  v_qty integer := coalesce(nullif(p ->> 'quantity', '')::int, s.quantity);
  v_cycle text := coalesce(nullif(p ->> 'cycle', ''), s.cycle);
  cur record;
  v_old numeric;
  v_new numeric;
  v_days integer;
  v_total integer;
  v_diff numeric;
  v_doc uuid;
  pk public.packages;
begin
  if s.status = 'cancelled' then
    raise exception 'This subscription is cancelled' using errcode = '23514', hint = 'cancelled';
  end if;
  select * into pk from public.packages where id = v_pkg and company_id = s.company_id and deleted_at is null;
  if pk.id is null then
    raise exception 'Choose the package' using errcode = '23514', hint = 'package_required';
  end if;
  select * into cur from public.subscription_current_period(p_id);
  -- Proration only inside an invoiced period that has not ended, keeping the same cycle.
  if cur.o_start is not null and current_date between cur.o_start and cur.o_end and v_cycle = s.cycle and coalesce((p ->> 'prorate')::boolean, true) then
    v_old := public.subscription_period_price(s.package_id, s.cycle, s.quantity);
    v_new := public.subscription_period_price(v_pkg, v_cycle, v_qty);
    v_total := cur.o_end - cur.o_start + 1;
    v_days := cur.o_end - current_date + 1;
    v_diff := round((v_new - v_old) * v_days / v_total, 2);
    if v_diff > 0 then
      perform set_config('mdv.system', 'on', true);
      insert into public.documents (company_id, project_id, customer_id, type, issue_date, currency, subject, subscription_id, billing_kind, period_start, period_end, source_app)
      values (s.company_id, pk.project_id, s.customer_id, 'invoice', current_date, pk.currency, 'Change to ' || pk.name || ' for the rest of the period', s.id, 'proration', current_date, cur.o_end, s.source_app)
      returning id into v_doc;
      insert into public.document_lines (company_id, document_id, seq, description, quantity, unit, unit_price, vat_rate)
      values (s.company_id, v_doc, 1, 'Change to ' || pk.name || ' x ' || v_qty || ', ' || v_days || ' of ' || v_total || ' days (' || to_char(current_date, 'DD Mon') || ' to ' || to_char(cur.o_end, 'DD Mon YYYY') || ')', 1, 'item', v_diff, pk.vat_rate);
      perform set_config('mdv.system', 'off', true);
      perform public.issue_invoice_system(v_doc, current_date);
    elsif v_diff < 0 and cur.o_invoice is not null then
      perform set_config('mdv.system', 'on', true);
      insert into public.documents (company_id, project_id, customer_id, type, issue_date, currency, credit_reason, source_document_id, notes, subscription_id, source_app)
      values (s.company_id, s.project_id, s.customer_id, 'credit_note', current_date, pk.currency, 'other', cur.o_invoice, 'Change to ' || pk.name || ' for the rest of the period', s.id, s.source_app)
      returning id into v_doc;
      insert into public.document_lines (company_id, document_id, seq, description, quantity, unit, unit_price, vat_rate)
      values (s.company_id, v_doc, 1, 'Unused part of the period after the change to ' || pk.name || ' (' || v_days || ' of ' || v_total || ' days)', 1, 'item', -v_diff, pk.vat_rate);
      perform set_config('mdv.system', 'on', true);   -- the lines trigger turns it off
      update public.documents set number = public.next_document_number(company_id, 'credit_note', issue_date), status = 'approved', approved_at = now(), approved_by = auth.uid() where id = v_doc;
      perform set_config('mdv.system', 'off', true);
      perform public.document_event(v_doc, 'approved', jsonb_build_object('by', 'subscription change'));
    end if;
  end if;
  update public.subscriptions set package_id = v_pkg, project_id = pk.project_id, quantity = v_qty, cycle = v_cycle,
    auto_invoice = coalesce((p ->> 'auto_invoice')::boolean, auto_invoice),
    billing_emails = coalesce((select array_agg(lower(trim(x))) from jsonb_array_elements_text(p -> 'billing_emails') x where trim(x) <> ''), case when p ? 'billing_emails' then '{}' else billing_emails end),
    billing_phones = coalesce((select array_agg(trim(x)) from jsonb_array_elements_text(p -> 'billing_phones') x where trim(x) <> ''), case when p ? 'billing_phones' then '{}' else billing_phones end),
    notes = case when p ? 'notes' then nullif(p ->> 'notes', '') else notes end
  where id = p_id;
  return jsonb_build_object('id', p_id, 'document_id', v_doc, 'proration', v_diff);
end;
$$;

create or replace function public.cancel_subscription(p_id uuid, p_at_period_end boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  s public.subscriptions := public.subscription_for(p_id, 'edit');
begin
  if p_at_period_end and s.status in ('active', 'past_due') then
    update public.subscriptions set cancel_at_period_end = true where id = p_id;
  else
    update public.subscriptions set status = 'cancelled', cancelled_at = now(), cancel_at_period_end = false where id = p_id;
  end if;
end;
$$;

create or replace function public.resume_subscription(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  s public.subscriptions := public.subscription_for(p_id, 'edit');
begin
  if s.status = 'cancelled' then
    update public.subscriptions set status = 'active', cancelled_at = null, cancel_at_period_end = false, next_billing_date = greatest(next_billing_date, current_date) where id = p_id;
  else
    update public.subscriptions set cancel_at_period_end = false where id = p_id;
  end if;
end;
$$;

-- Subscription status changes only here, in the billing job, and on payment.
create or replace function public.subscriptions_rules()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status and current_setting('mdv.system', true) is distinct from 'on'
     and not (new.status = 'cancelled' or (old.status = 'cancelled' and new.status = 'active')) then
    raise exception 'The subscription status follows its invoices' using errcode = '42501', hint = 'use_rpc';
  end if;
  return new;
end;
$$;
create trigger subscriptions_rules before update on public.subscriptions for each row execute function public.subscriptions_rules();

-- Customer credit now includes approved credit notes not yet used (after payments).
create or replace function public.apply_customer_credit(p_invoice uuid)
returns numeric language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
  src record;
  v_owed numeric;
  v_amt numeric;
  v_done numeric := 0;
begin
  select * into d from public.documents where id = p_invoice;
  if d.type <> 'invoice' or d.status not in ('sent', 'partly_paid') then return 0; end if;
  for src in
    select 'payment' as kind, id, unallocated as left_amt, payment_date as at from public.payments
    where customer_id = d.customer_id and currency = d.currency and status = 'confirmed' and unallocated > 0 and deleted_at is null
    union all
    select 'credit', id, total - paid_total, issue_date from public.documents
    where customer_id = d.customer_id and currency = d.currency and type = 'credit_note' and status = 'approved' and total - paid_total > 0 and deleted_at is null
    order by at
  loop
    select balance into v_owed from public.documents where id = p_invoice;
    exit when v_owed <= 0;
    v_amt := least(src.left_amt, v_owed);
    if src.kind = 'payment' then
      insert into public.allocations (company_id, invoice_id, payment_id, amount) values (d.company_id, p_invoice, src.id, v_amt);
    else
      insert into public.allocations (company_id, invoice_id, credit_note_id, amount) values (d.company_id, p_invoice, src.id, v_amt);
    end if;
    v_done := v_done + v_amt;
  end loop;
  if v_done > 0 then
    perform public.document_event(p_invoice, 'credit_used', jsonb_build_object('amount', v_done));
  end if;
  return v_done;
end;
$$;

-- ---------------------------------------------------------------------------
-- Connected apps, API keys, request log, idempotency, webhooks
-- ---------------------------------------------------------------------------
create table public.connected_apps (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null,
  slug text not null check (slug ~ '^[a-z0-9_]{2,20}$'),   -- fms, dereva, ukaguzi: stored on what the app creates
  project_id uuid not null references public.projects(id),
  user_id uuid references public.profiles(id),             -- the app acts as this user (live)
  test_user_id uuid references public.profiles(id),        -- and as this one in the sandbox (test keys)
  webhook_url text,
  webhook_secret text not null default encode(gen_random_bytes(32), 'hex'),
  trusted_payments boolean not null default false,          -- payments it reports are confirmed at once
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create unique index connected_apps_slug_idx on public.connected_apps (company_id, slug) where deleted_at is null;

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  app_id uuid not null references public.connected_apps(id),
  mode text not null check (mode in ('live', 'test')),
  prefix text not null,                 -- shown: mdv_live_ab12...
  key_hash text not null unique,        -- sha256 of the whole key; the key itself is never stored
  created_at timestamptz not null default now(),
  created_by uuid,
  last_used_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid
);

create table public.api_requests (
  id bigint generated always as identity primary key,
  company_id uuid not null,
  app_id uuid,
  key_id uuid,
  mode text,
  method text not null,
  path text not null,
  status integer not null,
  error_code text,
  idempotency_key text,
  duration_ms integer,
  created_at timestamptz not null default now()
);
create index api_requests_key_idx on public.api_requests (key_id, created_at desc);
create index api_requests_app_idx on public.api_requests (app_id, created_at desc);

create table public.idempotency_keys (
  app_id uuid not null references public.connected_apps(id),
  mode text not null,
  key text not null,
  request_hash text not null,
  status integer,                       -- null while the first call is still running
  response jsonb,
  created_at timestamptz not null default now(),
  primary key (app_id, mode, key)
);

create table public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  app_id uuid not null references public.connected_apps(id),
  mode text not null default 'live',
  event text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  response_status integer,
  last_error text,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);
create index webhook_deliveries_due_idx on public.webhook_deliveries (next_attempt_at) where status in ('pending', 'failed');

create trigger connected_apps_audit_fields before insert or update on public.connected_apps for each row execute function public.set_audit_fields();
create trigger connected_apps_audit after insert or update on public.connected_apps for each row execute function public.audit_row();
alter table public.connected_apps enable row level security;
alter table public.api_keys enable row level security;
alter table public.api_requests enable row level security;
alter table public.idempotency_keys enable row level security;
alter table public.webhook_deliveries enable row level security;
create policy connected_apps_select on public.connected_apps for select to authenticated using (deleted_at is null and company_id = public.my_company_id() and public.has_permission('settings.apps', 'view'));
create policy api_keys_select on public.api_keys for select to authenticated using (company_id = public.my_company_id() and public.has_permission('settings.apps', 'view'));
create policy api_requests_select on public.api_requests for select to authenticated using (company_id = public.my_company_id() and public.has_permission('settings.apps', 'view'));
create policy webhook_deliveries_select on public.webhook_deliveries for select to authenticated using (company_id = public.my_company_id() and public.has_permission('settings.apps', 'view'));
revoke all on public.connected_apps, public.api_keys, public.api_requests, public.idempotency_keys, public.webhook_deliveries from anon, authenticated;
grant select (id, company_id, name, slug, project_id, user_id, test_user_id, webhook_url, trusted_payments, active, created_at, created_by, updated_at, updated_by, deleted_at) on public.connected_apps to authenticated;
grant select (id, company_id, app_id, mode, prefix, created_at, created_by, last_used_at, revoked_at, revoked_by) on public.api_keys to authenticated;
grant select on public.api_requests, public.webhook_deliveries to authenticated;
grant all on public.connected_apps, public.api_keys, public.api_requests, public.idempotency_keys, public.webhook_deliveries to service_role;

-- The sandbox company that test keys write to (made once per company, with the same projects).
create or replace function public.ensure_sandbox(p_company uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  select id into v_id from public.companies where settings ->> 'sandbox_of' = p_company::text;
  if v_id is not null then return v_id; end if;
  insert into public.companies (name, legal_name, base_currency, vat_rate, settings)
  select name || ' (sandbox)', coalesce(legal_name, name) || ' (sandbox)', base_currency, vat_rate, jsonb_build_object('sandbox_of', p_company)
  from public.companies where id = p_company returning id into v_id;
  insert into public.projects (company_id, code, name, description, is_default)
  select v_id, code, name, 'Sandbox copy', is_default from public.projects where company_id = p_company and deleted_at is null;
  insert into public.roles (company_id, name, description, is_system) values (v_id, 'Connected app', 'An MDV app using the API (sandbox).', true);
  perform public.grant_connected_app_role(v_id);
  return v_id;
end;
$$;
revoke all on function public.ensure_sandbox(uuid) from public, anon, authenticated;

-- What a connected app may do: customers, packages, subscriptions, invoices and quotations of its
-- project, report payments, read its figures. No approvals, no deleting.
create or replace function public.grant_connected_app_role(p_company uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_role uuid;
  g record;
begin
  select id into v_role from public.roles where company_id = p_company and name = 'Connected app';
  if v_role is null then
    insert into public.roles (company_id, name, description, is_system) values (p_company, 'Connected app', 'An MDV app using the API.', true) returning id into v_role;
  end if;
  for g in select * from (values
    ('catalog', array['view', 'create', 'edit'], 'all'),
    ('subscriptions', array['view', 'create', 'edit'], 'project'),
    ('sales.quotations', array['view', 'create', 'edit'], 'project'),
    ('sales.invoices', array['view', 'create', 'edit'], 'project'),
    ('payments.received', array['view', 'create', 'edit'], 'project'),
    ('payments.balances', array['view'], 'all'),
    ('dashboard', array['view'], 'project')) x(res, acts, scope)
    where exists (select 1 from public.resources where key = x.res) loop
    insert into public.role_grants (role_id, resource_key, actions, scope)
    values (v_role, g.res, (select array_agg(a::public.permission_action) from unnest(g.acts) a), g.scope::public.grant_scope)
    on conflict (role_id, resource_key) do update set actions = excluded.actions, scope = excluded.scope;
  end loop;
  return v_role;
end;
$$;
revoke all on function public.grant_connected_app_role(uuid) from public, anon, authenticated;

-- Register an app (its acting users are made by the app server with the service key, then linked here).
create or replace function public.link_app_users(p_app uuid, p_user uuid, p_test_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps;
  v_role uuid;
  v_sandbox uuid;
  v_test_role uuid;
  v_test_project uuid;
begin
  select * into a from public.connected_apps where id = p_app;
  v_role := public.grant_connected_app_role(a.company_id);
  v_sandbox := public.ensure_sandbox(a.company_id);
  select id into v_test_role from public.roles where company_id = v_sandbox and name = 'Connected app';
  select sp.id into v_test_project from public.projects sp join public.projects p on p.code = sp.code where p.id = a.project_id and sp.company_id = v_sandbox and sp.deleted_at is null;
  update public.profiles set company_id = a.company_id, job_title = 'Connected app' where id = p_user;
  update public.profiles set company_id = v_sandbox, job_title = 'Connected app (sandbox)' where id = p_test_user;
  insert into public.user_roles (user_id, role_id) values (p_user, v_role), (p_test_user, v_test_role) on conflict do nothing;
  insert into public.project_members (project_id, user_id) values (a.project_id, p_user), (v_test_project, p_test_user) on conflict do nothing;
  update public.connected_apps set user_id = p_user, test_user_id = p_test_user where id = p_app;
end;
$$;
revoke all on function public.link_app_users(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.link_app_users(uuid, uuid, uuid), public.ensure_sandbox(uuid), public.grant_connected_app_role(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Webhook events
-- ---------------------------------------------------------------------------
-- Queue an event for the app a record came from (by its slug); sandbox records go to the app in test mode.
create or replace function public.emit_event(p_company uuid, p_app_slug text, p_event text, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_real uuid := p_company;
  v_mode text := 'live';
  a public.connected_apps;
begin
  if p_app_slug is null then return; end if;
  select coalesce((settings ->> 'sandbox_of')::uuid, id), case when settings ? 'sandbox_of' then 'test' else 'live' end into v_real, v_mode from public.companies where id = p_company;
  select * into a from public.connected_apps where company_id = v_real and slug = p_app_slug and active and deleted_at is null;
  if a.id is null or coalesce(a.webhook_url, '') = '' then return; end if;
  insert into public.webhook_deliveries (company_id, app_id, mode, event, payload)
  values (v_real, a.id, v_mode, p_event, jsonb_build_object('id', gen_random_uuid(), 'type', p_event, 'created_at', now(), 'livemode', v_mode = 'live', 'data', p_data));
end;
$$;
revoke all on function public.emit_event(uuid, text, text, jsonb) from public, anon, authenticated;

create or replace function public.invoice_payload(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('object', 'invoice', 'id', d.id, 'number', d.number, 'status', d.status, 'currency', d.currency, 'total', d.total::text,
    'paid', d.paid_total::text, 'balance', d.balance::text, 'issue_date', d.issue_date, 'due_date', d.due_date, 'external_id', d.external_id,
    'customer', jsonb_build_object('id', c.id, 'external_id', c.external_id, 'name', c.name),
    'subscription', case when s.id is not null then jsonb_build_object('id', s.id, 'external_id', s.external_id, 'status', s.status) end,
    'period_start', d.period_start, 'period_end', d.period_end, 'public_path', case when d.public_token is not null then '/p/' || d.public_token end)
  from public.documents d join public.customers c on c.id = d.customer_id left join public.subscriptions s on s.id = d.subscription_id where d.id = p_id;
$$;

create or replace function public.documents_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_slug text;
  v_event text;
begin
  if new.type <> 'invoice' then return null; end if;
  select coalesce(new.source_app, c.source_app) into v_slug from public.customers c where c.id = new.customer_id;
  if v_slug is null then return null; end if;
  v_event := case
    when tg_op = 'INSERT' then 'invoice.created'
    when new.status = old.status then null
    when new.status = 'sent' and old.status = 'draft' then 'invoice.sent'
    when new.status = 'partly_paid' then 'invoice.partly_paid'
    when new.status = 'paid' then 'invoice.paid'
    when new.status = 'void' then 'invoice.void' end;
  if v_event is not null then
    perform public.emit_event(new.company_id, v_slug, v_event, public.invoice_payload(new.id));
  end if;
  -- A paid subscription invoice brings a past-due or suspended subscription back.
  if tg_op = 'UPDATE' and new.status = 'paid' and old.status <> 'paid' and new.subscription_id is not null then
    perform public.subscription_reactivate(new.subscription_id);
  end if;
  return null;
end;
$$;
create trigger documents_events after insert or update of status on public.documents for each row execute function public.documents_events();

create or replace function public.subscription_payload(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('object', 'subscription', 'id', s.id, 'external_id', s.external_id, 'status', s.status, 'cycle', s.cycle, 'quantity', s.quantity,
    'next_billing_date', s.next_billing_date, 'trial_ends_on', s.trial_ends_on, 'cancel_at_period_end', s.cancel_at_period_end,
    'package', jsonb_build_object('id', p.id, 'external_id', p.external_id, 'name', p.name),
    'customer', jsonb_build_object('id', c.id, 'external_id', c.external_id, 'name', c.name))
  from public.subscriptions s join public.packages p on p.id = s.package_id join public.customers c on c.id = s.customer_id where s.id = p_id;
$$;

create or replace function public.subscriptions_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_event text;
begin
  if new.status = old.status then return null; end if;
  v_event := case
    when new.status = 'past_due' then 'subscription.past_due'
    when new.status = 'suspended' then 'subscription.suspended'
    when new.status = 'active' and old.status in ('past_due', 'suspended', 'cancelled') then 'subscription.reactivated'
    when new.status = 'active' and old.status = 'trial' then 'subscription.activated'
    when new.status = 'cancelled' then 'subscription.cancelled' end;
  if v_event is not null then
    perform public.emit_event(new.company_id, coalesce(new.source_app, (select source_app from public.customers where id = new.customer_id)), v_event, public.subscription_payload(new.id));
  end if;
  return null;
end;
$$;
create trigger subscriptions_events after update of status on public.subscriptions for each row execute function public.subscriptions_events();

create or replace function public.payments_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_slug text;
begin
  if new.status = old.status or new.status not in ('confirmed', 'rejected') then return null; end if;
  select coalesce(new.source_app, c.source_app) into v_slug from public.customers c where c.id = new.customer_id;
  perform public.emit_event(new.company_id, v_slug, 'payment.' || new.status, jsonb_build_object('object', 'payment', 'id', new.id, 'external_id', new.external_id,
    'status', new.status, 'amount', new.amount::text, 'currency', new.currency, 'receipt_number', new.receipt_number, 'reference', new.reference,
    'payment_date', new.payment_date, 'rejection_reason', new.rejection_reason,
    'customer', (select jsonb_build_object('id', c.id, 'external_id', c.external_id) from public.customers c where c.id = new.customer_id)));
  return null;
end;
$$;
create trigger payments_events after update of status on public.payments for each row execute function public.payments_events();

-- Back to active when nothing of it is overdue any more.
create or replace function public.subscription_reactivate(p_sub uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.subscriptions where id = p_sub and status in ('past_due', 'suspended'))
     and not exists (select 1 from public.documents where subscription_id = p_sub and type = 'invoice' and status in ('sent', 'partly_paid') and due_date < current_date and deleted_at is null) then
    perform public.set_subscription_status(p_sub, 'active');
  end if;
end;
$$;

-- Status changes by the system (billing, payments): the lock trigger lets these through.
create or replace function public.set_subscription_status(p_id uuid, p_status text, p_cancel boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('mdv.system', 'on', true);
  update public.subscriptions set status = p_status,
    cancelled_at = case when p_status = 'cancelled' then now() else cancelled_at end,
    cancel_at_period_end = case when p_status = 'cancelled' then false else cancel_at_period_end end
  where id = p_id and status is distinct from p_status;
  perform set_config('mdv.system', 'off', true);
end;
$$;
revoke all on function public.set_subscription_status(uuid, text, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The billing job (cron, every 10 minutes; safe to run as often as wanted). Returns what the app
-- should send: new invoices, reminders, trial endings, suspensions.
-- ---------------------------------------------------------------------------
create or replace function public.run_billing(p_today date default current_date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s record;
  d record;
  v_out jsonb := '[]'::jsonb;
  v_lead integer;
  v_grace integer;
  v_offsets integer[];
  v_inv uuid;
  v_due integer;
  v_n integer;
  i integer;
begin
  perform set_config('mdv.system', 'on', true);
  -- Trials: a reminder 3 days before the end, then active (invoiced below).
  for s in select * from public.subscriptions where status = 'trial' and deleted_at is null loop
    if s.trial_ends_on - 3 <= p_today and s.trial_reminded_at is null and s.trial_ends_on > p_today then
      update public.subscriptions set trial_reminded_at = now() where id = s.id;
      v_out := v_out || jsonb_build_object('action', 'trial_ending', 'subscription_id', s.id, 'company_id', s.company_id, 'trial_ends_on', s.trial_ends_on);
    elsif s.trial_ends_on <= p_today then
      perform public.set_subscription_status(s.id, 'active');
    end if;
  end loop;

  -- Invoices: N days before each period (setting invoice_lead_days, default 7); catch up at most 3 periods.
  for s in select sb.*, coalesce((c.settings ->> 'invoice_lead_days')::int, 7) as lead, coalesce((c.settings ->> 'billing_paused')::boolean, false) as paused
           from public.subscriptions sb join public.companies c on c.id = sb.company_id
           where sb.status in ('active', 'past_due', 'suspended') and sb.auto_invoice and sb.deleted_at is null loop
    continue when s.paused;
    for i in 1..3 loop
      exit when s.next_billing_date - s.lead > p_today;
      if s.cancel_at_period_end then
        perform public.set_subscription_status(s.id, 'cancelled');
        exit;
      end if;
      v_inv := public.bill_subscription_period(s.id, s.next_billing_date);
      s.next_billing_date := (s.next_billing_date + public.cycle_interval(s.cycle))::date;
      update public.subscriptions set next_billing_date = s.next_billing_date where id = s.id;
      if v_inv is not null then
        v_out := v_out || jsonb_build_object('action', 'invoice', 'invoice_id', v_inv, 'subscription_id', s.id, 'company_id', s.company_id);
      end if;
    end loop;
  end loop;

  -- Reminders for unpaid subscription invoices (setting reminder_days, default -3, 0, 3, 7, 14 days from due),
  -- the overdue event once, then past due and suspended after the grace days (setting grace_days, default 14).
  for d in select doc.*, coalesce((select array_agg(x::int order by x::int) from jsonb_array_elements_text(c.settings -> 'reminder_days') x), array[-3, 0, 3, 7, 14]) as offsets
           from public.documents doc join public.companies c on c.id = doc.company_id
           where doc.type = 'invoice' and doc.subscription_id is not null and doc.status in ('sent', 'partly_paid') and doc.balance > 0 and doc.deleted_at is null loop
    v_offsets := d.offsets;
    v_due := p_today - d.due_date;
    select count(*) into v_n from unnest(v_offsets) o where o <= v_due;
    if v_n > d.reminder_count then
      update public.documents set reminder_count = v_n where id = d.id;
      v_out := v_out || jsonb_build_object('action', 'reminder', 'invoice_id', d.id, 'company_id', d.company_id, 'days', v_due);
    end if;
    if v_due > 0 and d.overdue_notified_at is null then
      update public.documents set overdue_notified_at = now() where id = d.id;
      perform public.emit_event(d.company_id, d.source_app, 'invoice.overdue', public.invoice_payload(d.id));
    end if;
  end loop;
  for s in select sb.id, sb.company_id, sb.status, min(doc.due_date) as oldest, coalesce((c.settings ->> 'grace_days')::int, 14) as grace
           from public.subscriptions sb join public.companies c on c.id = sb.company_id
           join public.documents doc on doc.subscription_id = sb.id and doc.type = 'invoice' and doc.status in ('sent', 'partly_paid') and doc.balance > 0 and doc.deleted_at is null
           where sb.status in ('active', 'past_due') and sb.deleted_at is null and doc.due_date < p_today
           group by sb.id, sb.company_id, sb.status, c.settings loop
    if p_today > s.oldest + s.grace then
      perform public.set_subscription_status(s.id, 'suspended');
      v_out := v_out || jsonb_build_object('action', 'suspended', 'subscription_id', s.id, 'company_id', s.company_id);
    elsif s.status = 'active' then
      perform public.set_subscription_status(s.id, 'past_due');
    end if;
  end loop;
  perform set_config('mdv.system', 'off', true);
  return v_out;
end;
$$;
revoke all on function public.run_billing(date) from public, anon, authenticated;
grant execute on function public.run_billing(date) to service_role;

-- ---------------------------------------------------------------------------
-- The API: each call acts as the app's own user (its role and project decide what it may do)
-- ---------------------------------------------------------------------------
create or replace function public.api_begin(p_app uuid, p_mode text)
returns public.connected_apps language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps;
  v_user uuid;
begin
  select * into a from public.connected_apps where id = p_app and active and deleted_at is null;
  v_user := case when p_mode = 'test' then a.test_user_id else a.user_id end;
  if a.id is null or v_user is null then
    raise exception 'This app is not connected' using errcode = '42501', hint = 'app_inactive';
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  -- In the sandbox the app's project is the sandbox copy.
  if p_mode = 'test' then
    select sp.id into a.project_id from public.projects sp join public.projects p on p.code = sp.code
    where p.id = a.project_id and sp.company_id = public.my_company_id() and sp.deleted_at is null;
  end if;
  return a;
end;
$$;

create or replace function public.customer_payload(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('object', 'customer', 'id', c.id, 'external_id', c.external_id, 'name', c.name, 'kind', c.kind, 'email', c.email, 'phone', c.phone,
    'tin', c.tin, 'vrn', c.vrn, 'address', c.address, 'city', c.city, 'currency', c.currency, 'terms_days', c.terms_days, 'language', c.language)
  from public.customers c where c.id = p_id;
$$;

-- Find a customer of the caller's company by id or by the app's own id for it.
create or replace function public.api_customer_id(p_app_slug text, p_ref text)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.customers where company_id = public.my_company_id() and deleted_at is null
    and ((p_ref ~ '^[0-9a-f-]{36}$' and id = p_ref::uuid) or (source_app = p_app_slug and external_id = p_ref))
  limit 1;
$$;

create or replace function public.api_upsert_customer(p_app uuid, p_mode text, p_external_id text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps := public.api_begin(p_app, p_mode);
  v_id uuid;
begin
  if coalesce(trim(p ->> 'name'), '') = '' then
    raise exception 'name is required' using errcode = '22023', hint = 'validation';
  end if;
  select id into v_id from public.customers where company_id = public.my_company_id() and source_app = a.slug and external_id = p_external_id and deleted_at is null;
  if v_id is null then
    if not public.has_permission('catalog.customers', 'create') then raise exception 'not allowed' using errcode = '42501', hint = 'permission_denied'; end if;
    insert into public.customers (company_id, kind, name, email, phone, tin, vrn, address, city, currency, terms_days, language, source_app, external_id)
    values (public.my_company_id(), coalesce(nullif(p ->> 'kind', ''), 'company'), trim(p ->> 'name'), nullif(lower(trim(p ->> 'email')), ''), nullif(p ->> 'phone', ''),
      nullif(p ->> 'tin', ''), nullif(p ->> 'vrn', ''), nullif(p ->> 'address', ''), nullif(p ->> 'city', ''), coalesce(nullif(p ->> 'currency', ''), 'TZS'),
      coalesce(nullif(p ->> 'terms_days', '')::int, 30), coalesce(nullif(p ->> 'language', ''), 'en'), a.slug, p_external_id)
    returning id into v_id;
  else
    if not public.has_permission('catalog.customers', 'edit') then raise exception 'not allowed' using errcode = '42501', hint = 'permission_denied'; end if;
    update public.customers set kind = coalesce(nullif(p ->> 'kind', ''), kind), name = trim(p ->> 'name'),
      email = case when p ? 'email' then nullif(lower(trim(p ->> 'email')), '') else email end, phone = case when p ? 'phone' then nullif(p ->> 'phone', '') else phone end,
      tin = case when p ? 'tin' then nullif(p ->> 'tin', '') else tin end, vrn = case when p ? 'vrn' then nullif(p ->> 'vrn', '') else vrn end,
      address = case when p ? 'address' then nullif(p ->> 'address', '') else address end, city = case when p ? 'city' then nullif(p ->> 'city', '') else city end,
      terms_days = coalesce(nullif(p ->> 'terms_days', '')::int, terms_days), language = coalesce(nullif(p ->> 'language', ''), language)
    where id = v_id;
  end if;
  return public.customer_payload(v_id);
end;
$$;

create or replace function public.api_customer_balance(p_app uuid, p_mode text, p_ref text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps := public.api_begin(p_app, p_mode);
  v_id uuid := public.api_customer_id(a.slug, p_ref);
  b record;
begin
  if v_id is null then raise exception 'customer not found' using errcode = 'P0002', hint = 'customer_not_found'; end if;
  select * into b from public.customer_balances() where customer_id = v_id;
  return jsonb_build_object('object', 'balance', 'customer_id', v_id, 'currency', 'TZS', 'outstanding', coalesce(b.outstanding, 0)::text, 'overdue', coalesce(b.overdue, 0)::text,
    'credit', coalesce(b.credit, 0)::text, 'open_invoices', coalesce(b.open_invoices, 0), 'last_payment', b.last_payment);
end;
$$;

create or replace function public.api_upsert_package(p_app uuid, p_mode text, p_external_id text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps := public.api_begin(p_app, p_mode);
  v_id uuid;
begin
  if not public.has_permission('subscriptions.packages', 'create') then raise exception 'not allowed' using errcode = '42501', hint = 'permission_denied'; end if;
  select id into v_id from public.packages where company_id = public.my_company_id() and source_app = a.slug and external_id = p_external_id and deleted_at is null;
  if v_id is null then
    insert into public.packages (company_id, project_id, code, name, description, currency, price_month, price_quarter, price_year, units_included, unit_name, extra_unit_price_month, vat_rate, trial_days, active, source_app, external_id)
    values (public.my_company_id(), a.project_id, nullif(p ->> 'code', ''), coalesce(nullif(trim(p ->> 'name'), ''), p_external_id), nullif(p ->> 'description', ''), coalesce(nullif(p ->> 'currency', ''), 'TZS'),
      coalesce(nullif(p ->> 'price_month', '')::numeric, 0), nullif(p ->> 'price_quarter', '')::numeric, nullif(p ->> 'price_year', '')::numeric, coalesce(nullif(p ->> 'units_included', '')::int, 0), coalesce(nullif(p ->> 'unit_name', ''), 'unit'),
      coalesce(nullif(p ->> 'extra_unit_price_month', '')::numeric, 0), coalesce(nullif(p ->> 'vat_rate', '')::numeric, 18), coalesce(nullif(p ->> 'trial_days', '')::int, 0), coalesce((p ->> 'active')::boolean, true), a.slug, p_external_id)
    returning id into v_id;
  else
    update public.packages set name = coalesce(nullif(trim(p ->> 'name'), ''), name), description = case when p ? 'description' then nullif(p ->> 'description', '') else description end,
      price_month = coalesce(nullif(p ->> 'price_month', '')::numeric, price_month), price_quarter = case when p ? 'price_quarter' then nullif(p ->> 'price_quarter', '')::numeric else price_quarter end,
      price_year = case when p ? 'price_year' then nullif(p ->> 'price_year', '')::numeric else price_year end,
      units_included = coalesce(nullif(p ->> 'units_included', '')::int, units_included), unit_name = coalesce(nullif(p ->> 'unit_name', ''), unit_name),
      extra_unit_price_month = coalesce(nullif(p ->> 'extra_unit_price_month', '')::numeric, extra_unit_price_month), vat_rate = coalesce(nullif(p ->> 'vat_rate', '')::numeric, vat_rate),
      trial_days = coalesce(nullif(p ->> 'trial_days', '')::int, trial_days), active = coalesce((p ->> 'active')::boolean, active)
    where id = v_id;
  end if;
  return (select jsonb_build_object('object', 'package', 'id', id, 'external_id', external_id, 'name', name, 'currency', currency, 'price_month', price_month::text,
    'price_quarter', price_quarter::text, 'price_year', price_year::text, 'units_included', units_included, 'extra_unit_price_month', extra_unit_price_month::text, 'trial_days', trial_days, 'active', active) from public.packages where id = v_id);
end;
$$;

create or replace function public.api_package_id(p_app_slug text, p_ref text)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.packages where company_id = public.my_company_id() and deleted_at is null
    and ((p_ref ~ '^[0-9a-f-]{36}$' and id = p_ref::uuid) or (source_app = p_app_slug and external_id = p_ref)) limit 1;
$$;

create or replace function public.api_subscription_id(p_app_slug text, p_ref text)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.subscriptions where company_id = public.my_company_id() and deleted_at is null
    and ((p_ref ~ '^[0-9a-f-]{36}$' and id = p_ref::uuid) or (source_app = p_app_slug and external_id = p_ref)) limit 1;
$$;

create or replace function public.api_create_subscription(p_app uuid, p_mode text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps := public.api_begin(p_app, p_mode);
  v_cust uuid := public.api_customer_id(a.slug, p ->> 'customer');
  v_pkg uuid := public.api_package_id(a.slug, p ->> 'package');
  v_id uuid;
begin
  if v_cust is null then raise exception 'customer not found (send it first with PUT /customers/by-external/{id})' using errcode = 'P0002', hint = 'customer_not_found'; end if;
  if v_pkg is null then raise exception 'package not found' using errcode = 'P0002', hint = 'package_not_found'; end if;
  if p ->> 'external_id' is not null then
    select id into v_id from public.subscriptions where company_id = public.my_company_id() and source_app = a.slug and external_id = p ->> 'external_id' and deleted_at is null;
    if v_id is not null then return public.subscription_payload(v_id); end if;
  end if;
  v_id := public.start_subscription(p || jsonb_build_object('customer_id', v_cust, 'package_id', v_pkg, 'source_app', a.slug));
  return public.subscription_payload(v_id);
end;
$$;

-- action: change (package, quantity, cycle, billing_emails), cancel (at_period_end), resume.
create or replace function public.api_update_subscription(p_app uuid, p_mode text, p_ref text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps := public.api_begin(p_app, p_mode);
  v_id uuid := public.api_subscription_id(a.slug, p_ref);
  v_pkg uuid;
  r jsonb;
begin
  if v_id is null then raise exception 'subscription not found' using errcode = 'P0002', hint = 'subscription_not_found'; end if;
  if (p ->> 'action') = 'cancel' then
    perform public.cancel_subscription(v_id, coalesce((p ->> 'at_period_end')::boolean, true));
  elsif (p ->> 'action') = 'resume' then
    perform public.resume_subscription(v_id);
  else
    if p ? 'package' then
      v_pkg := public.api_package_id(a.slug, p ->> 'package');
      if v_pkg is null then raise exception 'package not found' using errcode = 'P0002', hint = 'package_not_found'; end if;
    end if;
    r := public.change_subscription(v_id, (p - 'package' - 'action') || case when v_pkg is not null then jsonb_build_object('package_id', v_pkg) else '{}'::jsonb end);
  end if;
  return public.subscription_payload(v_id) || jsonb_build_object('change', r);
end;
$$;

create or replace function public.api_get_subscription(p_app uuid, p_mode text, p_ref text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps := public.api_begin(p_app, p_mode);
  v_id uuid := public.api_subscription_id(a.slug, p_ref);
begin
  if v_id is null then raise exception 'subscription not found' using errcode = 'P0002', hint = 'subscription_not_found'; end if;
  perform public.subscription_for(v_id, 'view');
  return public.subscription_payload(v_id) || jsonb_build_object('invoices', coalesce((select jsonb_agg(public.invoice_payload(d.id) order by d.issue_date desc, d.created_at desc)
    from public.documents d where d.subscription_id = v_id and d.type = 'invoice' and d.status <> 'draft' and d.deleted_at is null), '[]'::jsonb));
end;
$$;

create or replace function public.api_document_payload(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('object', d.type, 'id', d.id, 'number', d.number, 'status', d.status, 'currency', d.currency, 'issue_date', d.issue_date, 'due_date', d.due_date,
    'valid_until', d.valid_until, 'subtotal', d.subtotal::text, 'vat', d.vat_total::text, 'total', d.total::text, 'paid', d.paid_total::text, 'balance', d.balance::text,
    'external_id', d.external_id, 'customer', jsonb_build_object('id', c.id, 'external_id', c.external_id, 'name', c.name),
    'public_path', case when d.public_token is not null then '/p/' || d.public_token end,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('description', l.description, 'quantity', l.quantity::text, 'unit', l.unit, 'unit_price', l.unit_price::text,
      'discount_pct', l.discount_pct::text, 'vat_rate', l.vat_rate::text, 'total', l.line_total::text) order by l.seq) from public.document_lines l where l.document_id = d.id and l.deleted_at is null), '[]'::jsonb))
  from public.documents d join public.customers c on c.id = d.customer_id where d.id = p_id;
$$;

-- A quotation or invoice from an app; send: true numbers and sends it (the app server emails it).
create or replace function public.api_create_document(p_app uuid, p_mode text, p_type text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps := public.api_begin(p_app, p_mode);
  v_cust uuid := public.api_customer_id(a.slug, p ->> 'customer');
  v_id uuid;
begin
  if p_type not in ('quotation', 'invoice') then raise exception 'type must be quotation or invoice' using errcode = '22023', hint = 'validation'; end if;
  if v_cust is null then raise exception 'customer not found' using errcode = 'P0002', hint = 'customer_not_found'; end if;
  if p ->> 'external_id' is not null then
    select id into v_id from public.documents where company_id = public.my_company_id() and source_app = a.slug and external_id = p ->> 'external_id' and deleted_at is null;
    if v_id is not null then return public.api_document_payload(v_id) || jsonb_build_object('existing', true); end if;
  end if;
  v_id := public.save_document(null, jsonb_build_object('type', p_type, 'customer_id', v_cust, 'project_id', a.project_id, 'currency', coalesce(p ->> 'currency', (select currency from public.customers where id = v_cust)),
    'fx_rate', coalesce(p ->> 'fx_rate', '1'), 'reference', p ->> 'reference', 'subject', p ->> 'subject', 'notes', p ->> 'notes', 'due_date', p ->> 'due_date', 'valid_until', p ->> 'valid_until',
    'prices_include_vat', coalesce((p ->> 'prices_include_vat')::boolean, false)), coalesce(p -> 'lines', '[]'::jsonb));
  perform set_config('mdv.system', 'on', true);
  update public.documents set source_app = a.slug, external_id = nullif(p ->> 'external_id', '') where id = v_id;
  perform set_config('mdv.system', 'off', true);
  if coalesce((p ->> 'send')::boolean, false) then
    perform public.issue_document(v_id);
  end if;
  return public.api_document_payload(v_id);
end;
$$;

create or replace function public.api_get_document(p_app uuid, p_mode text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps := public.api_begin(p_app, p_mode);
begin
  perform public.document_for(p_id, 'view');
  return public.api_document_payload(p_id);
end;
$$;

-- A payment reported by an app: pending (the accountant confirms) unless the app is trusted for payments.
create or replace function public.api_report_payment(p_app uuid, p_mode text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps := public.api_begin(p_app, p_mode);
  v_cust uuid := public.api_customer_id(a.slug, p ->> 'customer');
  v_id uuid;
  v_inv uuid := nullif(p ->> 'invoice_id', '')::uuid;
begin
  if v_cust is null then raise exception 'customer not found' using errcode = 'P0002', hint = 'customer_not_found'; end if;
  if p ->> 'external_id' is not null then
    select id into v_id from public.payments where company_id = public.my_company_id() and source_app = a.slug and external_id = p ->> 'external_id' and deleted_at is null;
  end if;
  if v_id is null then
    v_id := public.record_payment(jsonb_build_object('customer_id', v_cust, 'project_id', a.project_id, 'payment_date', p ->> 'payment_date', 'amount', p ->> 'amount', 'currency', p ->> 'currency',
      'fx_rate', p ->> 'fx_rate', 'method', coalesce(p ->> 'method', 'other'), 'reference', p ->> 'reference', 'source', 'api', 'notes', p ->> 'notes'),
      case when v_inv is not null then jsonb_build_array(jsonb_build_object('invoice_id', v_inv, 'amount', p ->> 'amount')) end, a.trusted_payments);
    perform set_config('mdv.system', 'on', true);
    update public.payments set source_app = a.slug, external_id = nullif(p ->> 'external_id', '') where id = v_id;
    perform set_config('mdv.system', 'off', true);
  end if;
  return (select jsonb_build_object('object', 'payment', 'id', id, 'external_id', external_id, 'status', status, 'amount', amount::text, 'currency', currency,
    'receipt_number', receipt_number, 'unallocated', unallocated::text) from public.payments where id = v_id);
end;
$$;

-- One-off sale: the customer (by external id, created if new), lines, and the invoice: draft, send, or paid
-- (sent and a payment recorded against it).
create or replace function public.api_record_sale(p_app uuid, p_mode text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps := public.api_begin(p_app, p_mode);
  v_doc jsonb;
  v_mode text := coalesce(nullif(p ->> 'invoice', ''), 'send');
begin
  if p -> 'customer' is not null and jsonb_typeof(p -> 'customer') = 'object' then
    perform public.api_upsert_customer(p_app, p_mode, p -> 'customer' ->> 'external_id', p -> 'customer');
    p := jsonb_set(p, '{customer}', to_jsonb(p -> 'customer' ->> 'external_id'));
  end if;
  v_doc := public.api_create_document(p_app, p_mode, 'invoice', p || jsonb_build_object('send', v_mode in ('send', 'paid')));
  if v_mode = 'paid' and (v_doc ->> 'existing') is null then
    perform public.api_report_payment(p_app, p_mode, jsonb_build_object('customer', v_doc -> 'customer' ->> 'id', 'invoice_id', v_doc ->> 'id', 'amount', v_doc ->> 'total',
      'currency', v_doc ->> 'currency', 'method', coalesce(p -> 'payment' ->> 'method', 'other'), 'reference', p -> 'payment' ->> 'reference',
      'external_id', p -> 'payment' ->> 'external_id', 'payment_date', p -> 'payment' ->> 'payment_date'));
    v_doc := public.api_document_payload((v_doc ->> 'id')::uuid);
  end if;
  return v_doc;
end;
$$;

create or replace function public.api_summary(p_app uuid, p_mode text, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.connected_apps := public.api_begin(p_app, p_mode);
  v jsonb := public.dashboard_summary(p_from, p_to, a.project_id);
begin
  return jsonb_build_object('object', 'summary', 'project', (select code from public.projects where id = a.project_id), 'from', p_from, 'to', p_to, 'currency', 'TZS',
    'invoiced', v ->> 'invoiced', 'received', v ->> 'received', 'outstanding', v ->> 'outstanding', 'overdue', v ->> 'overdue', 'advances', v ->> 'advances',
    'active_subscriptions', (select count(*) from public.subscriptions where project_id = a.project_id and status in ('trial', 'active', 'past_due') and deleted_at is null),
    'monthly_recurring', (select coalesce(sum(public.subscription_period_price(package_id, cycle, quantity) / public.cycle_months(cycle)), 0)::text
                          from public.subscriptions where project_id = a.project_id and status in ('active', 'past_due') and deleted_at is null));
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array['api_begin(uuid, text)', 'api_upsert_customer(uuid, text, text, jsonb)', 'api_customer_balance(uuid, text, text)', 'api_upsert_package(uuid, text, text, jsonb)',
    'api_create_subscription(uuid, text, jsonb)', 'api_get_subscription(uuid, text, text)', 'api_update_subscription(uuid, text, text, jsonb)', 'api_create_document(uuid, text, text, jsonb)', 'api_get_document(uuid, text, uuid)',
    'api_report_payment(uuid, text, jsonb)', 'api_record_sale(uuid, text, jsonb)', 'api_summary(uuid, text, date, date)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

grant execute on function public.start_subscription(jsonb), public.change_subscription(uuid, jsonb), public.cancel_subscription(uuid, boolean),
  public.resume_subscription(uuid), public.subscription_period_price(uuid, text, integer) to authenticated;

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
    when 'transfers' then 'funds.accounts'
    when 'expenses' then 'funds.expenses'
    when 'expense_categories' then 'funds.expenses'
    when 'fund_requests' then 'funds.requests'
    when 'budgets' then 'funds.budgets'
    when 'bank_statement_lines' then 'funds.reconcile'
    when 'packages' then 'subscriptions.packages'
    when 'subscriptions' then 'subscriptions.list'
  end;
$$;

-- The Connected app role is made by seed_base.sql (after the menu exists) and when an app is linked.
