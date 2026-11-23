-- MDV Accounts, phase 4: transfers, expenses (approval above a limit, monthly repeats), fund requests
-- (finance manager then director; paying records the expense), budgets, bank statement import with
-- matching, account balances, project funds, the dashboard figures and the reports.

insert into public.resources (key, parent_key, name, label_prefix, path, icon, sort_order) values
  ('funds', null, 'Funds', '4', null, 'bar-chart-3', 400),
  ('funds.overview', 'funds', 'Project funds', null, '/funds', null, 401),
  ('funds.expenses', 'funds', 'Expenses', null, '/funds/expenses', null, 402),
  ('funds.requests', 'funds', 'Fund requests', null, '/funds/requests', null, 403),
  ('funds.requests.final', 'funds.requests', 'Fund requests: director approval', null, null, null, 403),
  ('funds.budgets', 'funds', 'Budgets', null, '/funds/budgets', null, 404),
  ('funds.accounts', 'funds', 'Money accounts', null, '/funds/accounts', null, 405),
  ('funds.reconcile', 'funds', 'Reconciliation', null, '/funds/reconcile', null, 406),
  ('reports', null, 'Reports', '5', '/reports', 'bar-chart-3', 500)
on conflict (key) do update set parent_key = excluded.parent_key, name = excluded.name, label_prefix = excluded.label_prefix, path = excluded.path, icon = excluded.icon, sort_order = excluded.sort_order;

-- ---------------------------------------------------------------------------
-- Transfers between accounts (never income or expense)
-- ---------------------------------------------------------------------------
create table public.transfers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  from_account_id uuid not null references public.money_accounts(id),
  to_account_id uuid not null references public.money_accounts(id),
  transfer_date date not null default current_date,
  amount numeric(14,2) not null check (amount > 0),
  reference text,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz,
  check (from_account_id <> to_account_id)
);
select public.apply_standard_table('transfers', 'funds.accounts');

-- ---------------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------------
create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create unique index expense_categories_name_idx on public.expense_categories (company_id, lower(name)) where deleted_at is null;
select public.apply_standard_table('expense_categories', 'funds.expenses');
drop policy if exists expense_categories_select on public.expense_categories;
create policy expense_categories_select on public.expense_categories for select to authenticated
  using (deleted_at is null and company_id = public.my_company_id());

create table public.fund_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  project_id uuid not null references public.projects(id),
  category_id uuid references public.expense_categories(id),
  purpose text not null,
  amount numeric(14,2) not null check (amount > 0),
  needed_by date,
  status text not null default 'submitted' check (status in ('submitted', 'approved_fm', 'approved', 'rejected', 'paid')),
  fm_approved_by uuid,
  fm_approved_at timestamptz,
  approved_by uuid,
  approved_at timestamptz,
  rejection_reason text,
  rejected_by uuid,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
select public.apply_standard_table('fund_requests', 'funds.requests');

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  project_id uuid not null references public.projects(id),
  category_id uuid references public.expense_categories(id),
  expense_date date not null default current_date,
  supplier text,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),     -- what was paid, VAT included
  vat_amount numeric(14,2) not null default 0 check (vat_amount >= 0),
  currency text not null default 'TZS' check (currency in ('TZS', 'USD')),
  fx_rate numeric(14,6) not null default 1 check (fx_rate > 0),
  amount_tzs numeric(14,2) generated always as (round(amount * fx_rate, 2)) stored,
  method text not null default 'bank' check (method in ('bank', 'mpesa', 'tigopesa', 'airtel', 'halopesa', 'cash', 'cheque', 'card', 'other')),
  account_id uuid references public.money_accounts(id),
  reference text,
  status text not null default 'approved' check (status in ('pending_approval', 'approved', 'rejected')),
  approved_by uuid,
  approved_at timestamptz,
  rejection_reason text,
  fund_request_id uuid references public.fund_requests(id),
  repeat_monthly boolean not null default false,        -- a template: copied each month
  repeat_of uuid references public.expenses(id),
  repeat_period date,                                   -- first day of the month a copy is for
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz,
  check (vat_amount <= amount)
);
create unique index expenses_repeat_idx on public.expenses (repeat_of, repeat_period) where repeat_of is not null;
create index expenses_date_idx on public.expenses (company_id, expense_date desc) where deleted_at is null;
select public.apply_standard_table('expenses', 'funds.expenses');

-- Above the company's approval limit (TZS, setting expense_approval_limit, default 1,000,000) an
-- expense waits for an approver; below it, or recorded by an approver, it is approved at once.
create or replace function public.expenses_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_limit numeric;
begin
  if tg_op = 'INSERT' then
    if current_setting('mdv.system', true) = 'on' then return new; end if;
    select coalesce((settings ->> 'expense_approval_limit')::numeric, 1000000) into v_limit from public.companies where id = new.company_id;
    if round(new.amount * new.fx_rate, 2) > v_limit and not public.has_permission('funds.expenses', 'approve') then
      new.status := 'pending_approval';
    else
      new.status := 'approved';
      new.approved_by := auth.uid();
      new.approved_at := now();
    end if;
    return new;
  end if;
  if current_setting('mdv.system', true) is distinct from 'on' then
    if new.status is distinct from old.status then
      raise exception 'Use Approve or Reject' using errcode = '42501', hint = 'use_rpc';
    end if;
    if old.status = 'approved' and old.approved_by is distinct from auth.uid() and round(new.amount * new.fx_rate, 2) is distinct from round(old.amount * old.fx_rate, 2)
       and not public.has_permission('funds.expenses', 'approve') then
      raise exception 'Only an approver can change the amount of an approved expense' using errcode = '42501', hint = 'permission_denied';
    end if;
  end if;
  return new;
end;
$$;
create trigger expenses_rules before insert or update on public.expenses for each row execute function public.expenses_rules();

create or replace function public.decide_expense(p_id uuid, p_approve boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  e public.expenses;
begin
  select * into e from public.expenses where id = p_id and deleted_at is null;
  if e.id is null or not public.row_access('funds.expenses', 'approve', e.company_id, e.created_by, e.project_id) then
    raise exception 'Expense not found, or you may not approve it' using errcode = '42501', hint = 'permission_denied';
  end if;
  if e.status <> 'pending_approval' then
    raise exception 'This expense is already %', e.status using errcode = '23514', hint = 'illegal_transition';
  end if;
  if not p_approve and coalesce(trim(p_reason), '') = '' then
    raise exception 'Give the reason' using errcode = '23514', hint = 'reason_required';
  end if;
  perform set_config('mdv.system', 'on', true);
  update public.expenses set status = case when p_approve then 'approved' else 'rejected' end,
    approved_by = case when p_approve then auth.uid() end, approved_at = case when p_approve then now() end,
    rejection_reason = case when p_approve then null else trim(p_reason) end
  where id = p_id;
  perform set_config('mdv.system', 'off', true);
end;
$$;

-- Monthly expenses (server rent, SMS bundles): one copy per template per month, approved, on the
-- template's day of month. Safe to run as often as wanted (cron).
create or replace function public.run_recurring_expenses(p_today date default current_date)
returns integer language plpgsql security definer set search_path = public as $$
declare
  t public.expenses;
  v_period date := date_trunc('month', p_today)::date;
  v_day date;
  n integer := 0;
begin
  perform set_config('mdv.system', 'on', true);
  for t in select * from public.expenses where repeat_monthly and deleted_at is null and status = 'approved' and expense_date < v_period loop
    v_day := least(v_period + (extract(day from t.expense_date)::int - 1), (v_period + interval '1 month' - interval '1 day')::date);
    continue when v_day > p_today;
    insert into public.expenses (company_id, project_id, category_id, expense_date, supplier, description, amount, vat_amount, currency, fx_rate, method, account_id,
      reference, status, approved_at, repeat_of, repeat_period, created_by)
    values (t.company_id, t.project_id, t.category_id, v_day, t.supplier, t.description, t.amount, t.vat_amount, t.currency, t.fx_rate, t.method, t.account_id,
      null, 'approved', now(), t.id, v_period, t.created_by)
    on conflict do nothing;
    if found then n := n + 1; end if;
  end loop;
  perform set_config('mdv.system', 'off', true);
  return n;
end;
$$;
revoke all on function public.run_recurring_expenses(date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Fund requests: finance manager approves, then the director; paying records the expense.
-- ---------------------------------------------------------------------------
create or replace function public.fund_requests_rules()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and current_setting('mdv.system', true) is distinct from 'on' then
    if new.status is distinct from old.status then
      raise exception 'Use the request actions' using errcode = '42501', hint = 'use_rpc';
    end if;
    if old.status <> 'submitted' and (new.amount, new.purpose, new.project_id) is distinct from (old.amount, old.purpose, old.project_id) then
      raise exception 'An approved request cannot be changed' using errcode = '23514', hint = 'request_locked';
    end if;
  end if;
  if tg_op = 'INSERT' and current_setting('mdv.system', true) is distinct from 'on' then
    new.status := 'submitted';
  end if;
  return new;
end;
$$;
create trigger fund_requests_rules before insert or update on public.fund_requests for each row execute function public.fund_requests_rules();

create or replace function public.decide_fund_request(p_id uuid, p_approve boolean, p_reason text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  f public.fund_requests;
  v_new text;
begin
  select * into f from public.fund_requests where id = p_id and deleted_at is null;
  if f.id is null or f.company_id is distinct from public.my_company_id() then
    raise exception 'Request not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if f.status = 'submitted' then
    if not public.row_access('funds.requests', 'approve', f.company_id, f.created_by, f.project_id) then
      raise exception 'The finance manager decides this step' using errcode = '42501', hint = 'permission_denied';
    end if;
  elsif f.status = 'approved_fm' then
    if not public.has_permission('funds.requests.final', 'approve') then
      raise exception 'The director decides this step' using errcode = '42501', hint = 'permission_denied';
    end if;
  else
    raise exception 'This request is already %', f.status using errcode = '23514', hint = 'illegal_transition';
  end if;
  if not p_approve and coalesce(trim(p_reason), '') = '' then
    raise exception 'Give the reason' using errcode = '23514', hint = 'reason_required';
  end if;
  v_new := case when not p_approve then 'rejected' when f.status = 'submitted' then 'approved_fm' else 'approved' end;
  perform set_config('mdv.system', 'on', true);
  update public.fund_requests set status = v_new,
    fm_approved_by = case when f.status = 'submitted' and p_approve then auth.uid() else fm_approved_by end,
    fm_approved_at = case when f.status = 'submitted' and p_approve then now() else fm_approved_at end,
    approved_by = case when f.status = 'approved_fm' and p_approve then auth.uid() else approved_by end,
    approved_at = case when f.status = 'approved_fm' and p_approve then now() else approved_at end,
    rejection_reason = case when p_approve then null else trim(p_reason) end,
    rejected_by = case when p_approve then null else auth.uid() end
  where id = p_id;
  perform set_config('mdv.system', 'off', true);
  perform public.audit_write(case when p_approve then 'approve' else 'reject' end, 'fund_requests', p_id::text, null, jsonb_build_object('status', v_new, 'reason', p_reason));
  return v_new;
end;
$$;

-- Paying an approved request records the expense (approved) and closes the request.
create or replace function public.pay_fund_request(p_id uuid, p_account uuid, p_method text, p_reference text default null, p_date date default current_date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  f public.fund_requests;
  v_exp uuid;
begin
  select * into f from public.fund_requests where id = p_id and deleted_at is null;
  if f.id is null or not public.has_permission('funds.expenses', 'create') or f.company_id is distinct from public.my_company_id() then
    raise exception 'Request not found, or you may not pay it' using errcode = '42501', hint = 'permission_denied';
  end if;
  if f.status <> 'approved' then
    raise exception 'Only a fully approved request is paid' using errcode = '23514', hint = 'not_approved';
  end if;
  perform set_config('mdv.system', 'on', true);
  insert into public.expenses (company_id, project_id, category_id, expense_date, description, amount, method, account_id, reference, status, approved_by, approved_at, fund_request_id, created_by)
  values (f.company_id, f.project_id, f.category_id, coalesce(p_date, current_date), f.purpose, f.amount, coalesce(p_method, 'bank'), p_account, nullif(trim(p_reference), ''),
    'approved', f.approved_by, f.approved_at, f.id, auth.uid())
  returning id into v_exp;
  update public.fund_requests set status = 'paid', paid_at = now() where id = p_id;
  perform set_config('mdv.system', 'off', true);
  return v_exp;
end;
$$;

-- ---------------------------------------------------------------------------
-- Budgets
-- ---------------------------------------------------------------------------
create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  project_id uuid not null references public.projects(id),
  year integer not null check (year between 2000 and 2100),
  category_id uuid references public.expense_categories(id),   -- null: the project's whole budget
  amount numeric(14,2) not null check (amount >= 0),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create unique index budgets_unique_idx on public.budgets (project_id, year, coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid)) where deleted_at is null;
select public.apply_standard_table('budgets', 'funds.budgets');

-- ---------------------------------------------------------------------------
-- Bank and mobile money statements: import, match, confirm
-- ---------------------------------------------------------------------------
create table public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  account_id uuid not null references public.money_accounts(id),
  import_batch uuid not null,
  line_date date not null,
  description text,
  reference text,
  amount numeric(14,2) not null check (amount <> 0),   -- money in positive, money out negative
  status text not null default 'unmatched' check (status in ('unmatched', 'suggested', 'matched', 'ignored')),
  matched_type text check (matched_type in ('payment', 'expense', 'transfer')),
  matched_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create index bank_statement_lines_account_idx on public.bank_statement_lines (account_id, line_date) where deleted_at is null;
create unique index bank_statement_lines_dedupe_idx on public.bank_statement_lines (account_id, line_date, amount, coalesce(reference, ''), coalesce(description, '')) where deleted_at is null;
select public.apply_standard_table('bank_statement_lines', 'funds.reconcile');

-- Suggest a match for each unmatched line: same account and amount, within 3 days, the reference
-- found if there is one; confirmed or changed by the accountant. Returns how many were suggested.
create or replace function public.suggest_statement_matches(p_account uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  l public.bank_statement_lines;
  v_type text;
  v_id uuid;
  n integer := 0;
begin
  if not public.has_permission('funds.reconcile', 'edit') then
    raise exception 'You may not reconcile' using errcode = '42501', hint = 'permission_denied';
  end if;
  for l in select * from public.bank_statement_lines where account_id = p_account and status = 'unmatched' and deleted_at is null and company_id = public.my_company_id() loop
    v_type := null; v_id := null;
    if l.amount > 0 then
      select 'payment', p.id into v_type, v_id from public.payments p
      where p.account_id = l.account_id and p.amount = l.amount and p.status in ('pending', 'confirmed') and p.deleted_at is null
        and abs(p.payment_date - l.line_date) <= 3
        and not exists (select 1 from public.bank_statement_lines x where x.matched_type = 'payment' and x.matched_id = p.id and x.deleted_at is null)
      order by (l.reference is not null and p.reference is not null and (position(lower(p.reference) in lower(coalesce(l.reference, '') || ' ' || coalesce(l.description, ''))) > 0)) desc,
               abs(p.payment_date - l.line_date)
      limit 1;
    else
      select 'expense', e.id into v_type, v_id from public.expenses e
      where e.account_id = l.account_id and e.amount = -l.amount and e.status = 'approved' and e.deleted_at is null and abs(e.expense_date - l.line_date) <= 3
        and not exists (select 1 from public.bank_statement_lines x where x.matched_type = 'expense' and x.matched_id = e.id and x.deleted_at is null)
      order by abs(e.expense_date - l.line_date) limit 1;
      if v_id is null then
        select 'transfer', t.id into v_type, v_id from public.transfers t
        where t.from_account_id = l.account_id and t.amount = -l.amount and t.deleted_at is null and abs(t.transfer_date - l.line_date) <= 3
          and not exists (select 1 from public.bank_statement_lines x where x.matched_type = 'transfer' and x.matched_id = t.id and x.deleted_at is null)
        limit 1;
      end if;
    end if;
    if v_id is null and l.amount > 0 then
      select 'transfer', t.id into v_type, v_id from public.transfers t
      where t.to_account_id = l.account_id and t.amount = l.amount and t.deleted_at is null and abs(t.transfer_date - l.line_date) <= 3
        and not exists (select 1 from public.bank_statement_lines x where x.matched_type = 'transfer' and x.matched_id = t.id and x.deleted_at is null)
      limit 1;
    end if;
    if v_id is not null then
      update public.bank_statement_lines set status = 'suggested', matched_type = v_type, matched_id = v_id where id = l.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Figures (row security applies: people see the figures of what they may see)
-- ---------------------------------------------------------------------------
-- Each account: opening balance + confirmed payments in + transfers in - approved expenses - transfers out.
create or replace function public.money_account_balances(p_as_of date default current_date)
returns table (account_id uuid, name text, kind text, currency text, project_id uuid, opening numeric, money_in numeric, money_out numeric, balance numeric)
language sql stable security invoker set search_path = public as $$
  select a.id, a.name, a.kind, a.currency, a.project_id, a.opening_balance,
    coalesce((select sum(p.amount) from public.payments p where p.account_id = a.id and p.status = 'confirmed' and p.deleted_at is null and p.payment_date between a.opening_date and p_as_of), 0)
      + coalesce((select sum(t.amount) from public.transfers t where t.to_account_id = a.id and t.deleted_at is null and t.transfer_date between a.opening_date and p_as_of), 0),
    coalesce((select sum(e.amount) from public.expenses e where e.account_id = a.id and e.status = 'approved' and e.deleted_at is null and e.expense_date between a.opening_date and p_as_of), 0)
      + coalesce((select sum(t.amount) from public.transfers t where t.from_account_id = a.id and t.deleted_at is null and t.transfer_date between a.opening_date and p_as_of), 0),
    a.opening_balance
      + coalesce((select sum(p.amount) from public.payments p where p.account_id = a.id and p.status = 'confirmed' and p.deleted_at is null and p.payment_date between a.opening_date and p_as_of), 0)
      + coalesce((select sum(t.amount) from public.transfers t where t.to_account_id = a.id and t.deleted_at is null and t.transfer_date between a.opening_date and p_as_of), 0)
      - coalesce((select sum(e.amount) from public.expenses e where e.account_id = a.id and e.status = 'approved' and e.deleted_at is null and e.expense_date between a.opening_date and p_as_of), 0)
      - coalesce((select sum(t.amount) from public.transfers t where t.from_account_id = a.id and t.deleted_at is null and t.transfer_date between a.opening_date and p_as_of), 0)
  from public.money_accounts a where a.deleted_at is null;
$$;

-- Each project between two dates (TZS): received, spent, net, invoiced; budget of the year and used;
-- what customers owe now.
create or replace function public.project_funds(p_from date, p_to date)
returns table (project_id uuid, code text, name text, received numeric, spent numeric, net numeric, invoiced numeric, budget numeric, budget_used numeric, outstanding numeric)
language sql stable security invoker set search_path = public as $$
  select pr.id, pr.code, pr.name,
    coalesce((select sum(p.amount_tzs) from public.payments p where p.project_id = pr.id and p.status = 'confirmed' and p.deleted_at is null and p.payment_date between p_from and p_to), 0),
    coalesce((select sum(e.amount_tzs) from public.expenses e where e.project_id = pr.id and e.status = 'approved' and e.deleted_at is null and e.expense_date between p_from and p_to), 0),
    coalesce((select sum(p.amount_tzs) from public.payments p where p.project_id = pr.id and p.status = 'confirmed' and p.deleted_at is null and p.payment_date between p_from and p_to), 0)
      - coalesce((select sum(e.amount_tzs) from public.expenses e where e.project_id = pr.id and e.status = 'approved' and e.deleted_at is null and e.expense_date between p_from and p_to), 0),
    coalesce((select sum(round(d.total * d.fx_rate, 2)) from public.documents d where d.project_id = pr.id and d.type = 'invoice' and d.status in ('sent', 'partly_paid', 'paid') and d.deleted_at is null and d.issue_date between p_from and p_to), 0),
    coalesce((select sum(b.amount) from public.budgets b where b.project_id = pr.id and b.year = extract(year from p_to)::int and b.deleted_at is null and b.category_id is null), 0)
      + case when exists (select 1 from public.budgets b where b.project_id = pr.id and b.year = extract(year from p_to)::int and b.deleted_at is null and b.category_id is null) then 0
             else coalesce((select sum(b.amount) from public.budgets b where b.project_id = pr.id and b.year = extract(year from p_to)::int and b.deleted_at is null), 0) end,
    coalesce((select sum(e.amount_tzs) from public.expenses e where e.project_id = pr.id and e.status = 'approved' and e.deleted_at is null and extract(year from e.expense_date) = extract(year from p_to)), 0),
    coalesce((select sum(round(d.balance * d.fx_rate, 2)) from public.documents d where d.project_id = pr.id and d.type = 'invoice' and d.status in ('sent', 'partly_paid') and d.deleted_at is null), 0)
  from public.projects pr where pr.deleted_at is null;
$$;

-- Budget against spending by project and category for a year (warning at 80% and 100% in the app).
create or replace function public.budget_report(p_year integer)
returns table (budget_id uuid, project_id uuid, project_code text, category_id uuid, category text, budget numeric, spent numeric, used_pct numeric)
language sql stable security invoker set search_path = public as $$
  select b.id, b.project_id, pr.code, b.category_id, coalesce(c.name, 'Whole project'), b.amount,
    coalesce((select sum(e.amount_tzs) from public.expenses e where e.project_id = b.project_id and (b.category_id is null or e.category_id = b.category_id)
              and e.status = 'approved' and e.deleted_at is null and extract(year from e.expense_date) = p_year), 0),
    case when b.amount > 0 then round(100 * coalesce((select sum(e.amount_tzs) from public.expenses e where e.project_id = b.project_id and (b.category_id is null or e.category_id = b.category_id)
              and e.status = 'approved' and e.deleted_at is null and extract(year from e.expense_date) = p_year), 0) / b.amount, 1) end
  from public.budgets b join public.projects pr on pr.id = b.project_id left join public.expense_categories c on c.id = b.category_id
  where b.year = p_year and b.deleted_at is null;
$$;

-- The dashboard in one call (TZS): cards, 12 months in and out, outstanding by project, top customers, to-do counts.
create or replace function public.dashboard_summary(p_from date, p_to date, p_project uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v jsonb;
begin
  v := jsonb_build_object(
    'invoiced', (select coalesce(sum(round(total * fx_rate, 2)), 0) from public.documents where type = 'invoice' and status in ('sent', 'partly_paid', 'paid') and deleted_at is null and issue_date between p_from and p_to and (p_project is null or project_id = p_project)),
    'received', (select coalesce(sum(amount_tzs), 0) from public.payments where status = 'confirmed' and deleted_at is null and payment_date between p_from and p_to and (p_project is null or project_id = p_project)),
    'expenses', (select coalesce(sum(amount_tzs), 0) from public.expenses where status = 'approved' and deleted_at is null and expense_date between p_from and p_to and (p_project is null or project_id = p_project)),
    'outstanding', (select coalesce(sum(round(balance * fx_rate, 2)), 0) from public.documents where type = 'invoice' and status in ('sent', 'partly_paid') and deleted_at is null and (p_project is null or project_id = p_project)),
    'overdue', (select coalesce(sum(round(balance * fx_rate, 2)), 0) from public.documents where type = 'invoice' and status in ('sent', 'partly_paid') and deleted_at is null and due_date < current_date and (p_project is null or project_id = p_project)),
    'overdue_count', (select count(*) from public.documents where type = 'invoice' and status in ('sent', 'partly_paid') and deleted_at is null and due_date < current_date and (p_project is null or project_id = p_project)),
    'advances', (select coalesce(sum(round(unallocated * fx_rate, 2)), 0) from public.payments where status = 'confirmed' and unallocated > 0 and deleted_at is null and (p_project is null or project_id = p_project)),
    'pending_payments', (select count(*) from public.payments where status = 'pending' and deleted_at is null and (p_project is null or project_id = p_project)),
    'pending_payments_amount', (select coalesce(sum(amount_tzs), 0) from public.payments where status = 'pending' and deleted_at is null and (p_project is null or project_id = p_project)),
    'due_this_week', (select count(*) from public.documents where type = 'invoice' and status in ('sent', 'partly_paid') and deleted_at is null and due_date between current_date and current_date + 7 and (p_project is null or project_id = p_project)),
    'expenses_waiting', (select count(*) from public.expenses where status = 'pending_approval' and deleted_at is null and (p_project is null or project_id = p_project)),
    'requests_waiting', (select count(*) from public.fund_requests where status in ('submitted', 'approved_fm') and deleted_at is null and (p_project is null or project_id = p_project)),
    'credit_notes_waiting', (select count(*) from public.documents where type = 'credit_note' and status = 'draft' and deleted_at is null and (p_project is null or project_id = p_project)),
    'failed_messages', (select count(*) from public.message_outbox where status = 'failed'),
    'months', (
      select coalesce(jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'),
        'money_in', (select coalesce(sum(amount_tzs), 0) from public.payments where status = 'confirmed' and deleted_at is null and date_trunc('month', payment_date) = m and (p_project is null or project_id = p_project)),
        'money_out', (select coalesce(sum(amount_tzs), 0) from public.expenses where status = 'approved' and deleted_at is null and date_trunc('month', expense_date) = m and (p_project is null or project_id = p_project))) order by m), '[]'::jsonb)
      from generate_series(date_trunc('month', p_to) - interval '11 months', date_trunc('month', p_to), interval '1 month') m),
    'by_project', (
      select coalesce(jsonb_agg(jsonb_build_object('code', pr.code, 'name', pr.name, 'outstanding', x.amt) order by x.amt desc), '[]'::jsonb)
      from (select project_id, sum(round(balance * fx_rate, 2)) as amt from public.documents where type = 'invoice' and status in ('sent', 'partly_paid') and deleted_at is null group by 1) x
      join public.projects pr on pr.id = x.project_id where p_project is null or pr.id = p_project),
    'top_customers', (
      select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'outstanding', x.amt) order by x.amt desc), '[]'::jsonb)
      from (select customer_id, sum(round(balance * fx_rate, 2)) as amt from public.documents where type = 'invoice' and status in ('sent', 'partly_paid') and balance > 0 and deleted_at is null and (p_project is null or project_id = p_project)
            group by 1 order by 2 desc limit 10) x join public.customers c on c.id = x.customer_id),
    'aging', (
      select jsonb_build_object(
        'current', coalesce(sum(b) filter (where late <= 0), 0), 'd1_30', coalesce(sum(b) filter (where late between 1 and 30), 0),
        'd31_60', coalesce(sum(b) filter (where late between 31 and 60), 0), 'd61_90', coalesce(sum(b) filter (where late between 61 and 90), 0),
        'd90_plus', coalesce(sum(b) filter (where late > 90), 0))
      from (select round(balance * fx_rate, 2) as b, current_date - coalesce(due_date, issue_date) as late from public.documents
            where type = 'invoice' and status in ('sent', 'partly_paid') and deleted_at is null and (p_project is null or project_id = p_project)) z)
  );
  return v;
end;
$$;

-- Sales (invoices sent, TZS, VAT apart) grouped by project, customer, product or month.
create or replace function public.sales_report(p_from date, p_to date, p_group text, p_project uuid default null)
returns table (label text, documents bigint, net numeric, vat numeric, total numeric, paid numeric, outstanding numeric)
language sql stable security invoker set search_path = public as $$
  with base as (
    select d.*, case p_group when 'project' then (select code || ' · ' || name from public.projects where id = d.project_id)
                             when 'customer' then (select name from public.customers where id = d.customer_id)
                             else to_char(d.issue_date, 'YYYY-MM') end as label
    from public.documents d
    where d.type = 'invoice' and d.status in ('sent', 'partly_paid', 'paid') and d.deleted_at is null and d.issue_date between p_from and p_to
      and (p_project is null or d.project_id = p_project)
  )
  select label, count(*), sum(round((subtotal - discount_total) * fx_rate, 2)), sum(round(vat_total * fx_rate, 2)), sum(round(total * fx_rate, 2)),
    sum(round(paid_total * fx_rate, 2)), sum(round(balance * fx_rate, 2))
  from base where p_group in ('project', 'customer', 'month') group by label
  union all
  select coalesce(pr.name, l.description), count(distinct d.id), sum(round(l.line_net * d.fx_rate, 2)), sum(round(l.line_vat * d.fx_rate, 2)), sum(round(l.line_total * d.fx_rate, 2)), null, null
  from public.document_lines l join public.documents d on d.id = l.document_id left join public.products pr on pr.id = l.product_id
  where p_group = 'product' and d.type = 'invoice' and d.status in ('sent', 'partly_paid', 'paid') and d.deleted_at is null and l.deleted_at is null
    and d.issue_date between p_from and p_to and (p_project is null or d.project_id = p_project)
  group by coalesce(pr.name, l.description);
$$;

-- VAT for a month: output VAT on invoices (less credit notes), input VAT on expenses.
create or replace function public.vat_summary(p_from date, p_to date)
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'output_vat', coalesce((select sum(round(vat_total * fx_rate, 2)) from public.documents where type = 'invoice' and status in ('sent', 'partly_paid', 'paid') and deleted_at is null and issue_date between p_from and p_to), 0),
    'output_credit_vat', coalesce((select sum(round(vat_total * fx_rate, 2)) from public.documents where type = 'credit_note' and status in ('approved', 'applied') and deleted_at is null and issue_date between p_from and p_to), 0),
    'taxable_sales', coalesce((select sum(round((subtotal - discount_total) * fx_rate, 2)) from public.documents where type = 'invoice' and status in ('sent', 'partly_paid', 'paid') and deleted_at is null and issue_date between p_from and p_to), 0),
    'input_vat', coalesce((select sum(round(vat_amount * fx_rate, 2)) from public.expenses where status = 'approved' and deleted_at is null and expense_date between p_from and p_to), 0));
$$;

-- Simple profit and loss: income (invoiced, without VAT, less credit notes) minus expenses (without VAT), by category.
create or replace function public.profit_loss(p_from date, p_to date, p_project uuid default null)
returns table (section text, label text, amount numeric)
language sql stable security invoker set search_path = public as $$
  select 'income', pr.code || ' · ' || pr.name, sum(round((d.subtotal - d.discount_total) * d.fx_rate, 2) * case when d.type = 'credit_note' then -1 else 1 end)
  from public.documents d join public.projects pr on pr.id = d.project_id
  where ((d.type = 'invoice' and d.status in ('sent', 'partly_paid', 'paid')) or (d.type = 'credit_note' and d.status in ('approved', 'applied') and d.credit_reason is distinct from 'write_off'))
    and d.deleted_at is null and d.issue_date between p_from and p_to and (p_project is null or d.project_id = p_project)
  group by pr.code, pr.name
  union all
  select 'expense', coalesce(c.name, 'Uncategorised'), sum(round((e.amount - e.vat_amount) * e.fx_rate, 2))
  from public.expenses e left join public.expense_categories c on c.id = e.category_id
  where e.status = 'approved' and e.deleted_at is null and e.expense_date between p_from and p_to and (p_project is null or e.project_id = p_project)
  group by c.name
  union all
  select 'expense', 'Bad debts written off', sum(round(d.total * d.fx_rate, 2))
  from public.documents d where d.type = 'credit_note' and d.credit_reason = 'write_off' and d.status in ('approved', 'applied') and d.deleted_at is null
    and d.issue_date between p_from and p_to and (p_project is null or d.project_id = p_project)
  having count(*) > 0;
$$;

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
  end;
$$;

-- Default expense categories for the company (section 8 of the build prompt).
insert into public.expense_categories (company_id, name)
select c.id, x.name from public.companies c
cross join (values ('Salaries'), ('Hosting and servers'), ('SMS and email'), ('Domains'), ('Marketing'), ('Transport'), ('Office'), ('Taxes'), ('Other')) x(name)
on conflict do nothing;

grant execute on function public.decide_expense(uuid, boolean, text), public.decide_fund_request(uuid, boolean, text), public.pay_fund_request(uuid, uuid, text, text, date),
  public.suggest_statement_matches(uuid), public.money_account_balances(date), public.project_funds(date, date), public.budget_report(integer),
  public.dashboard_summary(date, date, uuid), public.sales_report(date, date, text, uuid), public.vat_summary(date, date), public.profit_loss(date, date, uuid) to authenticated;
