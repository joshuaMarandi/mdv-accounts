-- MDV Accounts base data: the menu, the MDV company, the roles and their permissions, the projects.
-- Safe to run again (it adds what is missing and updates names; it never removes data).
--   bash scripts/migrate.sh --seed-base

-- ---------------------------------------------------------------------------
-- Menu (resources). Later phases add their own.
-- ---------------------------------------------------------------------------
insert into public.resources (key, parent_key, name, label_prefix, path, icon, sort_order) values
  ('dashboard', null, 'Dashboard', null, '/dashboard', 'layout-dashboard', 0),
  ('settings', null, 'Settings', '9', null, 'settings', 900),
  ('settings.company', 'settings', 'Company details', null, '/settings/company', 'building-2', 901),
  ('settings.projects', 'settings', 'Projects', null, '/settings/projects', 'folder-kanban', 902),
  ('settings.users', 'settings', 'Users', null, '/settings/users', 'users', 903),
  ('settings.roles', 'settings', 'Roles and permissions', null, '/settings/roles', 'shield-check', 904),
  ('settings.audit', 'settings', 'Audit log', null, '/settings/audit', 'history', 905)
on conflict (key) do update set parent_key = excluded.parent_key, name = excluded.name, label_prefix = excluded.label_prefix,
  path = excluded.path, icon = excluded.icon, sort_order = excluded.sort_order;

-- ---------------------------------------------------------------------------
-- The company
-- ---------------------------------------------------------------------------
insert into public.companies (id, name, legal_name, city, country, base_currency, vat_rate)
values ('a0000000-0000-4000-8000-000000000001', 'MDV', 'MDV Vehicle Fleet Company Limited', 'Dar es Salaam', 'Tanzania', 'TZS', 18)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Roles (section 4 of the build prompt) and their permissions
-- ---------------------------------------------------------------------------
insert into public.roles (id, company_id, name, description, is_system, is_owner) values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Director', 'Owner and director: everything, including settings, users, API keys and closing a period.', true, true),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Finance manager', 'Approves quotations over a limit, invoices, credit notes, write-offs and expenses; sees all projects.', true, false),
  ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'Accountant', 'Creates and sends documents, records payments and expenses, reconciles, runs reports.', true, false),
  ('b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Sales officer', 'Creates quotations and delivery notes for their own customers; sees their own documents.', true, false),
  ('b0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'Project lead', 'Views the funds, sales and expenses of their own projects only.', true, false),
  ('b0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000001', 'Auditor', 'Views everything and exports; changes nothing.', true, false)
on conflict (id) do update set name = excluded.name, description = excluded.description;

create or replace function pg_temp.grant_role(p_role uuid, p_resource text, p_actions text[], p_scope text default 'all')
returns void language plpgsql as $$
begin
  insert into public.role_grants (role_id, resource_key, actions, scope)
  values (p_role, p_resource, (select array_agg(a::public.permission_action) from unnest(p_actions) a), p_scope::public.grant_scope)
  on conflict (role_id, resource_key) do update set actions = excluded.actions, scope = excluded.scope;
end;
$$;

do $$
declare
  fm uuid := 'b0000000-0000-4000-8000-000000000002';
  acc uuid := 'b0000000-0000-4000-8000-000000000003';
  sales uuid := 'b0000000-0000-4000-8000-000000000004';
  lead uuid := 'b0000000-0000-4000-8000-000000000005';
  aud uuid := 'b0000000-0000-4000-8000-000000000006';
  v text[] := array['view'];
begin
  -- Finance manager: everything except users and roles (the director's).
  perform pg_temp.grant_role(fm, 'dashboard', v);
  perform pg_temp.grant_role(fm, 'settings.company', array['view', 'edit']);
  perform pg_temp.grant_role(fm, 'settings.projects', array['view', 'create', 'edit']);
  perform pg_temp.grant_role(fm, 'settings.users', v);
  perform pg_temp.grant_role(fm, 'settings.roles', v);
  perform pg_temp.grant_role(fm, 'settings.audit', array['view', 'export']);
  -- Accountant
  perform pg_temp.grant_role(acc, 'dashboard', v);
  perform pg_temp.grant_role(acc, 'settings.company', v);
  perform pg_temp.grant_role(acc, 'settings.projects', v);
  -- Sales officer: their own records.
  perform pg_temp.grant_role(sales, 'dashboard', v, 'own');
  perform pg_temp.grant_role(sales, 'settings.projects', v);
  -- Project lead: their projects.
  perform pg_temp.grant_role(lead, 'dashboard', v, 'project');
  perform pg_temp.grant_role(lead, 'settings.projects', v, 'project');
  -- Auditor: read and export everything.
  perform pg_temp.grant_role(aud, 'dashboard', array['view', 'export']);
  perform pg_temp.grant_role(aud, 'settings', array['view', 'export']);
end $$;

-- Phase 2: sales documents, customers, products, messages. Re-run this file after each upgrade.
do $$
declare
  fm uuid := 'b0000000-0000-4000-8000-000000000002';
  acc uuid := 'b0000000-0000-4000-8000-000000000003';
  sales uuid := 'b0000000-0000-4000-8000-000000000004';
  lead uuid := 'b0000000-0000-4000-8000-000000000005';
  aud uuid := 'b0000000-0000-4000-8000-000000000006';
  all6 text[] := array['view', 'create', 'edit', 'delete', 'approve', 'export'];
begin
  if to_regclass('public.documents') is null then return; end if;
  perform pg_temp.grant_role(fm, 'sales', all6);
  perform pg_temp.grant_role(fm, 'catalog', all6);
  perform pg_temp.grant_role(fm, 'settings.messages', array['view', 'edit']);
  perform pg_temp.grant_role(acc, 'sales', array['view', 'create', 'edit', 'delete', 'export']);
  perform pg_temp.grant_role(acc, 'catalog', array['view', 'create', 'edit', 'export']);
  perform pg_temp.grant_role(acc, 'settings.messages', array['view', 'edit']);
  perform pg_temp.grant_role(sales, 'sales.quotations', array['view', 'create', 'edit', 'delete'], 'own');
  perform pg_temp.grant_role(sales, 'sales.delivery_notes', array['view', 'create', 'edit'], 'own');
  perform pg_temp.grant_role(sales, 'sales.invoices', array['view'], 'own');
  perform pg_temp.grant_role(sales, 'catalog.customers', array['view', 'create', 'edit'], 'own');
  perform pg_temp.grant_role(sales, 'catalog.products', array['view']);
  perform pg_temp.grant_role(lead, 'sales', array['view', 'export'], 'project');
  perform pg_temp.grant_role(lead, 'catalog', array['view']);
  perform pg_temp.grant_role(aud, 'sales', array['view', 'export']);
  perform pg_temp.grant_role(aud, 'catalog', array['view', 'export']);
end $$;

-- Phase 3: payments, balances, money accounts.
do $$
declare
  fm uuid := 'b0000000-0000-4000-8000-000000000002';
  acc uuid := 'b0000000-0000-4000-8000-000000000003';
  sales uuid := 'b0000000-0000-4000-8000-000000000004';
  lead uuid := 'b0000000-0000-4000-8000-000000000005';
  aud uuid := 'b0000000-0000-4000-8000-000000000006';
  all6 text[] := array['view', 'create', 'edit', 'delete', 'approve', 'export'];
begin
  if to_regclass('public.payments') is null then return; end if;
  perform pg_temp.grant_role(fm, 'payments', all6);
  perform pg_temp.grant_role(fm, 'funds', all6);
  perform pg_temp.grant_role(acc, 'payments', array['view', 'create', 'edit', 'export']);
  perform pg_temp.grant_role(acc, 'funds.accounts', array['view', 'create', 'edit', 'export']);
  perform pg_temp.grant_role(sales, 'payments.balances', array['view'], 'own');
  perform pg_temp.grant_role(lead, 'payments', array['view', 'export'], 'project');
  perform pg_temp.grant_role(lead, 'funds', array['view', 'export'], 'project');
  perform pg_temp.grant_role(aud, 'payments', array['view', 'export']);
  perform pg_temp.grant_role(aud, 'funds', array['view', 'export']);
end $$;

-- Phase 4: expenses, fund requests, budgets, reconciliation, reports.
do $$
declare
  fm uuid := 'b0000000-0000-4000-8000-000000000002';
  acc uuid := 'b0000000-0000-4000-8000-000000000003';
  lead uuid := 'b0000000-0000-4000-8000-000000000005';
  aud uuid := 'b0000000-0000-4000-8000-000000000006';
begin
  if to_regclass('public.expenses') is null then return; end if;
  -- The finance manager approves the first step of fund requests; the director the second.
  perform pg_temp.grant_role(fm, 'funds.requests.final', array['view']);
  perform pg_temp.grant_role(fm, 'reports', array['view', 'export']);
  perform pg_temp.grant_role(acc, 'funds.overview', array['view', 'export']);
  perform pg_temp.grant_role(acc, 'funds.expenses', array['view', 'create', 'edit', 'export']);
  perform pg_temp.grant_role(acc, 'funds.requests', array['view', 'create']);
  perform pg_temp.grant_role(acc, 'funds.budgets', array['view', 'export']);
  perform pg_temp.grant_role(acc, 'funds.reconcile', array['view', 'create', 'edit']);
  perform pg_temp.grant_role(acc, 'reports', array['view', 'export']);
  perform pg_temp.grant_role(lead, 'funds.requests', array['view', 'create'], 'project');
  perform pg_temp.grant_role(lead, 'reports', array['view', 'export'], 'project');
  perform pg_temp.grant_role(aud, 'reports', array['view', 'export']);
  insert into public.expense_categories (company_id, name)
  select 'a0000000-0000-4000-8000-000000000001', x.name
  from (values ('Salaries'), ('Hosting and servers'), ('SMS and email'), ('Domains'), ('Marketing'), ('Transport'), ('Office'), ('Taxes'), ('Other')) x(name)
  on conflict do nothing;
end $$;

-- Phase 5: packages, subscriptions, connected apps (API keys are the director's and the finance manager's).
do $$
declare
  fm uuid := 'b0000000-0000-4000-8000-000000000002';
  acc uuid := 'b0000000-0000-4000-8000-000000000003';
  sales uuid := 'b0000000-0000-4000-8000-000000000004';
  lead uuid := 'b0000000-0000-4000-8000-000000000005';
  aud uuid := 'b0000000-0000-4000-8000-000000000006';
  all6 text[] := array['view', 'create', 'edit', 'delete', 'approve', 'export'];
begin
  if to_regclass('public.subscriptions') is null then return; end if;
  perform pg_temp.grant_role(fm, 'subscriptions', all6);
  perform pg_temp.grant_role(fm, 'settings.apps', array['view', 'create', 'edit']);
  perform pg_temp.grant_role(acc, 'subscriptions', array['view', 'create', 'edit', 'export']);
  perform pg_temp.grant_role(sales, 'subscriptions.packages', array['view']);
  perform pg_temp.grant_role(sales, 'subscriptions.list', array['view', 'create'], 'own');
  perform pg_temp.grant_role(lead, 'subscriptions', array['view', 'export'], 'project');
  perform pg_temp.grant_role(aud, 'subscriptions', array['view', 'export']);
  perform public.grant_connected_app_role(id) from public.companies where not (settings ? 'sandbox_of') and deleted_at is null;
end $$;

-- ---------------------------------------------------------------------------
-- Projects (business lines). "MDV general" takes documents not tied to an app.
-- ---------------------------------------------------------------------------
insert into public.projects (id, company_id, code, name, description, is_default) values
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'GENERAL', 'MDV general', 'Work not tied to an app: consulting, one-off jobs and everything else.', true),
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'FMS', 'Fleet Management System', 'Subscription packages of fms.mdvfleet.co.tz.', false),
  ('c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'DEREVA', 'Dereva Kiganjani', 'Driver services.', false),
  ('c0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'UKAGUZI', 'Ukaguzi Magari', 'Vehicle inspections.', false)
on conflict (id) do update set name = excluded.name, description = excluded.description;
