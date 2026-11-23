-- MDV Accounts, phase 2: customers, products, documents (quotation, invoice, delivery note, credit
-- note) with their lines, numbering, totals, locking once sent, conversion, public links, history,
-- and the message outbox (email and SMS).

-- ---------------------------------------------------------------------------
-- Menu
-- ---------------------------------------------------------------------------
-- Settings group (made by the base seed on a new database; needed here first).
insert into public.resources (key, parent_key, name, label_prefix, path, icon, sort_order) values ('settings', null, 'Settings', '9', null, 'settings', 900) on conflict (key) do nothing;
insert into public.resources (key, parent_key, name, label_prefix, path, icon, sort_order) values
  ('sales', null, 'Sales', '1', null, 'file-text', 100),
  ('sales.quotations', 'sales', 'Quotations', null, '/sales/quotations', null, 101),
  ('sales.invoices', 'sales', 'Invoices', null, '/sales/invoices', null, 102),
  ('sales.delivery_notes', 'sales', 'Delivery notes', null, '/sales/delivery-notes', null, 103),
  ('sales.credit_notes', 'sales', 'Credit notes', null, '/sales/credit-notes', null, 104),
  ('catalog', null, 'Customers and products', '3', null, 'users', 300),
  ('catalog.customers', 'catalog', 'Customers', null, '/customers', null, 301),
  ('catalog.products', 'catalog', 'Products and services', null, '/products', null, 302),
  ('settings.messages', 'settings', 'Emails and SMS', null, '/settings/messages', null, 906)
on conflict (key) do update set parent_key = excluded.parent_key, name = excluded.name, label_prefix = excluded.label_prefix, path = excluded.path, icon = excluded.icon, sort_order = excluded.sort_order;

-- ---------------------------------------------------------------------------
-- Customers and products
-- ---------------------------------------------------------------------------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  kind text not null default 'company' check (kind in ('company', 'person')),
  name text not null,
  tin text,
  vrn text,
  email text,
  phone text,
  address text,
  city text,
  country text not null default 'Tanzania',
  currency text not null default 'TZS' check (currency in ('TZS', 'USD')),
  terms_days integer not null default 30 check (terms_days between 0 and 365),
  credit_limit numeric(14,2) check (credit_limit is null or credit_limit >= 0),
  language text not null default 'en' check (language in ('en', 'sw')),
  notes text,
  source_app text,            -- 'fms', 'dereva', 'ukaguzi' ... when it came through the API
  external_id text,           -- that app's own id for this customer
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create unique index customers_external_idx on public.customers (company_id, source_app, external_id) where external_id is not null and deleted_at is null;
create index customers_name_idx on public.customers (company_id, lower(name));

create table public.customer_contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  customer_id uuid not null references public.customers(id),
  name text not null,
  position text,
  email text,
  phone text,
  is_billing boolean not null default true,  -- receives documents by email and SMS
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create index customer_contacts_customer_idx on public.customer_contacts (customer_id) where deleted_at is null;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  project_id uuid references public.projects(id),
  code text,
  name text not null,
  description text,
  unit text not null default 'item',
  unit_price numeric(14,2) not null default 0 check (unit_price >= 0),
  currency text not null default 'TZS' check (currency in ('TZS', 'USD')),
  vat_rate numeric(5,2) not null default 18 check (vat_rate between 0 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create unique index products_code_idx on public.products (company_id, code) where code is not null and deleted_at is null;

select public.apply_standard_table('customers', 'catalog.customers');
select public.apply_standard_table('customer_contacts', 'catalog.customers');
select public.apply_standard_table('products', 'catalog.products');
-- Contacts follow their customer: whoever sees the customer sees its contacts.
drop policy if exists customer_contacts_select on public.customer_contacts;
create policy customer_contacts_select on public.customer_contacts for select to authenticated
  using (deleted_at is null and exists (select 1 from public.customers c where c.id = customer_id));
drop policy if exists customer_contacts_update on public.customer_contacts;
create policy customer_contacts_update on public.customer_contacts for update to authenticated
  using (deleted_at is null and exists (select 1 from public.customers c where c.id = customer_id) and public.has_permission('catalog.customers', 'edit'))
  with check (company_id = public.my_company_id());
-- Everyone who makes documents picks from the products list.
drop policy if exists products_select on public.products;
create policy products_select on public.products for select to authenticated
  using (deleted_at is null and company_id = public.my_company_id() and (public.has_permission('catalog.products', 'view') or public.has_permission('sales', 'create')));

-- ---------------------------------------------------------------------------
-- Documents
-- ---------------------------------------------------------------------------
create table public.number_sequences (
  company_id uuid not null references public.companies(id),
  doc_type text not null,
  year integer not null,
  last_number integer not null default 0,
  primary key (company_id, doc_type, year)
);
alter table public.number_sequences enable row level security;  -- no policies: only through functions

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  project_id uuid not null references public.projects(id),
  customer_id uuid not null references public.customers(id),
  type text not null check (type in ('quotation', 'invoice', 'delivery_note', 'credit_note')),
  number text,                -- given when first sent, issued or approved; never reused
  status text not null default 'draft',
  issue_date date not null default current_date,
  due_date date,              -- invoices
  valid_until date,           -- quotations
  currency text not null default 'TZS' check (currency in ('TZS', 'USD')),
  fx_rate numeric(14,6) not null default 1 check (fx_rate > 0),  -- 1 unit of currency in TZS
  prices_include_vat boolean not null default false,
  reference text,             -- the customer's order or PO number
  subject text,
  notes text,                 -- printed
  terms text,                 -- printed
  internal_note text,         -- never printed
  credit_reason text check (credit_reason is null or credit_reason in ('return', 'discount', 'error', 'write_off', 'other')),
  subtotal numeric(14,2) not null default 0,
  discount_total numeric(14,2) not null default 0,
  vat_total numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  paid_total numeric(14,2) not null default 0,       -- confirmed payments allocated (phase 3)
  credited_total numeric(14,2) not null default 0,   -- credit notes applied (phase 3)
  balance numeric(14,2) generated always as (total - paid_total - credited_total) stored,
  source_document_id uuid references public.documents(id),
  public_token text unique,
  sent_at timestamptz,
  viewed_at timestamptz,
  delivered_at timestamptz,
  delivered_to text,
  delivery_signature jsonb,
  void_reason text,
  voided_at timestamptz,
  voided_by uuid,
  approved_at timestamptz,
  approved_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz,
  constraint documents_status_check check (
    (type = 'quotation' and status in ('draft', 'sent', 'accepted', 'declined', 'cancelled'))
    or (type = 'invoice' and status in ('draft', 'sent', 'partly_paid', 'paid', 'void'))
    or (type = 'delivery_note' and status in ('draft', 'issued', 'delivered', 'cancelled'))
    or (type = 'credit_note' and status in ('draft', 'approved', 'applied', 'void'))
  )
);
create unique index documents_number_idx on public.documents (company_id, type, number) where number is not null;
create index documents_list_idx on public.documents (company_id, type, issue_date desc) where deleted_at is null;
create index documents_customer_idx on public.documents (customer_id) where deleted_at is null;
create index documents_source_idx on public.documents (source_document_id);

create table public.document_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  document_id uuid not null references public.documents(id),
  seq integer not null default 0,
  product_id uuid references public.products(id),
  source_line_id uuid references public.document_lines(id),  -- the quotation line it was invoiced from
  description text not null,
  quantity numeric(14,3) not null default 1 check (quantity > 0),
  unit text not null default 'item',
  unit_price numeric(14,2) not null default 0 check (unit_price >= 0),
  discount_pct numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  vat_rate numeric(5,2) not null default 18 check (vat_rate between 0 and 100),
  include_vat boolean not null default false,   -- copied from the document: the price already holds VAT
  line_net numeric(14,2) generated always as (
    round(case when include_vat then quantity * unit_price * (1 - discount_pct / 100) / (1 + vat_rate / 100) else quantity * unit_price * (1 - discount_pct / 100) end, 2)) stored,
  line_vat numeric(14,2) generated always as (
    round(case when include_vat then quantity * unit_price * (1 - discount_pct / 100) - quantity * unit_price * (1 - discount_pct / 100) / (1 + vat_rate / 100) else quantity * unit_price * (1 - discount_pct / 100) * vat_rate / 100 end, 2)) stored,
  line_total numeric(14,2) generated always as (
    round(case when include_vat then quantity * unit_price * (1 - discount_pct / 100) else quantity * unit_price * (1 - discount_pct / 100) * (1 + vat_rate / 100) end, 2)) stored,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create index document_lines_document_idx on public.document_lines (document_id) where deleted_at is null;

-- What happened to a document: made, sent, emailed, viewed, accepted, delivered, converted, voided, paid.
create table public.document_events (
  id bigint generated always as identity primary key,
  company_id uuid not null,
  document_id uuid not null references public.documents(id),
  event text not null,
  detail jsonb not null default '{}'::jsonb,
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index document_events_document_idx on public.document_events (document_id, created_at);

-- Email and SMS waiting to go out, sent, failed or skipped (sent by the app; retried by the cron route).
create table public.message_outbox (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  channel text not null check (channel in ('email', 'sms')),
  recipient text not null,
  template text not null,
  subject text,
  body_text text,
  document_id uuid references public.documents(id),
  data jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  last_error text,
  provider_ref text,
  created_at timestamptz not null default now(),
  created_by uuid,
  sent_at timestamptz
);
create index message_outbox_pending_idx on public.message_outbox (status, created_at) where status in ('pending', 'failed');
create index message_outbox_document_idx on public.message_outbox (document_id);

-- ---------------------------------------------------------------------------
-- Which permission governs a document type
-- ---------------------------------------------------------------------------
create or replace function public.doc_resource(p_type text)
returns text language sql immutable as $$
  select case p_type when 'quotation' then 'sales.quotations' when 'invoice' then 'sales.invoices'
    when 'delivery_note' then 'sales.delivery_notes' when 'credit_note' then 'sales.credit_notes' end;
$$;

create or replace function public.doc_label(p_type text)
returns text language sql immutable as $$
  select case p_type when 'quotation' then 'Quotation' when 'invoice' then 'Invoice'
    when 'delivery_note' then 'Delivery note' when 'credit_note' then 'Credit note' end;
$$;

create or replace function public.document_event(p_doc uuid, p_event text, p_detail jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.document_events (company_id, document_id, event, detail, actor_id)
  select d.company_id, d.id, p_event, coalesce(p_detail, '{}'::jsonb), auth.uid() from public.documents d where d.id = p_doc;
$$;

-- The next number for a type and year: QT-2026-0001 (prefixes from company settings).
create or replace function public.next_document_number(p_company uuid, p_type text, p_date date)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_year integer := extract(year from coalesce(p_date, current_date))::int;
  v_n integer;
  v_prefix text;
  v_start integer;
begin
  select coalesce(settings -> 'prefixes' ->> p_type, case p_type when 'quotation' then 'QT' when 'invoice' then 'INV' when 'delivery_note' then 'DN' when 'credit_note' then 'CN' when 'receipt' then 'RC' else upper(left(p_type, 3)) end),
         coalesce((settings -> 'start_numbers' ->> p_type)::int, 1)
    into v_prefix, v_start
  from public.companies where id = p_company;
  insert into public.number_sequences (company_id, doc_type, year, last_number) values (p_company, p_type, v_year, v_start - 1)
  on conflict do nothing;
  update public.number_sequences set last_number = last_number + 1
  where company_id = p_company and doc_type = p_type and year = v_year
  returning last_number into v_n;
  return v_prefix || '-' || v_year || '-' || lpad(v_n::text, 4, '0');
end;
$$;

-- ---------------------------------------------------------------------------
-- Row security for documents and lines
-- ---------------------------------------------------------------------------
create trigger documents_audit_fields before insert or update on public.documents for each row execute function public.set_audit_fields();
create trigger documents_audit after insert or update on public.documents for each row execute function public.audit_row();
create trigger documents_no_delete before delete on public.documents for each row when (current_setting('mdv.allow_delete', true) is distinct from 'on') execute function public.refuse_hard_delete();
create trigger document_lines_audit_fields before insert or update on public.document_lines for each row execute function public.set_audit_fields();
create trigger document_lines_no_delete before delete on public.document_lines for each row when (current_setting('mdv.allow_delete', true) is distinct from 'on') execute function public.refuse_hard_delete();

alter table public.documents enable row level security;
alter table public.document_lines enable row level security;
alter table public.document_events enable row level security;
alter table public.message_outbox enable row level security;

create policy documents_select on public.documents for select to authenticated
  using (deleted_at is null and public.row_access(public.doc_resource(type), 'view', company_id, created_by, project_id));
create policy documents_insert on public.documents for insert to authenticated
  with check (company_id = public.my_company_id() and public.has_permission(public.doc_resource(type), 'create')
    and (public.permission_scope(public.doc_resource(type), 'create') <> 'project' or public.is_project_member(project_id)));
create policy documents_update on public.documents for update to authenticated
  using (deleted_at is null and (public.row_access(public.doc_resource(type), 'edit', company_id, created_by, project_id)
    or public.row_access(public.doc_resource(type), 'delete', company_id, created_by, project_id)
    or public.row_access(public.doc_resource(type), 'approve', company_id, created_by, project_id)))
  with check (company_id = public.my_company_id());

create policy document_lines_select on public.document_lines for select to authenticated
  using (deleted_at is null and exists (select 1 from public.documents d where d.id = document_id));
create policy document_lines_write on public.document_lines for insert to authenticated
  with check (company_id = public.my_company_id() and exists (select 1 from public.documents d where d.id = document_id and d.status = 'draft'
    and (public.has_permission(public.doc_resource(d.type), 'create') or public.has_permission(public.doc_resource(d.type), 'edit'))));
create policy document_lines_update on public.document_lines for update to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id and d.status = 'draft'
    and (public.has_permission(public.doc_resource(d.type), 'create') or public.has_permission(public.doc_resource(d.type), 'edit'))))
  with check (company_id = public.my_company_id());

create policy document_events_select on public.document_events for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id));
create policy message_outbox_select on public.message_outbox for select to authenticated
  using (company_id = public.my_company_id() and (public.has_permission('settings.messages', 'view')
    or (document_id is not null and exists (select 1 from public.documents d where d.id = document_id))));

grant select, insert, update on public.documents, public.document_lines to authenticated;
grant select on public.document_events, public.message_outbox to authenticated;
grant all on public.documents, public.document_lines, public.document_events, public.message_outbox, public.number_sequences to service_role;

-- ---------------------------------------------------------------------------
-- Totals, locking, status changes
-- ---------------------------------------------------------------------------
create or replace function public.recompute_document_totals(p_doc uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('mdv.system', 'on', true);
  update public.documents d set
    subtotal = coalesce(x.gross, 0),
    discount_total = coalesce(x.discount, 0),
    vat_total = coalesce(x.vat, 0),
    total = coalesce(x.total, 0)
  from (
    select round(sum(case when l.include_vat then l.quantity * l.unit_price / (1 + l.vat_rate / 100) else l.quantity * l.unit_price end), 2) as gross,
           round(sum(case when l.include_vat then l.quantity * l.unit_price / (1 + l.vat_rate / 100) else l.quantity * l.unit_price end), 2) - sum(l.line_net) as discount,
           sum(l.line_vat) as vat,
           sum(l.line_total) as total
    from public.document_lines l where l.document_id = p_doc and l.deleted_at is null
  ) x
  where d.id = p_doc;
  perform set_config('mdv.system', 'off', true);
end;
$$;

-- Lines change only on drafts; each change updates the document's totals.
create or replace function public.document_lines_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_doc public.documents;
begin
  select * into v_doc from public.documents where id = coalesce(new.document_id, old.document_id);
  if v_doc.status <> 'draft' and current_setting('mdv.system', true) is distinct from 'on' then
    raise exception 'A % that is not a draft cannot be changed; correct it with a credit note or void it', lower(public.doc_label(v_doc.type))
      using errcode = '23514', hint = 'document_locked';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    new.include_vat := v_doc.prices_include_vat;
    new.company_id := v_doc.company_id;
  end if;
  return coalesce(new, old);
end;
$$;
create trigger document_lines_rules before insert or update or delete on public.document_lines for each row execute function public.document_lines_rules();

create or replace function public.document_lines_totals()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.recompute_document_totals(coalesce(new.document_id, old.document_id));
  return null;
end;
$$;
create trigger document_lines_totals after insert or update or delete on public.document_lines for each row execute function public.document_lines_totals();

-- Once a document leaves draft, what it says is fixed. Status changes go through the functions below.
create or replace function public.documents_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_free text[] := array['status', 'number', 'sent_at', 'viewed_at', 'delivered_at', 'delivered_to', 'delivery_signature', 'void_reason', 'voided_at', 'voided_by',
    'approved_at', 'approved_by', 'public_token', 'paid_total', 'credited_total', 'balance', 'internal_note', 'updated_at', 'updated_by', 'due_date', 'valid_until', 'reminder_count', 'overdue_notified_at'];
  v_system boolean := current_setting('mdv.system', true) = 'on';
  k text;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' and not v_system then
      raise exception 'A new document starts as a draft' using errcode = '23514', hint = 'illegal_transition';
    end if;
    if new.type = 'credit_note' and new.source_document_id is null then
      raise exception 'A credit note is made from the invoice it corrects' using errcode = '23514', hint = 'credit_needs_invoice';
    end if;
    return new;
  end if;
  if new.type is distinct from old.type or new.company_id is distinct from old.company_id then
    raise exception 'The document type cannot change' using errcode = '23514', hint = 'illegal_change';
  end if;
  if new.deleted_at is not null and old.deleted_at is null and old.status <> 'draft' then
    raise exception 'Only drafts can be deleted; void or cancel it instead' using errcode = '23514', hint = 'not_draft';
  end if;
  if old.status <> 'draft' and not v_system then
    for k in select jsonb_object_keys(to_jsonb(new)) loop
      if not (k = any(v_free)) and (to_jsonb(new) -> k) is distinct from (to_jsonb(old) -> k) then
        raise exception 'This % is %; it can no longer be changed (field %)', lower(public.doc_label(old.type)), old.status, k
          using errcode = '23514', hint = 'document_locked';
      end if;
    end loop;
  end if;
  if new.status is distinct from old.status and not v_system then
    raise exception 'Use the document actions to change its status' using errcode = '42501', hint = 'use_rpc';
  end if;
  if new.number is distinct from old.number and old.number is not null then
    raise exception 'A document number never changes' using errcode = '23514', hint = 'number_fixed';
  end if;
  if new.prices_include_vat is distinct from old.prices_include_vat then
    perform set_config('mdv.system', 'on', true);
    update public.document_lines set include_vat = new.prices_include_vat where document_id = new.id;
    perform set_config('mdv.system', 'off', true);
  end if;
  return new;
end;
$$;
create trigger documents_rules before insert or update on public.documents for each row execute function public.documents_rules();
-- Soft delete needs the delete permission of the document's type.
create or replace function public.documents_soft_delete()
returns trigger language plpgsql as $$
begin
  if new.deleted_at is not null and old.deleted_at is null and auth.uid() is not null and not public.has_permission(public.doc_resource(old.type), 'delete') then
    raise exception 'You do not have permission to delete this' using errcode = '42501', hint = 'permission_denied';
  end if;
  return new;
end;
$$;
create trigger documents_soft_delete before update on public.documents for each row execute function public.documents_soft_delete();

-- The caller may act on the document (permission with its scope); returns it.
create or replace function public.document_for(p_id uuid, p_action public.permission_action)
returns public.documents language plpgsql stable security definer set search_path = public as $$
declare
  d public.documents;
begin
  select * into d from public.documents where id = p_id and deleted_at is null;
  if d.id is null or not public.row_access(public.doc_resource(d.type), p_action, d.company_id, d.created_by, d.project_id) then
    raise exception 'Document not found, or you may not do that' using errcode = '42501', hint = 'permission_denied';
  end if;
  return d;
end;
$$;

create or replace function public.set_document_status(p_id uuid, p_status text, p_extra jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('mdv.system', 'on', true);
  update public.documents set status = p_status where id = p_id;
  perform set_config('mdv.system', 'off', true);
end;
$$;
revoke all on function public.set_document_status(uuid, text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Actions
-- ---------------------------------------------------------------------------

-- Save a draft in one call: the header and all its lines (new document when p_id is null).
create or replace function public.save_document(p_id uuid, p_doc jsonb, p_lines jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := p_id;
  d public.documents;
  v_type text := p_doc ->> 'type';
  v_project uuid := nullif(p_doc ->> 'project_id', '')::uuid;
  l jsonb;
  i integer := 0;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one line' using errcode = '23514', hint = 'no_lines';
  end if;
  if v_project is null then
    select id into v_project from public.projects where company_id = public.my_company_id() and is_default and deleted_at is null;
  end if;
  if not exists (select 1 from public.customers where id = nullif(p_doc ->> 'customer_id', '')::uuid and company_id = public.my_company_id() and deleted_at is null) then
    raise exception 'Choose the customer' using errcode = '23514', hint = 'customer_required';
  end if;
  if v_id is null then
    if not public.has_permission(public.doc_resource(v_type), 'create') then
      raise exception 'You may not create this kind of document' using errcode = '42501', hint = 'permission_denied';
    end if;
    if public.permission_scope(public.doc_resource(v_type), 'create') = 'project' and not public.is_project_member(v_project) then
      raise exception 'You may only create documents for your projects' using errcode = '42501', hint = 'permission_denied';
    end if;
    insert into public.documents (company_id, project_id, customer_id, type, issue_date, due_date, valid_until, currency, fx_rate, prices_include_vat,
      reference, subject, notes, terms, internal_note, credit_reason, source_document_id)
    values (public.my_company_id(), v_project, (p_doc ->> 'customer_id')::uuid, v_type,
      coalesce(nullif(p_doc ->> 'issue_date', '')::date, current_date), nullif(p_doc ->> 'due_date', '')::date, nullif(p_doc ->> 'valid_until', '')::date,
      coalesce(nullif(p_doc ->> 'currency', ''), 'TZS'), coalesce(nullif(p_doc ->> 'fx_rate', '')::numeric, 1), coalesce((p_doc ->> 'prices_include_vat')::boolean, false),
      nullif(p_doc ->> 'reference', ''), nullif(p_doc ->> 'subject', ''), nullif(p_doc ->> 'notes', ''), nullif(p_doc ->> 'terms', ''),
      nullif(p_doc ->> 'internal_note', ''), nullif(p_doc ->> 'credit_reason', ''), nullif(p_doc ->> 'source_document_id', '')::uuid)
    returning id into v_id;
    perform public.document_event(v_id, 'created');
  else
    d := public.document_for(v_id, 'edit');
    if d.status <> 'draft' then
      raise exception 'Only drafts can be changed' using errcode = '23514', hint = 'document_locked';
    end if;
    update public.documents set project_id = v_project, customer_id = (p_doc ->> 'customer_id')::uuid,
      issue_date = coalesce(nullif(p_doc ->> 'issue_date', '')::date, issue_date), due_date = nullif(p_doc ->> 'due_date', '')::date,
      valid_until = nullif(p_doc ->> 'valid_until', '')::date, currency = coalesce(nullif(p_doc ->> 'currency', ''), currency),
      fx_rate = coalesce(nullif(p_doc ->> 'fx_rate', '')::numeric, fx_rate), prices_include_vat = coalesce((p_doc ->> 'prices_include_vat')::boolean, prices_include_vat),
      reference = nullif(p_doc ->> 'reference', ''), subject = nullif(p_doc ->> 'subject', ''), notes = nullif(p_doc ->> 'notes', ''),
      terms = nullif(p_doc ->> 'terms', ''), internal_note = nullif(p_doc ->> 'internal_note', ''), credit_reason = nullif(p_doc ->> 'credit_reason', '')
    where id = v_id;
    perform set_config('mdv.allow_delete', 'on', true);
    delete from public.document_lines where document_id = v_id;
    perform set_config('mdv.allow_delete', 'off', true);
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    i := i + 1;
    insert into public.document_lines (company_id, document_id, seq, product_id, source_line_id, description, quantity, unit, unit_price, discount_pct, vat_rate)
    values (public.my_company_id(), v_id, i, nullif(l ->> 'product_id', '')::uuid, nullif(l ->> 'source_line_id', '')::uuid,
      coalesce(nullif(trim(l ->> 'description'), ''), 'Item'), coalesce(nullif(l ->> 'quantity', '')::numeric, 1), coalesce(nullif(l ->> 'unit', ''), 'item'),
      coalesce(nullif(l ->> 'unit_price', '')::numeric, 0), coalesce(nullif(l ->> 'discount_pct', '')::numeric, 0), coalesce(nullif(l ->> 'vat_rate', '')::numeric, 18));
  end loop;
  return v_id;
end;
$$;

-- Send (quotation, invoice), issue (delivery note) or approve (credit note): the number is given now.
create or replace function public.issue_document(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
  v_terms integer;
  v_valid integer;
  v_new text;
begin
  d := public.document_for(p_id, case when (select type from public.documents where id = p_id) = 'credit_note' then 'approve'::public.permission_action else 'edit'::public.permission_action end);
  if d.status <> 'draft' then
    -- Sent again (a reminder or a new copy): nothing changes but the record of it.
    perform public.document_event(p_id, 'resent');
    return jsonb_build_object('id', d.id, 'number', d.number, 'status', d.status, 'public_token', d.public_token);
  end if;
  if not exists (select 1 from public.document_lines where document_id = p_id and deleted_at is null) then
    raise exception 'Add at least one line before sending' using errcode = '23514', hint = 'no_lines';
  end if;
  if d.type = 'credit_note' and d.total > (select balance from public.documents where id = d.source_document_id) + 0.005 and d.credit_reason <> 'error' then
    raise exception 'A credit note cannot be more than what the invoice still owes' using errcode = '23514', hint = 'credit_too_big';
  end if;
  select terms_days into v_terms from public.customers where id = d.customer_id;
  select coalesce((settings ->> 'quotation_valid_days')::int, 30) into v_valid from public.companies where id = d.company_id;
  v_new := case d.type when 'quotation' then 'sent' when 'invoice' then 'sent' when 'delivery_note' then 'issued' when 'credit_note' then 'approved' end;
  perform set_config('mdv.system', 'on', true);
  update public.documents set
    number = public.next_document_number(company_id, type, issue_date),
    status = v_new,
    sent_at = case when type in ('quotation', 'invoice') then now() else sent_at end,
    due_date = case when type = 'invoice' then coalesce(due_date, issue_date + coalesce(v_terms, 30)) else due_date end,
    valid_until = case when type = 'quotation' then coalesce(valid_until, issue_date + v_valid) else valid_until end,
    approved_at = case when type = 'credit_note' then now() else approved_at end,
    approved_by = case when type = 'credit_note' then auth.uid() else approved_by end,
    public_token = coalesce(public_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  where id = p_id
  returning * into d;
  perform set_config('mdv.system', 'off', true);
  perform public.document_event(p_id, case d.type when 'credit_note' then 'approved' when 'delivery_note' then 'issued' else 'sent' end, jsonb_build_object('number', d.number));
  return jsonb_build_object('id', d.id, 'number', d.number, 'status', d.status, 'public_token', d.public_token);
end;
$$;

-- Accepted, declined, cancelled (quotation); delivered, cancelled (delivery note).
create or replace function public.mark_document(p_id uuid, p_status text, p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  d public.documents := public.document_for(p_id, 'edit');
  ok boolean;
begin
  ok := (d.type = 'quotation' and ((d.status = 'sent' and p_status in ('accepted', 'declined', 'cancelled')) or (d.status = 'draft' and p_status = 'cancelled')))
     or (d.type = 'delivery_note' and ((d.status in ('draft', 'issued') and p_status in ('delivered', 'cancelled'))));
  if not ok then
    raise exception 'A % that is % cannot become %', lower(public.doc_label(d.type)), d.status, p_status using errcode = '23514', hint = 'illegal_transition';
  end if;
  if d.type = 'delivery_note' and p_status = 'delivered' and coalesce(trim(p_detail ->> 'received_by'), '') = '' then
    raise exception 'Enter who received the goods' using errcode = '23514', hint = 'receiver_required';
  end if;
  perform set_config('mdv.system', 'on', true);
  update public.documents set status = p_status,
    number = case when type = 'delivery_note' and number is null then public.next_document_number(company_id, type, issue_date) else number end,
    delivered_at = case when p_status = 'delivered' then coalesce(nullif(p_detail ->> 'delivered_at', '')::timestamptz, now()) else delivered_at end,
    delivered_to = case when p_status = 'delivered' then trim(p_detail ->> 'received_by') else delivered_to end,
    delivery_signature = case when p_status = 'delivered' then p_detail -> 'signature' else delivery_signature end,
    public_token = coalesce(public_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  where id = p_id;
  perform set_config('mdv.system', 'off', true);
  perform public.document_event(p_id, p_status, p_detail - 'signature');
end;
$$;

-- Void an invoice or credit note (approvers only, with a reason). Paid or credited invoices cannot be voided.
create or replace function public.void_document(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  d public.documents := public.document_for(p_id, 'approve');
begin
  if d.type not in ('invoice', 'credit_note') or d.status in ('draft', 'void') then
    raise exception 'Only a sent invoice or an approved credit note can be voided (delete a draft instead)' using errcode = '23514', hint = 'illegal_transition';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Give the reason for voiding' using errcode = '23514', hint = 'reason_required';
  end if;
  if d.type = 'invoice' and (d.paid_total > 0 or d.credited_total > 0) then
    raise exception 'This invoice has payments or credits; remove them first' using errcode = '23514', hint = 'has_payments';
  end if;
  if d.type = 'credit_note' and d.status = 'applied' then
    raise exception 'This credit note is applied to an invoice; remove that first' using errcode = '23514', hint = 'credit_applied';
  end if;
  perform set_config('mdv.system', 'on', true);
  update public.documents set status = 'void', void_reason = trim(p_reason), voided_at = now(), voided_by = auth.uid() where id = p_id;
  perform set_config('mdv.system', 'off', true);
  perform public.document_event(p_id, 'voided', jsonb_build_object('reason', trim(p_reason)));
end;
$$;

-- Make a new draft from a document: quotation to invoice or delivery note, invoice to delivery note or
-- credit note, or a copy of the same type. A quotation turned into an invoice is accepted; only what
-- is not yet invoiced is copied (or just p_lines).
create or replace function public.convert_document(p_id uuid, p_type text, p_lines uuid[] default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  s public.documents := public.document_for(p_id, 'view');
  v_new uuid;
  v_copy boolean := p_type = s.type;
begin
  if v_copy and s.type = 'credit_note' then
    raise exception 'Make a new credit note from its invoice instead' using errcode = '23514', hint = 'illegal_conversion';
  end if;
  if not v_copy and not ((s.type = 'quotation' and p_type in ('invoice', 'delivery_note')) or (s.type = 'invoice' and p_type in ('delivery_note', 'credit_note')) or (s.type = 'delivery_note' and p_type = 'invoice')) then
    raise exception 'A % cannot become a %', lower(public.doc_label(s.type)), lower(public.doc_label(p_type)) using errcode = '23514', hint = 'illegal_conversion';
  end if;
  if not public.has_permission(public.doc_resource(p_type), 'create') then
    raise exception 'You may not create a %', lower(public.doc_label(p_type)) using errcode = '42501', hint = 'permission_denied';
  end if;
  if not v_copy and s.status in ('draft', 'void', 'cancelled', 'declined') then
    raise exception 'Send or issue the % first', lower(public.doc_label(s.type)) using errcode = '23514', hint = 'not_issued';
  end if;
  insert into public.documents (company_id, project_id, customer_id, type, issue_date, currency, fx_rate, prices_include_vat, reference, subject, notes, terms, credit_reason, source_document_id)
  values (s.company_id, s.project_id, s.customer_id, p_type, current_date, s.currency, s.fx_rate, s.prices_include_vat, s.reference, s.subject,
    case when v_copy or p_type = s.type then s.notes else null end, case when p_type = s.type then s.terms else null end,
    case when p_type = 'credit_note' then 'other' else null end, case when v_copy then null else s.id end)
  returning id into v_new;
  insert into public.document_lines (company_id, document_id, seq, product_id, source_line_id, description, quantity, unit, unit_price, discount_pct, vat_rate)
  select s.company_id, v_new, l.seq, l.product_id, case when v_copy then null else l.id end, l.description,
    case when s.type = 'quotation' and p_type = 'invoice' then l.quantity - coalesce(inv.q, 0) else l.quantity end,
    l.unit, l.unit_price, l.discount_pct, l.vat_rate
  from public.document_lines l
  left join lateral (
    select sum(x.quantity) as q from public.document_lines x join public.documents dx on dx.id = x.document_id
    where x.source_line_id = l.id and x.deleted_at is null and dx.deleted_at is null and dx.type = 'invoice' and dx.status <> 'void'
  ) inv on true
  where l.document_id = s.id and l.deleted_at is null and (p_lines is null or l.id = any(p_lines))
    and not (s.type = 'quotation' and p_type = 'invoice' and l.quantity - coalesce(inv.q, 0) <= 0);
  if not exists (select 1 from public.document_lines where document_id = v_new) then
    raise exception 'Everything on this quotation is already invoiced' using errcode = '23514', hint = 'nothing_left';
  end if;
  if s.type = 'quotation' and p_type = 'invoice' and s.status = 'sent' then
    perform public.set_document_status(s.id, 'accepted');
    perform public.document_event(s.id, 'accepted', jsonb_build_object('by', 'conversion'));
  end if;
  perform public.document_event(v_new, 'created', jsonb_build_object('from', s.number, 'from_type', s.type));
  if not v_copy then
    perform public.document_event(s.id, 'converted', jsonb_build_object('to_type', p_type, 'to_id', v_new));
  end if;
  return v_new;
end;
$$;

-- Turn a public link off (a new one is made when the document is sent again).
create or replace function public.revoke_public_link(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.document_for(p_id, 'edit');
  perform set_config('mdv.system', 'on', true);
  update public.documents set public_token = null where id = p_id;
  perform set_config('mdv.system', 'off', true);
  perform public.document_event(p_id, 'link_revoked');
end;
$$;

-- The public view of a document by its token (no sign-in): the document, its lines, the letterhead.
-- The first opening is recorded as viewed by the customer.
create or replace function public.public_document(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into d from public.documents where public_token = p_token and deleted_at is null;
  if d.id is null then return null; end if;
  if d.viewed_at is null then
    perform set_config('mdv.system', 'on', true);
    update public.documents set viewed_at = now() where id = d.id;
    perform set_config('mdv.system', 'off', true);
    insert into public.document_events (company_id, document_id, event, detail) values (d.company_id, d.id, 'viewed', '{"by":"customer"}');
  end if;
  return jsonb_build_object(
    'document', to_jsonb(d) - 'internal_note' - 'public_token' - 'delivery_signature',
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.seq) from public.document_lines l where l.document_id = d.id and l.deleted_at is null), '[]'::jsonb),
    'customer', (select jsonb_build_object('name', c.name, 'tin', c.tin, 'vrn', c.vrn, 'address', c.address, 'city', c.city, 'email', c.email, 'phone', c.phone) from public.customers c where c.id = d.customer_id),
    'company', (select to_jsonb(co) - 'settings' || jsonb_build_object('payment_details', co.settings -> 'payment_details') from public.companies co where co.id = d.company_id),
    'project', (select jsonb_build_object('code', p.code, 'name', p.name) from public.projects p where p.id = d.project_id),
    'source', (select jsonb_build_object('type', s.type, 'number', s.number) from public.documents s where s.id = d.source_document_id));
end;
$$;
grant execute on function public.public_document(text) to anon, authenticated;

-- Queue an email or SMS for a document (the app sends it at once; the cron route retries failures).
create or replace function public.queue_message(p_document uuid, p_channel text, p_recipient text, p_template text, p_subject text, p_body text, p_data jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  d public.documents;
begin
  if p_document is not null then
    d := public.document_for(p_document, 'view');
  end if;
  if p_channel = 'email' and p_recipient !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Not a valid email address: %', p_recipient using errcode = '23514', hint = 'bad_email';
  end if;
  insert into public.message_outbox (company_id, channel, recipient, template, subject, body_text, document_id, data, created_by)
  values (public.my_company_id(), p_channel, trim(p_recipient), p_template, p_subject, p_body, p_document, coalesce(p_data, '{}'::jsonb), auth.uid())
  returning id into v_id;
  if p_document is not null then
    perform public.document_event(p_document, case p_channel when 'email' then 'emailed' else 'sms' end, jsonb_build_object('to', trim(p_recipient)));
  end if;
  return v_id;
end;
$$;

-- Company document settings (prefixes, terms, payment details): finance can change them.
create or replace function public.set_company_settings(p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  k text;
begin
  if not public.has_permission('settings.company', 'edit') then
    raise exception 'You may not change the company settings' using errcode = '42501', hint = 'permission_denied';
  end if;
  for k in select jsonb_object_keys(p_patch) loop
    if not (k = any(array['prefixes', 'payment_details', 'terms', 'quotation_valid_days', 'reminder_days', 'start_numbers', 'expense_approval_limit'])) then
      raise exception 'Unknown setting %', k using errcode = '22023';
    end if;
  end loop;
  update public.companies set settings = settings || p_patch where id = public.my_company_id();
  perform public.audit_write('settings', 'companies', public.my_company_id()::text, null, p_patch);
end;
$$;

create or replace function public.company_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select settings from public.companies where id = public.my_company_id();
$$;

-- Grants for the functions (definer functions check permissions themselves).
revoke all on function public.next_document_number(uuid, text, date) from public, anon, authenticated;
revoke all on function public.recompute_document_totals(uuid) from public, anon, authenticated;
grant execute on function public.save_document(uuid, jsonb, jsonb), public.issue_document(uuid), public.mark_document(uuid, text, jsonb),
  public.void_document(uuid, text), public.convert_document(uuid, text, uuid[]), public.revoke_public_link(uuid),
  public.queue_message(uuid, text, text, text, text, text, jsonb), public.set_company_settings(jsonb), public.company_settings() to authenticated;

-- ---------------------------------------------------------------------------
-- Delete (soft): the one way records are deleted, with the delete permission of their page.
-- ---------------------------------------------------------------------------
create or replace function public.table_resource(p_table text, p_row jsonb default null)
returns text language sql immutable as $$
  select case p_table
    when 'projects' then 'settings.projects'
    when 'customers' then 'catalog.customers'
    when 'customer_contacts' then 'catalog.customers'
    when 'products' then 'catalog.products'
    when 'documents' then public.doc_resource(p_row ->> 'type')
  end;
$$;

create or replace function public.soft_delete(p_table text, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
  v_resource text;
begin
  execute format('select to_jsonb(t.*) from public.%I t where t.id = $1 and t.deleted_at is null', p_table) into v_row using p_id;
  v_resource := public.table_resource(p_table, v_row);
  if v_row is null or v_resource is null
     or not public.row_access(v_resource, 'delete', (v_row ->> 'company_id')::uuid, (v_row ->> 'created_by')::uuid, nullif(v_row ->> 'project_id', '')::uuid) then
    raise exception 'Not found, or you may not delete it' using errcode = '42501', hint = 'permission_denied';
  end if;
  if p_table = 'documents' and (v_row ->> 'status') <> 'draft' then
    raise exception 'Only drafts can be deleted; void or cancel it instead' using errcode = '23514', hint = 'not_draft';
  end if;
  if p_table = 'projects' and (v_row ->> 'is_default')::boolean then
    raise exception 'The default project cannot be deleted' using errcode = '23514', hint = 'default_project';
  end if;
  execute format('update public.%I set deleted_at = now() where id = $1', p_table) using p_id;
end;
$$;
grant execute on function public.soft_delete(text, uuid) to authenticated;
